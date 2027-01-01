#!/usr/bin/env node
// gwt-beyond: runs only the scenarios a plan has, and lists the slice code none of them reaches.
//
//   gwt-beyond --plan <file>... [--slices <file or folder>...] [--json] [--all] [--fail-on refusals|all] -- [node test options] <test files>
//
// Two runs of `node --test`, both answered by gwt.mjs (see GWT_BEYOND_DIR there): the first lists
// the scenarios and their slice files without running them, the second runs the planned ones only,
// with V8 block coverage. Nothing here guesses: same code and same plan, same list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const USAGE = "usage: gwt-beyond --plan <file>... [--slices <file or folder>...] [--json] [--all] [--fail-on refusals|all] -- <test files>";
const MARK = "\u27e8gwt-beyond\u27e9";   // gwt.mjs puts this at the end of the test names it runs

// What --fail-on stops a build for. Small fallbacks never do.
const BLOCKS = { refusals: ["refusal"], all: ["refusal", "slice", "branch"] };

class Refused extends Error {}
const refuse = (message) => { throw new Refused(message); };

// ── arguments ───────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const cut = argv.indexOf("--");
  const own = cut < 0 ? argv : argv.slice(0, cut);
  const tests = cut < 0 ? [] : argv.slice(cut + 1);
  const opts = { plan: [], slices: [], json: false, all: false, failOn: null, tests };
  const value = (name, v) => v || refuse(`${name} needs a value\n${USAGE}`);
  for (let i = 0; i < own.length; i++) {
    if (own[i] === "--plan") opts.plan.push(value("--plan", own[++i]));
    else if (own[i].startsWith("--plan=")) opts.plan.push(value("--plan", own[i].slice(7)));
    else if (own[i] === "--slices") opts.slices.push(value("--slices", own[++i]));
    else if (own[i].startsWith("--slices=")) opts.slices.push(value("--slices", own[i].slice(9)));
    else if (own[i] === "--json") opts.json = true;
    else if (own[i] === "--all") opts.all = true;
    else if (own[i] === "--fail-on") opts.failOn = own[++i] ?? "";
    else if (own[i].startsWith("--fail-on=")) opts.failOn = own[i].slice(10);
    else if (own[i] === "--help" || own[i] === "-h") opts.help = true;
    else refuse(`unknown argument: ${own[i]}\n${USAGE}`);
  }
  if (!opts.help && opts.failOn !== null && !Object.hasOwn(BLOCKS, opts.failOn)) refuse(`--fail-on is refusals or all, not "${opts.failOn}"\n${USAGE}`);
  if (!opts.help && !opts.plan.length) refuse(`no --plan file\n${USAGE}`);
  if (!opts.help && !tests.length) refuse(`no test files after --\n${USAGE}`);
  return opts;
}

// ── the plan ────────────────────────────────────────────────────────────────

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);

const RAW_BOOK =
  "that is a book's raw event list, not a plan. Export the book as JSON (☰ → Export… → JSON, " +
  'or the agent tool export_file {format: "model"}).';

/** [{chapter, title}] from an event-book-model file, a GWT export or a build book. */
export function planScenarios(data) {
  const out = [];
  if (isObject(data) && data.format === "event-book-model") {
    for (const chapter of data.chapters || [])
      for (const slice of chapter.slices || [])
        for (const s of slice.scenarios || []) out.push({ chapter: chapter.name ?? null, title: String(s.name ?? "") });
  } else {
    if (Array.isArray(data) && data.length && data.every((e) => isObject(e) && "type" in e && "data" in e)) refuse(RAW_BOOK);
    (function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!isObject(node)) return;
      if (typeof node.title === "string" && Array.isArray(node.given) && isObject(node.then))
        out.push({ chapter: node.chapter ?? null, title: node.title });
      else Object.values(node).forEach(walk);
    })(data);
  }
  if (!out.length) refuse("no scenarios in the plan: give an event-book-model JSON, a GWT export or a build book.");
  return out;
}

