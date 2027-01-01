// examples/chores and its README: the app passes both checks, and what the README says happens when
// an agent adds a rule of its own (the code, its test, and the output) is what happens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const example = path.join(root, "examples", "chores");
const app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "gwt-example-")));
process.on("exit", () => fs.rmSync(app, { recursive: true, force: true }));
for (const name of ["src", "tests", "docs", "package.json"]) fs.cpSync(path.join(example, name), path.join(app, name), { recursive: true });
// this checkout in place of the published package
fs.mkdirSync(path.join(app, "node_modules", "itsybit-gwt"), { recursive: true });
for (const name of ["package.json", "gwt.mjs", "beyond.mjs"]) fs.copyFileSync(path.join(root, name), path.join(app, "node_modules", "itsybit-gwt", name));
fs.mkdirSync(path.join(app, ".git"));   // the root its paths are relative to

const scripts = JSON.parse(fs.readFileSync(path.join(app, "package.json"), "utf8")).scripts;
const env = { ...process.env };
delete env.NODE_TEST_CONTEXT;
const run = (args) => spawnSync(process.execPath, args, { cwd: app, encoding: "utf8", env });
const tests = () => run(["--test", "tests/chores.test.mjs"]);
const planCheck = () => {
  const args = scripts["test:plan"].replace("gwt-beyond ", "").replace("tests/*.test.mjs", "tests/chores.test.mjs").split(" ");
  return run([path.join("node_modules", "itsybit-gwt", "beyond.mjs"), ...args]);
};

test("the example passes its tests and its plan check", () => {
  assert.equal(tests().status, 0);
  const r = planCheck();
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test("an agent's own rule, with its own test: the tests pass, the plan check stops it, as the README prints it", () => {
  const readme = fs.readFileSync(path.join(example, "README.md"), "utf8");
  const [rule, itsTest] = [...readme.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]);
  const printed = readme.split("The plan check isn't:\n\n```\n")[1].split("```")[0];
  const edit = (file, change) => fs.writeFileSync(path.join(app, file), change(fs.readFileSync(path.join(app, file), "utf8")));
  edit("src/claim.js", (s) => s.replace("  return { events", () => `${rule}  return { events`));
  edit("tests/chores.test.mjs", (s) => s.replace(/\}\);\s*$/, () => `\n${itsTest}});\n`));
  assert.equal(tests().status, 0);
  const r = planCheck();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  // the example runs the published version, which has no --slices yet: its reminder isn't in the README
  assert.equal(r.stdout + r.stderr.replace(/^gwt-beyond: only the slice files.*\n/m, ""), printed);
});
