// Tests for the harness itself. Each fixture is a spec file run in its own
// `node --test` process, the way an app runs its specs, with GWT_EXPORT set to a
// fresh folder; these tests read what it passed, failed and exported.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => path.join(here, "fixtures", name);

function run(name, { exportTo = true, env: extra = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gwt-"));
  const env = { ...process.env };
  delete env.GWT_EXPORT;
  delete env.GWT_RUN_PENDING;
  delete env.NODE_TEST_CONTEXT;   // the child runs its own tests, not as part of this run
  if (exportTo) env.GWT_EXPORT = dir;
  Object.assign(env, extra);
  const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", fixture(name)], { env, encoding: "utf8" });
  const count = (k) => Number((r.stdout.match(new RegExp(`^# ${k} (\\d+)`, "m")) || [])[1]);
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
  return { status: r.status, out: r.stdout + r.stderr, pass: count("pass"), fail: count("fail"), dir, files: fs.readdirSync(dir), read };
}

const lineOf = (file, text) =>
  fs.readFileSync(fixture(file), "utf8").split("\n").findIndex((l) => l.includes(text)) + 1;

test("passing scenarios pass, and each is exported in source order", () => {
  const r = run("fx-passing.mjs");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.pass, 7);
  assert.deepEqual(r.files, ["fx-passing.test.json"]);
  const all = r.read("fx-passing.test.json");
  assert.deepEqual(all.map((s) => s.title), [
    "Anybody can take a free chore",
    "A taken chore can't be taken by anybody else",
    "Taking your own chore again records nothing",
    "A whole event matches whole",
    "A helper arrow hides the slice",
    "An explicit slice wins",
    "The board shows who has taken a chore",
  ]);
});

test("a command scenario exports the .NET twin's shape, key for key", () => {
  const [first] = run("fx-passing.mjs").read("fx-passing.test.json");
  assert.deepEqual(Object.keys(first), ["chapter", "title", "given", "when", "whenData", "then", "spec", "slice"]);
  assert.deepEqual(first, {
    chapter: "Chores",
    title: "Anybody can take a free chore",
    given: [{ type: "ChoreCreated", data: { choreId: "c-1", name: "Dishes" } }],
    when: "Claim Chore",
    whenData: { choreId: "c-1", by: "Nova" },
    then: { events: [{ type: "ChoreClaimed", data: { choreId: "c-1", by: "Nova", on: "2026-10-24" } }] },
    spec: { file: "test/fixtures/fx-passing.mjs", line: lineOf("fx-passing.mjs", 'scenario("Anybody can take') },
    slice: { type: "chores", method: "claimChore", file: "test/fixtures/chores.cjs", line: lineOf("chores.cjs", "function claimChore") },
  });
});

test("a refusal exports as rejected, an accepted no-change as nothing", () => {
  const all = run("fx-passing.mjs").read("fx-passing.test.json");
  assert.deepEqual(all[1].then, { rejected: "Someone else has taken that one" });
  assert.deepEqual(all[2].then, { nothing: true });
  assert.equal(all[2].given.length, 2, "nested lists of Given events are flattened");
});

test("whole events and predicates match, and the given object passes through", () => {
  const s = run("fx-passing.mjs").read("fx-passing.test.json")[3];
  assert.deepEqual(s.given, [{ type: "ChoreCreated", data: { choreId: "c-1", name: "Dishes" } }]);
  assert.equal(s.then.events[0].data.on, "2026-10-24");
});

test("a helper written in the spec has no slice; .slice(fn) names it", () => {
  const all = run("fx-passing.mjs").read("fx-passing.test.json");
  assert.equal("slice" in all[4], false, "an arrow in the spec file is not the slice");
  assert.equal("whenData" in all[5], false, "a When with no input has no whenData");
  assert.deepEqual(all[5].slice, { type: "chores", method: "claimChore", file: "test/fixtures/chores.cjs", line: lineOf("chores.cjs", "function claimChore") });
});

test("a view exports its value with a null when, and its projection as the slice", () => {
  const v = run("fx-passing.mjs").read("fx-passing.test.json")[6];
  assert.deepEqual(Object.keys(v), ["chapter", "title", "given", "when", "then", "spec", "slice"]);
  assert.equal(v.when, null);
  assert.deepEqual(v.then, { view: "Chore Board", value: { chores: [{ choreId: "c-1", name: "Dishes", takenBy: "Nova" }] } });
  assert.equal(v.slice.method, "choreBoard");
});

test("every wrong expectation fails, and nothing failing is exported", () => {
  const r = run("fx-failing.mjs");
  assert.notEqual(r.status, 0);
  assert.equal(r.pass, 0, r.out);
  assert.equal(r.fail, 15, r.out);
  assert.match(r.out, /expected accepted with no change, refused: "No such chore"\. If the refusal is intended, assert it: thenNothing\("No such chore"\)/);
  assert.deepEqual(r.files, []);
  assert.match(r.out, /Failing › wrong field/);
  assert.match(r.out, /refused: No such chore/);
});

test("without GWT_EXPORT nothing is written", () => {
  const r = run("fx-passing.mjs", { exportTo: false });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(r.files, []);
});

test("envelope-shaped events go in and come out as { type, data }", () => {
  const r = run("fx-envelope.mjs");
  assert.equal(r.status, 0, r.out);
  const [s] = r.read("fx-envelope.test.json");
  assert.deepEqual(s.given, [{ type: "ListCreated", data: { listId: "l-1", name: "Groceries" } }]);
  assert.deepEqual(s.then, { events: [{ type: "ListRenamed", data: { listId: "l-1", name: "Shopping" } }] });
  assert.equal(s.slice.type, "fx-envelope");
  assert.equal(s.slice.method, "rename");
});