function readPlan(file) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")); }
  catch (e) { refuse(`can't read the plan ${file}: ${e.message}`); }
  return planScenarios(data);
}

/** Every plan's scenarios; one that an earlier file has too (same chapter and title) counts once. */
function readPlans(files) {
  const all = [], had = new Set();
  for (const file of files) {
    const own = readPlan(file).filter((s) => !had.has(pairOf(s)));
    for (const s of own) had.add(pairOf(s));
    all.push(...own);
  }
  return all;
}

// ── matching ────────────────────────────────────────────────────────────────

// Event Book adds these to a scenario's name when it reads a test export; they aren't part of the title
const ADDED = / · (records nothing|then also .+)$/;
const norm = (s) => String(s ?? "").trim().replace(/\s+/g, " ").toLowerCase().replace(ADDED, "");
const pairOf = (s) => JSON.stringify([norm(s.chapter), norm(s.title)]);

/** Chapter + title; failing that, a title that one (chapter, title) on each side has. */
export function match(plan, tests) {
  const group = (list, key) => list.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) || []), x]), new Map());
  const testsByPair = group(tests, pairOf);
  const byTitle = (list) => {
    const pairs = new Map();
    for (const x of list) pairs.set(norm(x.title), (pairs.get(norm(x.title)) || new Set()).add(pairOf(x)));
    return pairs;
  };
  const planTitles = byTitle(plan), testTitles = byTitle(tests);
  const selected = new Set(), titleOnly = [], withoutTest = [];
  let matched = 0;
  for (const p of plan) {
    let found = testsByPair.get(pairOf(p));
    if (!found && planTitles.get(norm(p.title)).size === 1 && testTitles.get(norm(p.title))?.size === 1) {
      found = testsByPair.get([...testTitles.get(norm(p.title))][0]);
      titleOnly.push({ chapter: p.chapter, title: p.title, testChapter: found[0].chapter });
    }
    if (!found) { withoutTest.push({ chapter: p.chapter, title: p.title }); continue; }
    matched++;
    for (const t of found) selected.add(t);
  }
  return { matched, titleOnly, withoutTest, selected: tests.filter((t) => selected.has(t)), notInPlan: tests.filter((t) => !selected.has(t)) };
}

// ── running the tests ───────────────────────────────────────────────────────

function runTests(args, env) {
  const clean = { ...process.env };
  for (const k of ["GWT_EXPORT", "GWT_RUN_PENDING", "GWT_BEYOND_DIR", "GWT_BEYOND_ONLY", "NODE_V8_COVERAGE", "NODE_TEST_CONTEXT"]) delete clean[k];
  const r = spawnSync(process.execPath, ["--test", `--test-name-pattern=${MARK}$`, ...args], {
    env: { ...clean, ...env }, encoding: "utf8", maxBuffer: 1 << 29,
  });
  if (r.error) refuse(`the tests can't run: ${r.error.message}`);
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const readLines = (dir, kind) =>
  fs.readdirSync(dir).filter((f) => f.startsWith(`${kind}-`)).sort()
    .flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));

const tail = (text) => text.trimEnd().split("\n").slice(-40).join("\n");
const by = (...keys) => (a, b) => {
  for (const k of keys) { const x = k(a), y = k(b); if (x !== y) return x < y ? -1 : 1; }
  return 0;
};

const real = (file) => { try { return fs.realpathSync(file); } catch { return null; } };

// ── coverage ────────────────────────────────────────────────────────────────

const lineStarts = (lengths) => lengths.reduce((starts, n) => (starts.push(starts.at(-1) + n + 1), starts), [0]);

