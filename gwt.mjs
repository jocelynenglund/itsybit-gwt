// itsybit-gwt 0.3.0
// Given / When / Then for plain-JS event-sourced slices — the JavaScript twin of
// ItsyBIT.EventStore.Testing. Plain Node (node:test), no dependencies.
//
//   import { chapter, scenario, ANY } from "itsybit-gwt";
//   const { claimChore, choreBoard } = require("../src/chores.js");
//
//   chapter("Chores", () => {
//     scenario("Anybody can take a free chore")
//       .given(["ChoreCreated", { choreId: "c-1", name: "Dishes" }])
//       .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)   // claimChore(history, input, TODAY)
//       .then(["ChoreClaimed", { choreId: "c-1", by: "Nova", on: ANY }]);
//
//     scenario("The board shows who has it")
//       .given(...)
//       .thenView("Chore Board", choreBoard, { chores: [{ takenBy: "Nova" }] });  // choreBoard(history)
//   });
//
// A slice is a pure function of the history: decide(history, input, ...extra) returns
// { events } (none = records nothing), { rejected, kind? }, or just an array of events.
// The harness never sees a store.
//
// With GWT_EXPORT=<dir>, every passing scenario is written to <dir>/<file>.test.json (one
// array per spec file, in source order), in the shape ItsyBIT.EventStore.Testing and
// Event Book's gwt.mjs write: { chapter, title, given: [{type, data}], when, whenData?,
// then: {events} | {rejected} | {nothing: true} | {view, value}, spec: {file, line},
// slice?: {type, method, file, line} }.
//
// BREAKING in 0.2.0: a bare .thenNothing() means "accepted, no change" and fails when the command was
// refused ('expected accepted with no change, refused: "<reason>"'). Check a refusal with
// .thenNothing(reason[, kind]).
//
// Pending comes from the stub, not from a mark in the spec: while a slice still throws
// NotBuiltYet (what a generated stub does: `throw new NotBuiltYet()`), its scenarios are pending.
// They are reported through node:test's todo, so the run never fails. With GWT_RUN_PENDING=1
// (any value but empty or "0") the error is rethrown and the scenario is red. Any other error, or a
// wrong result from a real slice, is an ordinary failure; once the stub is replaced the scenarios
// are live. With GWT_EXPORT a pending scenario is exported with "pending": true, "passing": false
// and "pendingReason": "not built yet", and `then` is the PLANNED outcome from the spec
// ({events: [{type, data}]} with ANY as "ANY" and a predicate as "(predicate)"; {rejected: reason}
// or {nothing: true}; {view, value: expected}). Live scenarios get no pending fields. Harness
// misuse (then with no events, thenView after when, no When) is an ordinary failure.
//
// spec is where scenario(...) was called (repo-relative). slice is the function passed to
// .when / .thenView (or .slice(fn)), located through node:inspector; type is its file's stem,
// method its name. A function written in the spec file itself (a helper arrow) is not taken
// for the slice: pass the slice directly with its extra arguments, or name it with .slice(fn).
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import inspector from "node:inspector";

export const VERSION = "0.3.0";

/** Matches any value (generated ids, timestamps). */
export const ANY = Symbol("ANY");

const EXACT = Symbol("exact");
/** An expected value compared whole: every field, no more, no fewer (ANY and predicates still work inside). */
export const exact = (value) => ({ [EXACT]: value });

// ── event shape ─────────────────────────────────────────────────────────────
//
// flat:     { type: "TaskAdded", id, title }        (the default)
// envelope: { type: "TaskAdded", data: { id, title } }
// or your own { typeOf(e), dataOf(e), make(type, data) }.
const SHAPES = {
  flat: {
    typeOf: (e) => e.type,
    dataOf: (e) => { const { type, ...data } = e; return data; },
    make: (type, data) => ({ type, ...(data || {}) }),
  },
  envelope: {
    typeOf: (e) => e.type,
    dataOf: (e) => e.data ?? {},
    make: (type, data) => ({ type, data: data || {} }),
  },
};
let shape = SHAPES.flat;

/**
 * configure({ shape: "flat" | "envelope" | { typeOf, dataOf, make } }) sets the event shape for the
 * whole test process. node --test runs each spec file in its own process by default, so in practice
 * that is the spec file it is called in; with --test-isolation=none it carries over to later files.
 */
