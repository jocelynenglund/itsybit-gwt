# itsybit-gwt

## How it works

You write down what should happen, as a small story:

- **Given** what has already happened: *the dishes were added, and Nova took them*
- **When** somebody does something: *Nils tries to take them*
- **Then** this is the answer: *"Someone else has taken that one"*

The library gives the "Given" to your code, runs the "When", and checks that the answer is the "Then". It needs no database or server, so it's quick.

The same stories can be saved as a picture of your app, so you can compare what you planned with what was built. And `gwt-beyond` shows you the rules in the code that no story asked for.

```
  Plan                 Test                  Code
  the stories   --->   each story,    --->   makes every
  you want             as a test             test pass
      ^                                          |
      |                                          v
      +--------------   Check   <----------------+
           gwt-beyond: is there a rule in
           the code that no story asked for?
           Add it to the plan, or take it out.
```

## The details

Given / When / Then scenarios for plain-JS event-sourced slices. They run as ordinary
`node:test` tests, and with `GWT_EXPORT` set they also write the event model they describe,
using the events the code really produced, in exactly the shape its .NET twin,
[ItsyBIT.Gwt](https://github.com/jocelynenglund/itsybit-gwt-dotnet), writes. [Event Book](https://eventbook.itsybit.se)'s Import reads both,
so the model you planned and the model your tests describe can be compared.

One file (`gwt.mjs`), no dependencies, Node 20 or later. The package also has a command,
[`gwt-beyond`](#gwt-beyond-what-the-code-does-that-the-plan-doesnt-ask-for).

## The convention

The same as the .NET one, in JS clothes:

- **Events and commands are plain objects.** By default an event is flat,
  `{ type: "TaskAdded", id, title }`; `configure({ shape: "envelope" })` switches a spec
  file to `{ type, data: { … } }`.
- **A command slice** is a pure function `decide(history, input, …extra)`. It folds the
  history itself and returns `{ events: [...] }` (an empty list records nothing, such as a
  double tap), `{ rejected: "Why", kind: "Conflict" }`, or just an array of events. The day,
  the clock and minted ids come in as arguments.
- **A view** is a pure function `project(history, …extra)`.
- **The store stays outside**: the app loads its events, calls the slice and appends what it
  returns.

## Install

```bash
npm install --save-dev itsybit-gwt
```

It has no dependencies and needs Node 20 or newer. Earlier versions (up to 0.2.0) were
published as `@jocelynenglund/itsybit-gwt` on GitHub Packages; the code is the same, only
the import name changed.

## A worked example

```js
// src/chores.js — the slices
function choreState(history, choreId) { /* fold ChoreCreated / ChoreClaimed for one chore */ }

function claimChore(history, cmd, today) {
  const chore = choreState(history, cmd.choreId);
  if (!chore.name) return { rejected: "No such chore", kind: "NotFound" };
  if (chore.by === cmd.by) return { events: [] };                          // a double tap
  if (chore.by) return { rejected: "Someone else has taken that one", kind: "Conflict" };
  return { events: [{ type: "ChoreClaimed", choreId: cmd.choreId, by: cmd.by, on: today }] };
}

function choreBoard(history) { /* { chores: [{ choreId, name, takenBy }] } */ }

module.exports = { claimChore, choreBoard };
```

```js
// tests/gwt/chores.test.mjs — the specs: one chapter per feature, one scenario per test
import { createRequire } from "node:module";
import { chapter, scenario, ANY } from "itsybit-gwt";
const { claimChore, choreBoard } = createRequire(import.meta.url)("../../src/chores.js");

const TODAY = "2026-10-24";
const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

chapter("Chores", () => {
  scenario("Anybody can take a free chore")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)
    .then(["ChoreClaimed", { choreId: "c-1", by: "Nova", on: ANY }]);

  scenario("A chore somebody has taken can't be taken by anybody else")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }])
    .when("Claim Chore", { choreId: "c-1", by: "Nils" }, claimChore, TODAY)
    .thenNothing("Someone else has taken that one", "Conflict");

  scenario("The board shows who has taken a chore")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }])
    .thenView("Chore Board", choreBoard, { chores: [{ takenBy: "Nova" }] });
});
```

```json
{ "scripts": { "test:gwt": "node --test tests/gwt/*.test.mjs" } }
```

## The API

- **`chapter(name, body)`**: a feature area, the model's chapter. It is a `describe()`.
- **`scenario(title)`**: one test. Its title is the scenario's name in the model.
- **`.given(...events)`**: the history, in order. Each is a `[type, data]` tuple or an event
  in the app's own shape; lists are flattened, so `.given(base, extra)` works. The slice
  receives the events in the app's shape.
- **`.when("Command Name", input, decide, ...extra)`**: the harness calls
  `decide(history, input, ...extra)` and exports `input` as `whenData`. The name is the
  command's name in the model. `.when("Command Name", decide)` calls `decide(history)` and
  has no `whenData`. `decide` may be async.
- **`.then(...expected)`**: exactly these events, in order. A `[type, fields]` tuple checks
  only the fields named (`["X", {}]` checks only the type); an event object must match whole.
  `ANY` matches any value, and a function is a predicate on the value.
- **`.thenNothing()`**: no events, accepted with no change. It fails on a refusal
  (`expected accepted with no change, refused: "<reason>". If the refusal is intended, assert it: thenNothing("<reason>")`); **breaking in 0.2.0**: a bare
  `thenNothing()` no longer accepts a refusal, pass the reason.
  **`.thenNothing(reason, kind)`**: refused with exactly that text (and that `kind`, if given).
- **`.thenView("View Name", project, expected, ...extra)`**: no When. The harness calls
  `project(history, ...extra)`. Objects in `expected` check only the fields named, arrays
  item by item with the same length; `exact(value)` compares whole.
- **`.slice(fn)`**: names the slice when the When / ThenView function doesn't show it.
- **`NotBuiltYet`**: the error a slice stub throws until the real slice is written. Its
  scenarios are pending. See [Pending scenarios](#pending-scenarios).
- **`configure({ shape })`**: `"flat"` (default), `"envelope"`, or
  `{ typeOf(e), dataOf(e), make(type, data) }`.

Values are compared after a JSON round trip, as they are exported.

## Pending scenarios

Pending comes from the stub, not from a mark in the spec. A slice generated from a plan starts
as a stub that throws `NotBuiltYet`:

```js
import { NotBuiltYet } from "itsybit-gwt";
export function releaseChore(history, input) { throw new NotBuiltYet(); }
```

```js
scenario("A chore can be released")
  .given(["ChoreCreated", { choreId: "c-1", name: "Dishes" }])
  .when("Release Chore", { choreId: "c-1" }, releaseChore)   // the stub throws NotBuiltYet
  .then(["ChoreReleased", { choreId: "c-1" }]);
```

- **While the stub throws `NotBuiltYet`** (in a When's slice or a ThenView's project), the
  scenario is pending: it is registered as `node:test` todo, so it is reported but never fails
  the run. CI and deploys are not blocked.
- **With `GWT_RUN_PENDING=1`** (any value but empty or `0`) the error is rethrown and the
  scenario is red. That is how a builder runs them on demand.
- **In the export**, a pending scenario appears in the same place as the others, with
  `"pending": true`, `"passing": false` and `"pendingReason": "not built yet"`, and `then` is the
  planned outcome from the spec: `{events: [{type, data}]}` (the fields you named; `ANY` as
  `"ANY"`, a predicate as `"(predicate)"`), `{rejected: reason}` or `{nothing: true}`, or
  `{view, value: expected}`.
- **Replace the stub and the scenarios are live.** A real slice that doesn't throw
  `NotBuiltYet` runs as an ordinary scenario: a pass is a pass, a wrong result is a failure,
  and the export has no pending fields. Any other error (including a plain
  `new Error("Not implemented")`) is an ordinary failure, never pending.
- **Wrapping is looked through, one level, on purpose**: an `AggregateError` whose errors are
  all `NotBuiltYet` is pending too; any other inner error, or a mix, is an ordinary failure.
- **Matched by name as well as `instanceof`** (`e.name === "NotBuiltYet"`), so a duplicate
  install of this package, with its own `NotBuiltYet` class, still works.
- **A `NotBuiltYet` thrown from a helper inside an otherwise built slice keeps that scenario
  pending**, never green: the unfinished part is still unfinished. `GWT_RUN_PENDING=1`
  surfaces it red.
- **Misuse is an ordinary failure**: `then()` with no events, `thenView` after a `.when`, a
  `.then` with no `.when`.

## The export

With `GWT_EXPORT=<dir>`, each spec file writes `<dir>/<file>.test.json`
(`days.test.mjs` → `days.test.json`), one entry per passing scenario, in source order:

```json
[{ "chapter": "Chores", "title": "Anybody can take a free chore",
   "given": [{ "type": "ChoreCreated", "data": { "choreId": "c-1", "name": "Dishes" } }],
   "when": "Claim Chore", "whenData": { "choreId": "c-1", "by": "Nova" },
   "then": { "events": [{ "type": "ChoreClaimed", "data": { "choreId": "c-1", "by": "Nova", "on": "2026-10-24" } }] },
   "spec": { "file": "tests/gwt/chores.test.mjs", "line": 10 },
   "slice": { "type": "chores", "method": "claimChore", "file": "src/chores.js", "line": 5 } }]
```

`then` is `{events}`, `{rejected}`, `{nothing: true}` or `{view, value}`; a view's `when` is
`null`. `type` and `data` are the event's type and its other fields (or its `data`, for
envelopes).

### Where `spec` and `slice` come from

- **`spec`** is the line that called `scenario(...)`, from the V8 call stack, relative to the
  repo root (the first folder up holding `.git`, a folder or a worktree's file).
- **`slice`** is the function the harness calls: the one passed to `.when` / `.thenView`, or
  the one named with `.slice(fn)`. Its location is V8's own `[[FunctionLocation]]`, read
  in-process through `node:inspector` (`Runtime.getProperties`, and the script's URL from
  `Debugger.scriptParsed`); bound functions are followed to their target. `type` is the
  file's stem (`decide.js` → `decide`) and `method` the function's name. That is why the
  slice and its extra arguments are passed to `.when` separately: the harness then holds the
  real function. A function written in the spec file itself, such as
  `(h, i) => addTask(h, i, DAY)`, is a helper, not the slice, so the scenario has no `slice`
  unless `.slice(addTask)` names it. Nothing here throws: a function it can't locate leaves
  `slice` out.

The inspector is only touched while exporting.

## gwt-beyond: what the code does that the plan doesn't ask for

A plan says what the app should do, one scenario at a time. Code often does a bit more: a
refusal somebody added on the way, a branch nobody talked about. `gwt-beyond` runs **only the
scenarios your plan has** and lists the slice code none of them reaches. Your own extra tests
don't count: they cover the code, but the plan never asked for it. Each line is a question: add
it to the plan, or take it out of the code.

```bash
npx gwt-beyond --plan plan.json --slices src -- tests/gwt/*.test.mjs
```

```
3 scenarios in the plan, 3 with a test, 0 without.

Code no planned scenario reaches:

Refusals (1)
  src/chores.js:4  return { rejected: "Someone else has taken that one" };
```

- **The plan** is Event Book's model JSON (☰ → Export… → JSON), or a GWT export or build book
  (what `GWT_EXPORT` writes). A book's raw event list (`.eventbook`) is refused.
- **Scenarios are matched** by chapter and title, ignoring case and extra spaces. A title that
  only one scenario has on each side matches even if the chapter is named differently, and is
  listed as such. Planned scenarios without a test, and tests that aren't in the plan, are
  listed too. Failing and pending planned scenarios are named.
- **After `--`** comes what you'd give `node --test`: the spec files, and any options they
  need (`--import tsx`, `--test-concurrency=4`).
- **A plan in more than one book:** give `--plan` once for each file. Two slices in different
  chapters can have a scenario with the same title. Then the chapter decides which is which, so name
  the chapters in your tests as the plan does.
- **Looked at** are the files your scenarios name as their slice (see
  [`spec` and `slice`](#where-spec-and-slice-come-from)). A slice that no planned scenario runs is
  listed as "the whole slice", and so is every refusal in it.
- **`--slices src/slices`** also looks at slices no scenario names: give it the folder your slices
  are in, or a file, as often as you need. Without it, a slice that has no scenario at all is not
  known to exist, so nothing is listed for it. Use it with `--fail-on`, or a new slice without a
  single scenario passes.
- **`--all`** also shows the small fallbacks (`?? null`, `: 0`). **`--json`** gives the whole
  report for another program; small fallbacks are in it, with `"kind": "small"`.
- **It only reports, unless you ask it to block.** Exit 0 whether or not anything is listed.
  `--fail-on refusals` exits 1 when a refusal is listed, `--fail-on all` also for other branches and
  whole slices; small fallbacks never block. What stops the build is marked as a failure: `✖`, and
  red in a terminal (not with `NO_COLOR`). Exit 2 always means it couldn't check: a wrong plan
  file, no planned scenario with a test, or tests that can't run. Start with `refusals`: most apps
  have other branches listed from day one.
- The same code and plan give the same output, byte for byte. It needs `gwt.mjs` 0.3.0 or
  later in the tests, and works with a vendored copy of it too.

### In your automatic tests

[examples/chores](https://github.com/jocelynenglund/itsybit-gwt/tree/main/examples/chores) is a small app with the plan check next to its tests:
the npm script, a GitHub Actions job, what to tell a coding agent, and how to start in an app that
already exists. It shows an agent adding its own rule with its own test, and the check stopping it.

### What it can't see

It knows which code ran, not whether the code is right. An empty list doesn't mean the code
follows the plan.

- **A rule that is missing from the code.** The plan says a done chore can't be claimed, the
  code never checks: there is no line to list. (A planned scenario for it would fail, and
  without one nothing shows it.)
- **A wrong rule that runs.** The plan means "at most 3 stars", the code says
  `if (cmd.stars > 5) return { rejected: "Too many stars" };`. With scenarios for 2 and 9
  stars, every part of it runs.
- **An extra condition in a line that is needed anyway.** In
  `if (!cmd.name || cmd.name.length > 40) return { rejected: "Give it a short name" };` the
  plan only asks for a name. Its scenarios run the whole line, so the limit of 40 isn't listed.
- **A path with no code of its own**, such as an `if` without `else` that was always true.
- **A slice no scenario names**, unless `--slices` points at it.
- **Code outside the slice files**: shared folds and helpers in other files, stores,
  endpoints, screens. So is a file that only scenarios with no named slice reach.
- **Code that runs when a file is loaded**, or while a spec file builds its Given events,
  counts as reached.

## Publishing

`git tag v0.5.0 && git push origin v0.5.0` runs `.github/workflows/publish.yml`: the harness's own
tests (`npm test`), then `npm publish` to npmjs.org with npm trusted publishing (no token: the
registry trusts this repo's workflow). The version comes from the tag.

## Vendoring

`gwt.mjs` is self-contained. An app that would rather not add a dependency can copy it to
`tests/gwt/gwt.mjs`; its first line names the version.

## Changes

- **0.5.0**: `gwt-beyond` no longer passes over slices without scenarios. `--slices <folder>` looks at
  the ones no scenario names, and the refusals in a slice no planned scenario runs are listed, so
  `--fail-on refusals` stops on them: a build that passed on 0.4 can fail. `--plan` can be given more
  than once.
- **0.4.1**: with `--fail-on`, what stops the build is marked `✖`, and red in a terminal.
- **0.4.0**: `gwt-beyond --fail-on refusals` (or `all`) exits 1 when code no planned scenario reaches
  is listed, so a build can stop on it. Without it nothing changes.
- **0.3.0**: `gwt-beyond`, a command that lists the slice code no planned scenario reaches.
  `gwt.mjs` answers it through the `GWT_BEYOND_DIR` and `GWT_BEYOND_ONLY` variables and behaves as
  before without them.
- **0.2.2**: slices and views get their own copy of the history, so a slice that writes to it can't
  change the exported Given. `configure()` documents that it sets the shape for the whole test
  process. Its own public repo, and Event Book by name.
- **0.2.1**: published to npmjs.org with trusted publishing.
- **0.2.0**: a bare `.thenNothing()` means "accepted, no change" (breaking); pending scenarios come
  from a `NotBuiltYet` stub.

## Licence

MIT.