// Offsets in the code that ran back to offsets in the file, for a loader that rewrites it (tsx).
function sourceMapper(file, cached, text) {
  const map = cached?.data;
  if (!map?.mappings || !cached.lineLengths) return null;
  const own = map.sources.findIndex((s) => {
    try { return real(s.startsWith("file:") ? fileURLToPath(s) : path.resolve(path.dirname(file), s)) === file; }
    catch { return false; }
  });
  if (own < 0) return null;
  const generated = lineStarts(cached.lineLengths), original = lineStarts(text.split("\n").map((l) => l.length));
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const points = [];
  let source = 0, line = 0, column = 0;
  map.mappings.split(";").forEach((segments, row) => {
    let at = 0;
    for (const segment of segments.split(",")) {
      if (!segment) continue;
      const fields = [];
      let value = 0, shift = 0;
      for (const c of segment) {
        const digit = B64.indexOf(c);
        value += (digit & 31) << shift;
        if (digit & 32) { shift += 5; continue; }
        fields.push(value & 1 ? -(value >>> 1) : value >>> 1);
        value = shift = 0;
      }
      at += fields[0];
      if (fields.length < 4) continue;
      source += fields[1]; line += fields[2]; column += fields[3];
      if (source === own) points.push([generated[row] + at, original[line] + column]);
    }
  });
  points.sort((a, b) => a[0] - b[0]);
  const firstFrom = (offset) => {
    let low = 0, high = points.length;
    while (low < high) { const mid = (low + high) >> 1; if (points[mid][0] < offset) low = mid + 1; else high = mid; }
    return low;
  };
  return (start, end) => {
    const i = firstFrom(start), j = firstFrom(end);
    if (i >= j) return null;   // code the loader added
    const from = start === 0 ? 0 : points[i][1];
    let to = j < points.length ? points[j][1] : text.length;
    if (to <= from) to = Math.max(...points.slice(i, j).map((p) => p[1])) + 1;
    return [from, to];
  };
}

/** Per slice file: which characters ran, and which of its functions, over every test process. */
function readCoverage(dir, sliceFiles) {
  const hit = new Map();
  for (const name of fs.readdirSync(dir).sort()) {
    const report = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
    for (const script of report.result) {
      if (!script.url.startsWith("file:")) continue;
      const file = real(fileURLToPath(script.url.split("?")[0]));
      if (!sliceFiles.has(file)) continue;
      const text = fs.readFileSync(file, "utf8");
      const toSource = sourceMapper(file, report["source-map-cache"]?.[script.url], text) ?? ((start, end) => [start, end]);
      const was = hit.get(file) ?? hit.set(file, { text, ran: new Uint8Array(text.length), called: new Map() }).get(file);
      const ran = new Uint8Array(text.length).fill(1);
      // outer ranges first, so an inner one overrides what holds it
      const ranges = script.functions.flatMap((f) => f.ranges).sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
      for (const range of ranges) {
        const span = toSource(range.startOffset, range.endOffset);
        if (span) ran.fill(range.count ? 1 : 0, span[0], span[1]);
      }
      for (let i = 0; i < ran.length; i++) was.ran[i] |= ran[i];
      for (const f of script.functions) was.called.set(f.functionName, was.called.get(f.functionName) || f.ranges[0].count > 0);
    }
  }
  return hit;
}

// ── what nothing reached ────────────────────────────────────────────────────

/** The source with comments turned into spaces; offsets and lines stay put. */
export function blankComments(text) {
  const out = text.split("");
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== "\n") out[k] = " "; };
  const templates = [];   // brace depth at each open ${
  let depth = 0, last = "";   // last: the code before, to tell a regex from a division
  const string = (i, quote) => {
    for (i++; i < text.length; i++) {
      if (text[i] === "\\") i++;
      else if (text[i] === quote || (quote !== "`" && text[i] === "\n")) return i;
      else if (quote === "`" && text[i] === "$" && text[i + 1] === "{") { templates.push(depth++); return i + 1; }
    }
    return i;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const closed = text.indexOf(text[i + 1] === "/" ? "\n" : "*/", i + 2);
      const end = closed < 0 ? text.length : text[i + 1] === "/" ? closed : closed + 2;
      blank(i, end); i = end - 1; continue;
    }
    if (c === "/" && /(^|[(,=:[!&|?{};+\-*%<>~^]|\b(return|typeof|case))$/.test(last)) {
      let inClass = false;
      for (i++; i < text.length && text[i] !== "\n"; i++) {
        if (text[i] === "\\") i++;
        else if (text[i] === "[") inClass = true;
        else if (text[i] === "]") inClass = false;
        else if (text[i] === "/" && !inClass) break;
      }
      last = "x"; continue;
    }
    if (c === '"' || c === "'" || c === "`") { i = string(i, c); last = "x"; continue; }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (templates.length && templates.at(-1) === depth) { templates.pop(); i = string(i, "`"); last = "x"; continue; }
    }
    if (!/\s/.test(c)) last = (last + c).slice(-8);
    else if (/\w$/.test(last)) last += " ";
    if (/ $/.test(last) && /\w/.test(c)) last = last.trimStart();
  }
  return out.join("");
}