export function configure({ shape: s } = {}) {
  const next = typeof s === "string" ? SHAPES[s] : s;
  if (!next || typeof next.typeOf !== "function") throw new Error(`Unknown event shape: ${s}`);
  shape = next;
}

const isTuple = (x) => Array.isArray(x) && typeof x[0] === "string";
const json = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const asExported = (e) => ({ type: shape.typeOf(e), data: json(shape.dataOf(e)) ?? {} });

// Given events: [type, data] tuples or events in the app's own shape. Lists are flattened.
function flatten(items, out = []) {
  for (const item of items) {
    if (isTuple(item)) out.push(shape.make(item[0], item[1]));
    else if (Array.isArray(item)) flatten(item, out);
    else out.push(item);
  }
  return out;
}

// ── matching ────────────────────────────────────────────────────────────────

const isPlain = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

// Partial: objects check only the fields named; arrays item by item, same length.
function partial(actual, expected) {
  if (expected === ANY) return true;
  if (typeof expected === "function") return !!expected(actual);
  if (isPlain(expected) && EXACT in expected) return whole(actual, expected[EXACT]);
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => partial(actual[i], e));
  if (isPlain(expected)) return isPlain(actual) && Object.entries(expected).every(([k, v]) => partial(actual[k], v));
  return Object.is(actual, expected);
}

// Whole: the same fields, no extra ones.
function whole(actual, expected) {
  if (expected === ANY) return true;
  if (typeof expected === "function") return !!expected(actual);
  if (Array.isArray(expected)) return Array.isArray(actual) && actual.length === expected.length && expected.every((e, i) => whole(actual[i], e));
  if (isPlain(expected)) {
    if (!isPlain(actual)) return false;
    const want = Object.keys(expected).filter((k) => expected[k] !== undefined);
    return want.length === Object.keys(actual).length && want.every((k) => k in actual && whole(actual[k], expected[k]));
  }
  return Object.is(actual, expected);
}

// [type, fields] checks the fields named; an event object must match whole.
function matchesEvent(actual, expected) {
  if (isTuple(expected)) return actual.type === expected[0] && partial(actual.data, expected[1] || {});
  return actual.type === shape.typeOf(expected) && whole(actual.data, shape.dataOf(expected));
}

const describeValue = (v) => JSON.stringify(v, (k, x) => (x === ANY ? "ANY" : typeof x === "function" ? "(predicate)" : isPlain(x) && EXACT in x ? x[EXACT] : x));
const showExpected = (list) => list.map((e) => (isTuple(e) ? `${e[0]} ${describeValue(e[1] || {})}` : `${shape.typeOf(e)} ${describeValue(shape.dataOf(e))}`)).join("\n  ") || "(nothing)";
const showRecorded = (list) => list.map((e) => `${e.type} ${JSON.stringify(e.data)}`).join("\n  ") || "(nothing)";

// An expected value as the model shows it: ANY -> "ANY", a predicate -> "(predicate)", exact(v) -> v.
const planned = (v) => (v === undefined ? undefined : JSON.parse(describeValue(v)));
/** What a slice stub throws until the real slice is written: its scenarios are pending, not failed. */
export class NotBuiltYet extends Error {
  constructor(message = "not built yet") { super(message); this.name = "NotBuiltYet"; }
}

// The NotBuiltYet behind e, or null. Matched by name as well as instanceof (a second install of
// gwt.mjs has its own class), and looking through one AggregateError whose errors are all NotBuiltYet.
const isNotBuiltYet = (e) => e instanceof NotBuiltYet || e?.name === "NotBuiltYet";
const notBuiltYet = (e) => {
  if (isNotBuiltYet(e)) return e;
  if (e instanceof AggregateError && e.errors.length && e.errors.every(isNotBuiltYet)) return e.errors[0];
  return null;
};

// GWT_RUN_PENDING=1 (anything but empty or "0"): pending scenarios run red like normal ones.
const runPending = () => { const v = process.env.GWT_RUN_PENDING; return !!v && v !== "0"; };