// ── pending scenarios: pending comes from the stub (NotBuiltYet), not from a mark ──────────

test("a stub that throws NotBuiltYet is pending: reported as todo, never fails the run", () => {
  const r = run("fx-pending.mjs");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.fail, 0, r.out);
  assert.equal(r.pass, 1, r.out);   // the real slice
  assert.match(r.out, /# TODO not built yet/);
  assert.equal((r.out.match(/^# todo (\d+)/m) || [])[1], "4", r.out);
});

test("with GWT_RUN_PENDING=1 the stubs' scenarios are red, the real slice still passes", () => {
  const r = run("fx-pending.mjs", { env: { GWT_RUN_PENDING: "1" } });
  assert.notEqual(r.status, 0);
  assert.equal(r.fail, 4, r.out);
  assert.equal(r.pass, 1, r.out);
  assert.doesNotMatch(r.out, /# TODO/);
});

test("GWT_RUN_PENDING=0 or empty is the same as unset", () => {
  for (const v of ["0", ""]) {
    const r = run("fx-pending.mjs", { env: { GWT_RUN_PENDING: v } });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /# TODO not built yet/);
  }
});

test("a pending scenario is exported as not passing yet, with the planned outcome; live ones have no pending fields", () => {
  const all = run("fx-pending.mjs").read("fx-pending.test.json");
  assert.deepEqual(all.map((s) => s.title), [
    "Events from a stub", "A refusal from a stub", "Nothing from a stub", "A view from a stub", "A real slice that passes",
  ]);
  const [events, refusal, nothing, view, live] = all;

  assert.deepEqual(Object.keys(events), ["chapter", "title", "given", "when", "whenData", "then", "spec", "slice", "pending", "passing", "pendingReason"]);
  assert.equal(events.pending, true);
  assert.equal(events.passing, false);
  assert.equal(events.pendingReason, "not built yet");
  assert.deepEqual(events.then, { events: [{ type: "ChoreReleased", data: { choreId: "c-1", by: "ANY", on: "(predicate)" } }] });
  assert.equal(events.when, "Release Chore");
  assert.deepEqual(events.whenData, { choreId: "c-1", by: "Nova" });
  assert.equal(events.slice.method, "releaseChore");

  assert.deepEqual(refusal.then, { rejected: "Not yours to release" });
  assert.equal(refusal.passing, false);
  assert.equal(refusal.pendingReason, "not built yet");
  assert.deepEqual(nothing.then, { nothing: true });
  assert.equal(nothing.passing, false);

  assert.deepEqual(view.then, { view: "Chore Report", value: { total: "ANY", chores: [{ choreId: "c-1" }] } });
  assert.equal(view.when, null);
  assert.equal(view.passing, false);
  assert.equal(view.slice.method, "choreReport");

  assert.deepEqual(Object.keys(live), ["chapter", "title", "given", "when", "whenData", "then", "spec", "slice"]);
  assert.deepEqual(live.then, { events: [{ type: "ChoreClaimed", data: { choreId: "c-1", by: "Nova", on: "2026-10-24" } }] });
});

test("run red or not, the export is the same", () => {
  const a = run("fx-pending.mjs").read("fx-pending.test.json");
  const b = run("fx-pending.mjs", { env: { GWT_RUN_PENDING: "1" } }).read("fx-pending.test.json");
  assert.deepEqual(b, a);
});

test("a real slice's wrong result, and any other error, is an ordinary failure, not pending", () => {
  const r = run("fx-pending-real-fail.mjs");
  assert.notEqual(r.status, 0, r.out);
  assert.equal(r.fail, 3, r.out);
  assert.doesNotMatch(r.out, /# TODO/);
  assert.match(r.out, /boom/);
  assert.match(r.out, /Not implemented: Release Chore/);
  assert.deepEqual(r.files, []);   // nothing exported: none of them passed or is pending
});

test("misuse is an ordinary failure, with a stub or not", () => {
  const r = run("fx-misuse.mjs");
  assert.notEqual(r.status, 0, r.out);
  assert.equal(r.fail, 3, r.out);
  assert.match(r.out, /then needs events/);
  assert.match(r.out, /drop the When/);
  assert.match(r.out, /has no When/);
  assert.deepEqual(r.files, []);
});

test("a NotBuiltYet in an AggregateError, or from a duplicate install (matched by name), is pending", () => {
  const r = run("fx-pending-wrapped.mjs");
  assert.equal(r.status, 0, r.out);
  assert.equal(r.fail, 0, r.out);
  assert.equal((r.out.match(/^# todo (\d+)/m) || [])[1], "2", r.out);
  assert.equal(run("fx-pending-wrapped.mjs", { env: { GWT_RUN_PENDING: "1" } }).fail, 2);
});

test("an AggregateError that is mixed, or holds something else, is an ordinary failure", () => {
  const r = run("fx-pending-wrapped-fail.mjs");
  assert.notEqual(r.status, 0, r.out);
  assert.equal(r.fail, 2, r.out);
  assert.doesNotMatch(r.out, /# TODO/);
  assert.deepEqual(r.files, []);
});

test("NotBuiltYet carries the name NotBuiltYet", async () => {
  const { NotBuiltYet } = await import("../gwt.mjs");
  assert.equal(new NotBuiltYet().name, "NotBuiltYet");
  assert.equal(new NotBuiltYet().message, "not built yet");
});

test("a slice that writes to the history it was given doesn't change the exported Given", () => {
  const r = run("fx-mutating.mjs");
  assert.equal(r.status, 0, r.out);
  const [s] = r.read("fx-mutating.test.json");
  assert.deepEqual(s.given, [{ type: "Started", data: { id: "s-1" } }]);
});