const REFUSAL = /\brejected\s*[:}]|\b(reject|refuse)\w*\s*\(/;
const LITERAL = String.raw`(null|undefined|true|false|-?\d+(\.\d+)?|""|''|\x60\x60|\[\s*\]|\{\s*\})`;
const FALLBACK = new RegExp(String.raw`^(\?\?|\|\||&&|\?|:)?\s*${LITERAL}\s*[;,}]*$`);
const NOISE = /^([{}();,]|\s|\belse\b|\b(continue|break)\b(\s+\w+)?|\breturn\b\s*(?=[;}]|$))*$/;

// A piece that starts or stops in the middle of an expression (a ternary's arm, or what a source
// map can place only roughly): the bracket it opened inside, and nothing past the one that closes it.
function fragment(code, start, end) {
  let text = code.slice(start, end).trimEnd();
  if (text.includes("\n")) return text;
  const closer = unopened(text);
  if (closer >= 0 && code[start - 1] === "(") text = `(${text}`;
  const cut = unopened(text);
  if (cut >= 0) text = text.slice(0, cut);
  text = text.replace(/(\s|\?\.|\.|:|,|\(|\[)+$/, "");
  const before = code.slice(code.lastIndexOf("\n", start) + 1, start).trimEnd();
  // `a?.b()` with no `a`: the rest of the chain, not a path of its own
  if (before.endsWith("?.") && /^[\w$]+$/.test(text)) return "";
  const operator = /(\?\?|\|\||&&|\?|:)$/.exec(before);
  const expression = !/^(\?|:|&&|\|\||;|(return|const|let|var|if|for|while|switch|throw)\b)/.test(text) && !text.includes(";");
  return operator && text && expression ? `${operator[1]} ${text}` : text;
}

// Where the first bracket closes that the text never opened, or -1.
function unopened(text) {
  let depth = 0, quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = ""; }
    else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(" || c === "[") depth++;
    else if ((c === ")" || c === "]") && --depth < 0) return i;
  }
  return -1;
}

// One line of code, without the braces that only open or close the block around it.
function tidy(code) {
  let s = code.replace(/\s+/g, " ").trim();
  const count = (c) => s.split(c).length - 1;
  for (let was = null; was !== s; ) {
    was = s;
    if (s.startsWith("{") && /\}\s*;?$/.test(s) && !/^\{\s*\}/.test(s)) s = s.replace(/^\{\s*/, "").replace(/\s*\}\s*;?$/, "");
    if (s.startsWith("{") && count("{") > count("}")) s = s.slice(1).trim();
    if (/\}\s*;?$/.test(s) && count("}") > count("{")) s = s.replace(/\s*\}\s*;?$/, "");
    if (s.startsWith("}")) s = s.slice(1).trim();
  }
  return s.slice(0, 110);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The line a function is declared on, by name; the listed line when it can't be told. */
function declaredAt(code, method, listed) {
  const name = escapeRe(method);
  const found = new RegExp(`(\\bfunction\\b\\s*\\*?\\s*${name}(?![\\w$])|(?<![\\w$.])${name}\\s*(:[^=\\n]*)?=(?!=)|(?<![\\w$.])${name}\\s*:\\s*(async\\b|function\\b|\\()|^\\s*(async\\s+)?${name}\\s*\\()`, "m").exec(code);
  return found ? code.slice(0, found.index + found[0].search(/\S/)).split("\n").length : listed;
}