// What a slice returned, as { events: [{type, data}], rejected?, kind? }.
function outcome(result) {
  if (result == null) return { events: [] };
  if (Array.isArray(result)) return { events: result.map(asExported) };
  if (typeof result === "object" && result.rejected != null)
    return { events: (result.events || []).map(asExported), rejected: String(result.rejected), kind: result.kind ?? null };
  if (typeof result === "object" && Array.isArray(result.events)) return { events: result.events.map(asExported) };
  throw new Error(`A slice returns { events }, { rejected, kind? } or an array of events; got ${JSON.stringify(result)}`);
}

// ── where things are ────────────────────────────────────────────────────────

const toPath = (f) => (f && f.startsWith("file:") ? fileURLToPath(f) : f);
const roots = new Map();

function repoRoot(dir) {
  if (roots.has(dir)) return roots.get(dir);
  let root = null;
  try {
    for (let d = dir; ; d = path.dirname(d)) {
      if (fs.existsSync(path.join(d, ".git"))) { root = d; break; }   // a folder, or a worktree's file
      if (path.dirname(d) === d) break;
    }
  } catch { root = null; }
  roots.set(dir, root);
  return root;
}

/** The path relative to its repo root (the first folder up holding .git), with forward slashes. */
export function repoRelative(file) {
  if (!file) return file;
  try {
    const root = repoRoot(path.dirname(file));
    return (root ? path.relative(root, file) : file).split(path.sep).join("/");
  } catch {
    return file;
  }
}

// The caller of scenario(): the spec's file and line.
function callerOf(fn) {
  const prev = Error.prepareStackTrace;
  try {
    Error.prepareStackTrace = (_, sites) => sites;
    const holder = {};
    Error.captureStackTrace(holder, fn);
    const site = holder.stack.find((s) => s.getFileName());
    return site ? { file: toPath(site.getFileName()), line: site.getLineNumber() } : { file: "", line: 0 };
  } catch {
    return { file: "", line: 0 };
  } finally {
    Error.prepareStackTrace = prev;
  }
}

// A function's source location, from V8's [[FunctionLocation]] through node:inspector.
// The in-process session answers synchronously. Only used when exporting; never throws.
let session = null;
const scriptUrls = new Map();
const located = new WeakMap();

function post(method, params) {
  let error, result;
  session.post(method, params, (e, r) => { error = e; result = r; });
  if (error) throw error;
  return result;
}

function connect() {
  if (session) return;
  session = new inspector.Session();
  session.connect();
  session.on("Debugger.scriptParsed", (m) => scriptUrls.set(m.params.scriptId, m.params.url));
  post("Debugger.enable", {});   // replays scriptParsed for every script already loaded
}

function locationOf(objectId, depth = 0) {
  const { internalProperties = [] } = post("Runtime.getProperties", { objectId, ownProperties: true });
  const at = internalProperties.find((p) => p.name === "[[FunctionLocation]]");
  if (at) return at.value.value;
  const target = internalProperties.find((p) => p.name === "[[TargetFunction]]");   // a bound function
  return target && depth < 5 ? locationOf(target.value.objectId, depth + 1) : null;
}

/** { type, method, file, line, absolute } for a function, or null when it can't be found. Never throws. */
export function sliceOf(fn) {
  if (typeof fn !== "function") return null;
  if (located.has(fn)) return located.get(fn);
  let found = null;
  const key = `__itsybit_gwt_${process.pid}`;
  try {
    connect();
    globalThis[key] = fn;
    const { result } = post("Runtime.evaluate", { expression: `globalThis[${JSON.stringify(key)}]`, objectGroup: "itsybit-gwt" });
    const at = result && result.objectId ? locationOf(result.objectId) : null;
    const file = at ? toPath(scriptUrls.get(at.scriptId)) : null;
    if (at && file) {
      const name = String(fn.name || "").replace(/^bound /, "");
      found = {
        type: path.basename(file).replace(/\.[cm]?[jt]s$/, ""),
        method: name || "(anonymous)",
        file: repoRelative(file),
        line: at.lineNumber + 1,
        absolute: file,
      };
    }
  } catch {
    found = null;
  } finally {
    delete globalThis[key];
    try { post("Runtime.releaseObjectGroup", { objectGroup: "itsybit-gwt" }); } catch { /* no session */ }
  }
  located.set(fn, found);
  return found;
}

// ── export ──────────────────────────────────────────────────────────────────

const exportDir = () => process.env.GWT_EXPORT || null;
const files = new Map();   // export file -> [{ line, title, entry }]

