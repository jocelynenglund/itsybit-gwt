// gwt-beyond, run as a command against the small app in fixtures/beyond: what it lists, what it
// matches, and what it refuses to do.
import { match as matchNames } from "../beyond.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { blankComments, blocked, format, match, planScenarios } from "../beyond.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, "fixtures", "beyond");
const cli = path.join(here, "..", "beyond.mjs");
const SPECS = ["tests/chores.spec.mjs", "tests/pets.spec.mjs"];
const planFile = path.join(app, "plan.json");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "beyond-test-"));
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));

const childEnv = (extra = {}) => {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
};
const run = (args, env) => spawnSync(process.execPath, [cli, ...args], { cwd: app, encoding: "utf8", env: childEnv(env) });
const report = (plan = planFile, tests = SPECS, env) => {
  const r = run(["--plan", plan, "--json", "--", ...tests], env);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
let saved = 0;
const save = (data) => {
  const file = path.join(tmp, `plan-${++saved}.json`);
  fs.writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
  return file;
};
const thePlan = () => JSON.parse(fs.readFileSync(planFile, "utf8"));
const without = (name) => {
  const plan = thePlan();
  for (const c of plan.chapters) for (const s of c.slices) s.scenarios = s.scenarios.filter((x) => x.name !== name);
  return save(plan);
};
// "claim.js:kind:code", so a test doesn't hang on line numbers
const short = (r) => r.beyond.map((o) => `${path.basename(o.file)}:${o.kind}:${o.code}`);
const lineOf = (file, text) => fs.readFileSync(path.join(app, file), "utf8").split("\n").findIndex((l) => l.includes(text)) + 1;

const WHOLE = report();

test("lists the refusals and branches no planned scenario reaches, sorted by file and line", () => {
  const expected = [
    'add.js:refusal:return { rejected: "A chore needs a name" };',
    'add.js:refusal:return { rejected: "A pet needs a name" };',
    'claim.js:small:?? ""',
    'claim.js:refusal:return { rejected: "Someone else has taken that one" };',
    "claim.js:branch:const note = `with ${cmd.helper}",
    "remind.js:slice:the whole slice (remind)",
  ];
  assert.equal(WHOLE.beyond.length, expected.length);
  short(WHOLE).forEach((line, i) => assert.ok(line.startsWith(expected[i]), line));
  for (const o of WHOLE.beyond) assert.match(o.file, /^test\/fixtures\/beyond\/src\/\w+\.js$/);
  assert.equal(WHOLE.beyond.find((o) => o.code.includes("Someone")).line, lineOf("src/claim.js", "Someone else"));
});

test("says which planned scenarios have no test, which tests aren't planned, and what matched by title", () => {
  assert.deepEqual(WHOLE.plan, {
    scenarios: 7,
    matched: 6,
    titleOnly: [{ chapter: "Overview", title: "The board lists chores", testChapter: "Chores" }],
    withoutTest: [{ chapter: "Chores", title: "Two kids swap" }],
  });
  assert.deepEqual(WHOLE.testsNotInPlan, [
    { chapter: "Chores", title: "A taken chore stays taken" },
    { chapter: "Reminders", title: "A reminder goes out" },
  ]);
  assert.deepEqual(WHOLE.failed, [{ chapter: "Chores", title: "A claimed chore can be released", status: "pending" }]);
});

test("a planned scenario taken out shows its code, though the app's own test still covers it", () => {
  const taken = (r) => short(r).some((s) => s.includes("No such chore"));
  assert.equal(taken(WHOLE), false);
  const r = report(without("  a chore that isn't there   CAN'T be claimed "));
  assert.equal(taken(r), true);
  assert.ok(r.testsNotInPlan.some((t) => t.title === "A chore that isn't there can't be claimed"));
});

test("a title two chapters share is matched by its chapter", () => {
  const plan = thePlan();
  plan.chapters = plan.chapters.filter((c) => c.name !== "Pets");
  const r = report(save(plan));
  assert.deepEqual(r.testsNotInPlan.filter((t) => t.title === "It can be added"), [{ chapter: "Pets", title: "It can be added" }]);
  assert.ok(short(r).includes("add.js:slice:the whole slice (addPet)"));
});

test("a renamed scenario is never dropped in silence", () => {
  const plan = thePlan();
  plan.chapters[0].slices[1].scenarios[1].name = "Anybody may claim a free chore";
  const r = report(save(plan));
  assert.ok(r.plan.withoutTest.some((s) => s.title === "Anybody may claim a free chore"));
  assert.ok(r.testsNotInPlan.some((s) => s.title === "Anybody can claim a free chore"));
});

test("the same code and plan give the same bytes, and nothing temporary is in them", () => {
  const args = ["--plan", planFile, "--json", "--", ...SPECS];
  const a = run(args), b = run(args);
  assert.equal(a.stdout, b.stdout);
  assert.ok(!a.stdout.includes(os.tmpdir()) && !a.stdout.includes(app));
});

test("a GWT export and a build book work as the plan too", () => {
  const dir = path.join(tmp, "export");
  const r = spawnSync(process.execPath, ["--test", ...SPECS], { cwd: app, env: childEnv({ GWT_EXPORT: dir }) });
  assert.equal(r.status, 0);
  const files = fs.readdirSync(dir).sort().map((file) => ({ file, scenarios: JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) }));
  for (const plan of [files.flatMap((f) => f.scenarios), { app: "chores", files }]) {
    const got = report(save(plan));
    assert.equal(got.plan.scenarios, 8);
    assert.equal(got.plan.matched, 8);
    assert.deepEqual(got.testsNotInPlan, []);
  }
});