// Declaring a function refuses nothing yet, and a promise's own reject is not a refusal.
const refuses = (text) =>
  !/\bresolve\w*\s*,\s*reject/.test(text) && REFUSAL.test(text.replace(/\bfunction\s*\*?\s*\w+\s*\(/g, ""));

/** Every line of this code that refuses. */
const refusalsIn = (file, code, first = 1) =>
  code.split("\n").map((text, n) => ({ text, line: first + n }))
    .filter((l) => refuses(l.text))
    .map((l) => ({ file, line: l.line, code: tidy(l.text), kind: "refusal" }));

/** [{file, line, code, kind}] for one slice file. */
function unreached(rel, hit, slices, readFile) {
  const out = [];
  const code = blankComments(hit ? hit.text : readFile());
  const whole = new Set();
  for (const { method, line } of slices) {
    // a slice function that never ran is one line, not the pieces of it
    if (hit && (!hit.called.has(method) || hit.called.get(method))) continue;
    const at = declaredAt(code, method, line);
    whole.add(at);
    out.push({ file: rel, line: at, code: `the whole slice (${method})`, kind: "slice" });
  }
  if (!hit) return [...out, ...refusalsIn(rel, code)];
  const lineAt = (offset) => code.slice(0, offset).split("\n").length;
  for (let i = 0; i < code.length; i++) {
    if (hit.ran[i]) continue;
    let j = i;
    while (j < code.length && !hit.ran[j]) j++;
    const start = i + Math.max(0, code.slice(i, j).search(/\S/));
    const piece = fragment(code, start, j);
    i = j - 1;
    const line = lineAt(start);
    if (!piece) continue;
    // of a slice that never ran, its refusals: the plan didn't ask for those either
    if (whole.has(line)) { out.push(...refusalsIn(rel, piece, line)); continue; }
    const flat = piece.replace(/\s+/g, " ");
    if (FALLBACK.test(flat)) { out.push({ file: rel, line, code: flat.replace(/[;,]+$/, "").slice(0, 110), kind: "small" }); continue; }
    const bare = tidy(piece);
    if (!bare || NOISE.test(bare)) continue;
    // every refusal inside is its own line, however big the piece around them is
    const refusals = refusalsIn(rel, piece, line);
    if (refusals.length) out.push(...refusals);
    else out.push({ file: rel, line, code: bare, kind: refuses(piece.replace(/\s+/g, " ")) ? "refusal" : "branch" });
  }
  return out;
}

// ── slices no scenario names ────────────────────────────────────────────────

const CODE = /(?<!\.d)\.[cm]?[jt]sx?$/;
const NOT_A_SLICE = /\.(test|spec|stories)\.[cm]?[jt]sx?$/;

/** The code files of --slices: a file as it is, a folder with everything under it. */
function sliceFiles(given) {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" || e.name.startsWith(".") ? [] : walk(full);
    return e.isFile() && CODE.test(e.name) && !NOT_A_SLICE.test(e.name) ? [full] : [];
  });
  return given.flatMap((g) => {
    const at = real(path.resolve(g));
    if (!at) refuse(`--slices: no such file or folder: ${g}`);
    const files = fs.statSync(at).isDirectory() ? walk(at) : [at];
    return files.length ? files : refuse(`--slices: no JavaScript or TypeScript files in ${g}`);
  });
}

// Relative to the repo, as the tests give their own slice files.
function relative(file) {
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".git"))) return path.relative(d, file).split(path.sep).join("/");
    if (d === path.dirname(d)) return path.relative(process.cwd(), file).split(path.sep).join("/");
  }
}

// ── the report ──────────────────────────────────────────────────────────────