function exportName(specFile) {
  const stem = path.basename(specFile || "gwt").replace(/\.[cm]?[jt]s$/, "") || "gwt";
  return stem.endsWith(".test") ? `${stem}.json` : `${stem}.test.json`;
}

function write(specFile, line, title, entry) {
  const dir = exportDir();
  if (!dir) return;
  const name = exportName(specFile);
  const list = (files.get(name) || []).filter((e) => !(e.line === line && e.title === title));
  list.push({ line, title, entry });
  list.sort((a, b) => a.line - b.line);
  files.set(name, list);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(list.map((e) => e.entry), null, 2));
}

// ── gwt-beyond ──────────────────────────────────────────────────────────────
//
// beyond.mjs (the gwt-beyond command) drives a run through two env variables; without them nothing
// here happens. GWT_BEYOND_DIR alone: list every scenario and its slice into that folder, run none.
// With GWT_BEYOND_ONLY=<file> ([[chapter, title], …] as JSON): register only those, mark their test
// names so --test-name-pattern leaves every other test in the files out, and note how each ended.

const BEYOND_MARK = " \u27e8gwt-beyond\u27e9";
let beyondOnly = null;   // Set of JSON [chapter, title]

function beyondNote(kind, entry) {
  fs.appendFileSync(path.join(process.env.GWT_BEYOND_DIR, `${kind}-${process.pid}.jsonl`), JSON.stringify(entry) + "\n");
}

function beyondSelected(chapterName, title) {
  beyondOnly ??= new Set(JSON.parse(fs.readFileSync(process.env.GWT_BEYOND_ONLY, "utf8")).map((k) => JSON.stringify(k)));
  return beyondOnly.has(JSON.stringify([chapterName, title]));
}

// ── chapters and scenarios ──────────────────────────────────────────────────

let currentChapter = null;

/** A feature area: the model's chapter. Its scenarios run as one describe() block. */
export function chapter(name, body) {
  const outer = currentChapter;
  currentChapter = name;
  try { describe(name, body); } finally { currentChapter = outer; }
}