test("GWT_EXPORT and GWT_RUN_PENDING of the caller are left out of the runs", () => {
  const dir = path.join(tmp, "not-written");
  assert.deepEqual(report(planFile, SPECS, { GWT_EXPORT: dir, GWT_RUN_PENDING: "1" }), WHOLE);
  assert.equal(fs.existsSync(dir), false);
});

test("the text puts refusals first and counts the small fallbacks, which --all shows", () => {
  const plain = run(["--plan", planFile, "--", ...SPECS]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.ok(plain.stdout.indexOf("Refusals (3)") < plain.stdout.indexOf("Other branches (2)"));
  assert.match(plain.stdout, /\+ 1 small fallback \(\?\? null, : 0\): --all shows them/);
  assert.match(plain.stdout, /claim\.js:\d+ {2}return \{ rejected: "Someone else/);
  assert.match(run(["--plan", planFile, "--all", "--", ...SPECS]).stdout, /Small fallbacks \(1\)\n {2}\S+claim\.js:\d+ {2}\?\? ""/);
});

test("a loader that rewrites the slices (as tsx does) lists the same, through its source map", () => {
  assert.deepEqual(report(planFile, ["--import", "./minify.mjs", ...SPECS]).beyond.map((o) => [o.line, o.kind]),
    WHOLE.beyond.map((o) => [o.line, o.kind]));
});

test("two tests with one chapter and title both run, and a failing one is named", () => {
  const plan = save({ format: "event-book-model", chapters: [{ name: "Chores", slices: [{ scenarios: [{ name: "It can be added" }] }] }] });
  const r = report(plan, ["other/twice.spec.mjs"]);
  assert.deepEqual(r.failed, [{ chapter: "Chores", title: "It can be added", status: "failed" }]);
  assert.ok(!short(r).some((s) => s.includes("A chore needs a name")), "the second one ran too");
});

test("wrong input and tests that can't run exit 2 and list nothing", () => {
  const refused = (args, message) => {
    const r = run(args);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, message);
  };
  const go = (plan, ...tests) => ["--plan", plan, "--", ...(tests.length ? tests : SPECS)];
  refused(go(save([{ type: "ChapterAdded", data: {} }])), /export_file \{format: "model"\}/);
  refused(go(save([{ type: "ModelSnapshot", data: {} }])), /Export the book as JSON/);
  refused(go(save({ hello: 1 })), /no scenarios in the plan/);
  refused(go(save("not json")), /can't read the plan/);
  refused(go(path.join(tmp, "missing.json")), /can't read the plan/);
  refused(go(save([{ chapter: "X", title: "Nobody wrote this", given: [], then: { nothing: true } }])), /none of the plan's 1 scenarios has a test/);
  refused(go(planFile, "other/crash.spec.mjs"), /the tests can't run/);
  refused(go(planFile, "other/plain.spec.mjs"), /0\.3\.0 or later/);
  refused(["--plan", planFile], /no test files/);
  refused(["--", ...SPECS], /no --plan/);
  refused(["--frobnicate"], /unknown argument/);
});

test("matching ignores case and spacing; a title two tests share is not matched on its own", () => {
  const tests = [{ chapter: "A", title: "One" }, { chapter: "B", title: "Two" }, { chapter: "C", title: "Two" }];
  const m = match([{ chapter: "a ", title: "ONE" }, { chapter: "Z", title: "Two" }], tests);
  assert.equal(m.matched, 1);
  assert.deepEqual(m.withoutTest, [{ chapter: "Z", title: "Two" }]);
});

test("a plan's scenarios are read from the model JSON", () => {
  assert.deepEqual(planScenarios(thePlan())[0], { chapter: "Chores", title: "It can be added" });
});

test("comments are blanked, strings and regexes that look like them are not", () => {
  const src = 'const a = "//x"; // gone\n/* gone\n too */ const r = /\\/*[\'"]/g; const t = `${"}"} // kept`; a / 2; // gone';
  const out = blankComments(src);
  assert.equal(out.length, src.length);
  assert.ok(!out.includes("gone"));
  assert.ok(out.includes('"//x"') && out.includes("// kept") && out.includes("/*['\"]/g") && out.includes("a / 2;"));
});

test("the endings Event Book adds to an imported scenario's name don't stop it from matching", () => {
  const tests = [{ chapter: "Chores", title: "The same again" }, { chapter: "Chores", title: "Done and paid" }];
  const plan = [{ chapter: "Chores", title: "The same again · records nothing" }, { chapter: "Chores", title: "Done and paid · then also Paid, Thanked" }];
  const found = matchNames(plan, tests);
  assert.equal(found.matched, 2);
  assert.deepEqual([found.withoutTest, found.notInPlan, found.titleOnly], [[], [], []]);
});

// ── --fail-on ──

test("--fail-on exits 1 and says why on stderr; the report itself stays the same", () => {
  const plain = run(["--plan", planFile, "--json", "--", ...SPECS]);
  for (const [args, why] of [
    [["--fail-on", "refusals"], "3 refusals no planned scenario reaches"],
    [["--fail-on=all"], "5 pieces of code no planned scenario reaches"],   // not the small fallback
  ]) {
    const r = run(["--plan", planFile, "--json", ...args, "--", ...SPECS]);
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, new RegExp(`✖ gwt-beyond: --fail-on \\w+: ${why}\n$`));
    assert.equal(r.stdout, plain.stdout);
  }
  assert.equal(plain.status, 0);
});

test("what stops the build is marked as a failure, and nothing else is", () => {
  const report = { plan: { scenarios: 1, matched: 1, titleOnly: [], withoutTest: [] }, testsNotInPlan: [], failed: [],
    beyond: ["refusal", "slice", "branch", "small"].map((kind) => ({ file: "a.js", line: 1, code: kind, kind })) };
  const marked = (failOn, colour) => format({ report, noSlice: 0 }, { all: true, failOn, colour }).split("\n").filter((l) => /✖/.test(l));
  assert.deepEqual(marked(null), []);
  assert.deepEqual(marked("refusals"), ["  ✖ a.js:1  refusal"]);
  assert.deepEqual(marked("all"), ["  ✖ a.js:1  refusal", "  ✖ a.js:1  slice", "  ✖ a.js:1  branch"]);
  assert.deepEqual(marked("refusals", true), ["\x1b[31m  ✖ a.js:1  refusal\x1b[39m"]);
});

test("--fail-on with nothing to stop for", () => {
  const of = (...kinds) => ({ beyond: kinds.map((kind) => ({ kind })) });
  assert.equal(blocked(of("slice", "branch", "small"), "refusals"), null);
  assert.equal(blocked(of("small"), "all"), null);
  assert.equal(blocked(of("refusal"), null), null);
  assert.equal(blocked(of("refusal", "small"), "refusals"), "--fail-on refusals: 1 refusal no planned scenario reaches");
  assert.equal(blocked(of("slice"), "all"), "--fail-on all: 1 piece of code no planned scenario reaches");
});

test("a --fail-on it doesn't know, or can't check for, is exit 2: never a pass", () => {
  for (const args of [["--fail-on", "refusal"], ["--fail-on"], ["--fail-on="], ["--fail-on", "toString"]]) {
    const r = run(["--plan", planFile, ...args, "--", ...SPECS]);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /--fail-on is refusals or all/);
  }
  assert.equal(run(["--plan", "missing.json", "--fail-on", "refusals", "--", ...SPECS]).status, 2);
});

// ── slices no scenario runs ──

test("--slices lists a slice no scenario names, with its refusals, and --fail-on stops for them", () => {
  const args = ["--plan", planFile, "--json", "--slices", "src", "--", ...SPECS];
  const r = run(args);
  assert.equal(r.status, 0, r.stderr);
  const all = JSON.parse(r.stdout);
  assert.deepEqual(short(all).filter((l) => l.startsWith("swap.js")), [
    "swap.js:slice:the whole slice",
    `swap.js:refusal:if (cmd.from === cmd.to) return { rejected: "You can't swap with yourself" };`,
    'swap.js:refusal:return { rejected: "Nothing to swap" };',
  ]);
  assert.equal(all.beyond.find((o) => o.code.includes("Nothing to swap")).line, lineOf("src/swap.js", "Nothing to swap"));
  // the slices the scenarios do name are listed as before
  assert.deepEqual(short(all).filter((l) => !l.startsWith("swap.js")), short(WHOLE));
  const stopped = run(["--fail-on", "refusals", ...args]);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /5 refusals no planned scenario reaches/);
});

test("a helper --slices finds is listed for its refusals only, and a promise's reject is none", () => {
  const dir = fs.mkdtempSync(path.join(here, "fixtures", "beyond", "tmp-"));
  try {
    fs.writeFileSync(path.join(dir, "help.js"), `export const size = (n) => (n > 3 ? "big" : "small");
export function check(n) {
  if (n > 9) return { rejected: "Too many" };
  return null;
}
export const wait = () => new Promise((resolve, reject) => setTimeout(() => reject(new Error("late")), 1));
`);
    fs.writeFileSync(path.join(dir, "slice.js"), `import { check, size } from "./help.js";
export const count = (history, cmd) => check(cmd.n) ?? { events: [{ type: "Counted", size: size(cmd.n) }] };
`);
    fs.writeFileSync(path.join(dir, "count.spec.mjs"), `import { chapter, scenario } from "../../../../gwt.mjs";
import { count } from "./slice.js";
chapter("Counting", () => {
  scenario("Two").when("Count", { n: 2 }, count).then(["Counted", { size: "small" }]);
});
`);
    const plan = save([{ chapter: "Counting", title: "Two", given: [], then: {} }]);
    const r = run(["--plan", plan, "--json", "--slices", dir, "--", path.join(dir, "count.spec.mjs")]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(short(JSON.parse(r.stdout)), ['help.js:refusal:return { rejected: "Too many" };']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("--slices takes a file, and can be given more than once", () => {
  const r = run(["--plan", planFile, "--json", "--slices", "src/swap.js", "--slices=src/claim.js", "--", ...SPECS]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(short(JSON.parse(r.stdout)).includes("swap.js:slice:the whole slice"));
});

test("a --slices folder that isn't there, or holds no code, is exit 2", () => {
  for (const [folder, why] of [["nowhere", /no such file or folder: nowhere/], ["../../../.github", /no JavaScript or TypeScript files in/]]) {
    const r = run(["--plan", planFile, "--slices", folder, "--", ...SPECS]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, why);
  }
});

test("--fail-on without --slices says that slices no scenario names aren't checked", () => {
  const r = run(["--plan", planFile, "--fail-on", "refusals", "--", ...SPECS]);
  assert.match(r.stderr, /only the slice files your scenarios name were checked/);
  assert.doesNotMatch(run(["--plan", planFile, "--", ...SPECS]).stderr, /were checked/);
});

test("a slice only an unplanned scenario runs lists its refusals too", () => {
  const plan = thePlan();
  plan.chapters = plan.chapters.filter((c) => c.name !== "Pets");
  const lines = short(report(save(plan)));
  assert.ok(lines.includes("add.js:slice:the whole slice (addPet)"));
  assert.ok(lines.includes('add.js:refusal:if (!cmd.name) return { rejected: "A pet needs a name" };'), lines.join("\n"));
});

// ── a plan in more than one book ──

test("--plan more than once reads the plans together; a scenario two of them have counts once", () => {
  const whole = thePlan();
  const one = save({ ...whole, chapters: whole.chapters.slice(0, 1) });
  const r = run(["--plan", one, "--plan", planFile, "--json", "--", ...SPECS]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, run(["--plan", planFile, "--json", "--", ...SPECS]).stdout);
  const wrong = run(["--plan", planFile, "--plan", "missing.json", "--", ...SPECS]);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /missing\.json/);
});