export function beyond({ plan: planFiles, slices: named = [], tests }) {
  const plan = readPlans([planFiles].flat());
  const more = sliceFiles(named);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gwt-beyond-"));
  try {
    const listDir = path.join(tmp, "list"), runDir = path.join(tmp, "run"), covDir = path.join(tmp, "cov");
    for (const d of [listDir, runDir]) fs.mkdirSync(d);

    const listed = runTests(tests, { GWT_BEYOND_DIR: listDir });
    if (listed.status !== 0) refuse(`the tests can't run:\n${tail(listed.out)}`);
    const all = readLines(listDir, "list").sort(by((t) => t.spec.rel, (t) => t.spec.line, (t) => t.title, (t) => String(t.chapter)));
    if (!all.length)
      refuse("the tests listed no scenarios. They need itsybit-gwt 0.3.0 or later (an older or vendored copy doesn't answer).");

    const found = match(plan, all);
    if (!found.matched) refuse(`none of the plan's ${plan.length} scenarios has a test.`);

    // Spec files with nothing planned stay out, so their setup code doesn't count as reached.
    const specs = new Set(all.map((t) => real(t.spec.file)));
    const wanted = new Set(found.selected.map((t) => real(t.spec.file)));
    const args = tests.filter((a) => { const f = real(a); return !f || !specs.has(f) || wanted.has(f); });
    const only = path.join(tmp, "only.json");
    fs.writeFileSync(only, JSON.stringify(found.selected.map((t) => [t.chapter, t.title])));
    const run = runTests(args, { GWT_BEYOND_DIR: runDir, GWT_BEYOND_ONLY: only, NODE_V8_COVERAGE: covDir });

    const key = (s) => JSON.stringify([s.chapter, s.title]);
    const results = new Map();
    for (const r of readLines(runDir, "result")) results.set(key(r), [...(results.get(key(r)) || []), r.status]);
    if (!results.size) refuse(`the planned tests can't run:\n${tail(run.out)}`);
    const failed = [], seen = new Set();
    for (const t of found.selected) {
      if (seen.has(key(t))) continue;
      seen.add(key(t));
      const ended = results.get(key(t)) || [];
      const expected = found.selected.filter((x) => key(x) === key(t)).length;
      const status = ended.includes("failed") || ended.length < expected ? "failed" : ended.includes("pending") ? "pending" : null;
      if (status) failed.push({ chapter: t.chapter, title: t.title, status });
    }

    const slices = new Map();   // real path -> { rel, methods }
    for (const { slice } of all) {
      if (!slice) continue;
      const file = real(slice.file);
      if (!file) continue;
      // outside a git repository there is no root to be relative to: the folder it was run from
      const rel = path.isAbsolute(slice.rel) ? path.relative(process.cwd(), file).split(path.sep).join("/") : slice.rel;
      const entry = slices.get(file) ?? slices.set(file, { rel, methods: new Map() }).get(file);
      if (slice.method !== "(anonymous)") entry.methods.set(slice.method, { method: slice.method, line: slice.line });
    }
    const byScenario = new Set(slices.keys());
    for (const file of more) if (!slices.has(file)) slices.set(file, { rel: relative(file), methods: new Map() });
    const hit = readCoverage(covDir, slices);
    const list = [...slices].flatMap(([file, s]) => {
      const methods = [...s.methods.values()];
      // a file no scenario names: one line when nothing in it was called, and its refusals
      const called = [...(hit.get(file)?.called ?? [])].some(([name, ran]) => name && ran);
      if (!methods.length && !called)
        return [{ file: s.rel, line: 1, code: "the whole slice", kind: "slice" }, ...refusalsIn(s.rel, blankComments(fs.readFileSync(file, "utf8")))];
      const found = unreached(s.rel, hit.get(file), methods, () => fs.readFileSync(file, "utf8"));
      // one that only --slices names and a scenario happened to run is a helper, or a slice behind one: its refusals
      return byScenario.has(file) ? found : found.filter((o) => o.kind === "refusal");
    });
    const unique = [...new Map(list.map((o) => [JSON.stringify(o), o])).values()].sort(by((o) => o.file, (o) => o.line, (o) => o.code));

    return {
      report: {
        plan: { scenarios: plan.length, matched: found.matched, titleOnly: found.titleOnly, withoutTest: found.withoutTest },
        testsNotInPlan: found.notInPlan.map((t) => ({ chapter: t.chapter, title: t.title })),
        failed,
        beyond: unique,
      },
      noSlice: found.selected.filter((t) => !t.slice).length,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const red = (line, colour) => (colour ? `\x1b[31m${line}\x1b[39m` : line);
// a terminal that shows colours, and nobody who asked for none (no-color.org)
const colours = (stream) => Boolean(stream.isTTY) && !process.env.NO_COLOR;

/** The report as text. With failOn, what stops the build is marked as a failure: ✖, and red in a terminal. */
export function format({ report, noSlice }, { all = false, failOn = null, colour = false } = {}) {
  const { plan, testsNotInPlan, failed, beyond: list } = report;
  const name = (s) => `${s.chapter ?? "(no chapter)"} › ${s.title}`;
  const out = [`${plan.scenarios} scenarios in the plan, ${plan.matched} with a test, ${plan.withoutTest.length} without.`];
  const section = (head, lines) => { if (lines.length) out.push("", `${head} (${lines.length})`, ...lines.map((l) => (typeof l === "string" ? `  ${l}` : l.line))); };
  section("Planned, and failing", failed.filter((f) => f.status === "failed").map(name));
  section("Planned, and pending (not built yet)", failed.filter((f) => f.status === "pending").map(name));
  section("Planned, without a test", plan.withoutTest.map(name));
  section("Matched by title only (chapter names differ)", plan.titleOnly.map((t) => `${t.title}: plan "${t.chapter ?? ""}", tests "${t.testChapter ?? ""}"`));
  section("Tests that are not in the plan", testsNotInPlan.map(name));
  const at = (o) => {
    const where = `${o.file}:${o.line}  ${o.code}`;
    return failOn && BLOCKS[failOn].includes(o.kind) ? { line: red(`  ✖ ${where}`, colour) } : where;
  };
  const of = (...kinds) => list.filter((o) => kinds.includes(o.kind));
  const small = of("small");
  out.push("", list.length ? "Code no planned scenario reaches:" : "The planned scenarios reach all the code in the slice files.");
  section("Refusals", of("refusal").map(at));
  section("Other branches", of("slice", "branch").map(at));
  if (all) section("Small fallbacks", small.map(at));
  else if (small.length) out.push("", `+ ${small.length} small fallback${small.length === 1 ? "" : "s"} (?? null, : 0): --all shows them`);
  if (noSlice) out.push("", `${noSlice} planned test(s) name no slice (the When is a helper in the spec): a file only they reach isn't looked at. .slice(fn) names it.`);
  return out.join("\n");
}

/** Why --fail-on stops the build, or null when it doesn't. */
export function blocked(report, failOn) {
  if (!failOn) return null;
  const n = report.beyond.filter((o) => BLOCKS[failOn].includes(o.kind)).length;
  const [one, many] = failOn === "refusals" ? ["refusal", "refusals"] : ["piece of code", "pieces of code"];
  return n ? `--fail-on ${failOn}: ${n} ${n === 1 ? one : many} no planned scenario reaches` : null;
}

function main(argv) {
  try {
    const opts = parseArgs(argv);
    if (opts.help) return console.log(USAGE);
    const result = beyond(opts);
    console.log(opts.json ? JSON.stringify(result.report, null, 2) : format(result, { ...opts, colour: colours(process.stdout) }));
    // a green build must not claim more than was looked at
    if (opts.failOn && !opts.slices.length)
      console.error("gwt-beyond: only the slice files your scenarios name were checked. --slices <folder> also finds the ones no scenario names.");
    const why = blocked(result.report, opts.failOn);
    if (why) { console.error(red(`✖ gwt-beyond: ${why}`, colours(process.stderr))); process.exitCode = 1; }
  } catch (e) {
    console.error(`gwt-beyond: ${e instanceof Refused ? e.message : e.stack}`);
    process.exitCode = 2;
  }
}

// run as a command (an npm bin is a link to this file), not when a test imports it
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) main(process.argv.slice(2));