export function scenario(title) {
  const chapterName = currentChapter;
  const spec = callerOf(scenario);
  let given = [];
  let when = null;          // { command, hasInput, input?, fn, extra }
  let explicitSlice = null;

  const fail = (message) => assert.fail(`${chapterName ?? "(no chapter)"} › ${title}\n${message}`);

  const sliceFor = (source) => {
    const found = sliceOf(explicitSlice || source);
    // A function written in the spec file itself is a helper, not the slice.
    const helper = !explicitSlice && found && found.absolute === spec.file;
    return helper ? null : found;
  };

  const record = (then, source, pendingReason = null) => {
    if (!exportDir()) return;   // nothing below runs unless exporting
    const entry = { chapter: chapterName, title, given: given.map(asExported), when: when ? when.command : null };
    if (when && when.hasInput) entry.whenData = json(when.input) ?? null;
    entry.then = then;
    entry.spec = { file: repoRelative(spec.file), line: spec.line };
    const found = sliceFor(source);
    if (found) {
      const { absolute, ...slice } = found;
      entry.slice = slice;
    }
    if (pendingReason != null) {
      entry.pending = true;
      entry.passing = false;
      entry.pendingReason = pendingReason;
    }
    write(spec.file, spec.line, title, entry);
  };

  // Slices get their own copy of the history, so one that writes to it can't change the Given.
  const history = () => given.map((e) => { try { return structuredClone(e); } catch { return { ...e }; } });

  const run = async () => {
    if (!when) fail("has no When.");
    const args = when.hasInput ? [history(), when.input, ...when.extra] : [history(), ...when.extra];
    return outcome(await when.fn(...args));
  };

  // Registers the test. check() runs the scenario, records what really happened and returns
  // nothing; planned() is { then, source }: the outcome the spec expects. If the slice throws
  // NotBuiltYet the scenario is pending: its planned outcome is exported (not passing) and the
  // test is marked todo, so the run doesn't fail, unless GWT_RUN_PENDING asks for it red.
  const register = (check, planned, source) => {
    const beyond = process.env.GWT_BEYOND_DIR;
    if (beyond && !process.env.GWT_BEYOND_ONLY) {   // list only: nothing runs
      const found = sliceFor(source);
      beyondNote("list", {
        chapter: chapterName, title,
        spec: { file: spec.file, rel: repoRelative(spec.file), line: spec.line },
        slice: found && { file: found.absolute, rel: found.file, method: found.method, line: found.line },
      });
      return;
    }
    if (beyond && !beyondSelected(chapterName, title)) return;
    const ended = (status) => { if (beyond) beyondNote("result", { chapter: chapterName, title, status }); };
    test(beyond ? title + BEYOND_MARK : title, async (t) => {
      try {
        await check();
        ended("passed");
      } catch (e) {
        const nb = notBuiltYet(e);
        if (!nb) { ended("failed"); throw e; }
        ended("pending");
        const p = planned();
        record(p.then, p.source, nb.message);
        if (runPending()) throw e;
        t.todo(nb.message);
      }
    });
  };

  const builder = {
    /** The history, in order: [type, data] tuples or events in the app's shape. Lists are flattened. */
    given(...events) { given = flatten(events); return builder; },

    /**
     * .when("Command Name", input, decide, ...extra) calls decide(history, input, ...extra);
     * .when("Command Name", decide) calls decide(history). input is exported as whenData.
     */
    when(command, ...rest) {
      if (typeof rest[0] === "function" && rest.length === 1) when = { command, hasInput: false, fn: rest[0], extra: [] };
      else when = { command, hasInput: true, input: rest[0], fn: rest[1], extra: rest.slice(2) };
      if (typeof when.fn !== "function") throw new TypeError(`${title}: .when needs a slice function`);
      return builder;
    },

    /** The slice this scenario specs, when the When / ThenView function doesn't show it. Wins over it. */
    slice(fn) { explicitSlice = fn; return builder; },

    /** The command recorded exactly these events, in order: [type, fields] (fields named only) or whole events. */
    then(...expected) {
      register(async () => {
        if (!expected.length) throw new Error("then needs events — use thenNothing for none.");
        const o = await run();
        if (o.rejected != null) fail(`expected:\n  ${showExpected(expected)}\nrefused: ${o.rejected}`);
        const ok = o.events.length === expected.length && expected.every((e, i) => matchesEvent(o.events[i], e));
        if (!ok) fail(`expected:\n  ${showExpected(expected)}\nrecorded:\n  ${showRecorded(o.events)}`);
        record({ events: o.events }, when.fn);
      }, () => ({
        then: { events: expected.map((e) => (isTuple(e) ? { type: e[0], data: planned(e[1] || {}) } : asExported(e))) },
        source: when && when.fn,
      }), when && when.fn);
    },

    /**
     * No events. Bare, it means accepted with no change and FAILS on a refusal (breaking in 0.2.0:
     * pass the reason). With a reason, refused with exactly that (and that kind).
     */
    thenNothing(reason = null, kind = null) {
      register(async () => {
        const o = await run();
        if (o.events.length) fail(`expected nothing${reason ? ` (${reason})` : ""}, recorded:\n  ${showRecorded(o.events)}`);
        if (reason == null && o.rejected != null) fail(`expected accepted with no change, refused: "${o.rejected}". If the refusal is intended, assert it: thenNothing("${o.rejected}")`);
        if (reason != null && o.rejected !== reason)
          fail(`expected refusal "${reason}", got ${o.rejected == null ? "no refusal (accepted, no change)" : `"${o.rejected}"`}`);
        if (kind != null && o.kind !== kind) fail(`expected refusal kind ${kind}, got ${o.kind ?? "none"}`);
        record(o.rejected != null ? { rejected: o.rejected } : { nothing: true }, when.fn);
      }, () => ({
        then: reason != null ? { rejected: reason } : { nothing: true },
        source: when && when.fn,
      }), when && when.fn);
    },

    /**
     * A read model after the Given events: project(history, ...extra). Objects check only the
     * fields named, arrays item by item; exact(value) compares whole.
     */
    thenView(view, project, expected, ...extra) {
      register(async () => {
        if (when) throw new Error("thenView reads the Given events; drop the When.");
        const value = json(await project(history(), ...extra));
        if (!partial(value, expected)) fail(`${view}: expected\n  ${describeValue(expected)}\nshows\n  ${JSON.stringify(value)}`);
        record({ view, value: value ?? null }, project);
      }, () => ({ then: { view, value: planned(expected) ?? null }, source: project }), project);
    },
  };
  return builder;
}
