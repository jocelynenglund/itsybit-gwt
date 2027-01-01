# Chores: the plan check in your automatic tests

A small app with one slice, its scenarios as tests, and the plan they come from. Two checks run on
every change:

```bash
npm install
npm test            # do the scenarios pass?
npm run test:plan   # is there code the plan never asked for?
```

`test:plan` is one line in [package.json](package.json):

```json
"test:plan": "gwt-beyond --plan docs/plan.json --slices src --fail-on refusals -- tests/*.test.mjs"
```

Tests say the code does what was asked. The plan check says what else it does.

## See it stop something

Say a coding agent adds a rule nobody asked for, in `src/claim.js`:

```js
  if (history.some((e) => e.type === "ChoreClaimed" && e.by === cmd.by)) return { rejected: "One chore at a time" };
```

And, being tidy, a test for it:

```js
  scenario("One chore at a time")
    .given(dishes, { type: "ChoreClaimed", choreId: "c-2", by: "Nova" })
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore)
    .thenNothing("One chore at a time");
```

All tests are green. The plan check isn't:

```
3 scenarios in the plan, 3 with a test, 0 without.

Tests that are not in the plan (1)
  Chores › One chore at a time

Code no planned scenario reaches:

Refusals (1)
  ✖ src/claim.js:5  return { rejected: "One chore at a time" };

Other branches (1)
  src/claim.js:5  && e.by === cmd.by
✖ gwt-beyond: --fail-on refusals: 1 refusal no planned scenario reaches
```

An agent can't approve its own decision by writing a test, because the test isn't in the plan.

## In your own app

**1. Keep the plan in the repo.** In [Event Book](https://eventbook.itsybit.se): ☰ → Export… → JSON,
saved as `docs/plan.json`. A change to the plan is then a change people can see and review. Export it
again when the plan changes.

**2. Run both checks on every push.** For GitHub Actions:

```yaml
name: Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - run: npm ci
      - run: npm test
      - run: npm run test:plan
```

Don't pipe the plan check into another command (`| tee log.txt`): many shells then report the other
command's result, and the build never stops.

**3. Tell your agent what a red plan check means.** In `CLAUDE.md` or `AGENTS.md`:

```
Before you say you're done, run the tests and the plan check:
  npm run test:plan
If it lists code the plan doesn't ask for, you decided something yourself. Take it out, or stop
and ask me. Never edit docs/plan.json, and never remove --fail-on.
```

The agent could still edit the plan. Look for `docs/plan.json` in the changes you review, or make it
need your approval with a `CODEOWNERS` file and a branch rule.

## When it's red

Each line is a question for whoever owns the plan:

- **Yes, we want that rule.** Add the scenario to the plan, export it again, and write its test.
- **No.** Take the code out.
- **We hadn't thought of it.** That's the useful one: decide, then do one of the above.

## An app that already exists

It will probably list things on the first day, so don't block straight away:

1. Run it without `--fail-on` and read the list.
2. Settle the refusals. They are usually few, and they are what people notice.
3. Turn on `--fail-on refusals`.
4. `--fail-on all` also stops on other branches and on slices with no planned scenario. It suits a
   small app, or one built from its plan from the start.

A plan for one new feature only knows that feature. Checked against a whole app, every older slice is
listed as "the whole slice", with its refusals, and `--fail-on refusals` stops on them. Give it the
plans of the other features too (`--plan` once for each file), or leave `--fail-on` out.

## What it doesn't tell you

A green plan check means no extra code was found in the slices. It doesn't mean the code is right:
a wrong rule that runs, or a rule that is missing, isn't listed. [What it can't see](../../README.md#what-it-cant-see) has examples.
