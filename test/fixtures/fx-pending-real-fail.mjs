import { createRequire } from "node:module";
import { chapter, scenario } from "../../gwt.mjs";
import { brokenChore, notImplementedChore } from "./stubs.mjs";
const { claimChore } = createRequire(import.meta.url)("./chores.cjs");

const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

// None of these is pending: a real slice with a wrong result, and slices that throw something
// other than NotBuiltYet. This file must fail all three.
chapter("Ordinary failures", () => {
  scenario("A real slice with a wrong result")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, "2026-10-24")
    .then(["ChoreClaimed", { by: "Nils" }]);

  scenario("A slice that throws another error")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1" }, brokenChore)
    .then(["ChoreReleased", {}]);

  scenario("A slice that throws a plain not-implemented error")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1" }, notImplementedChore)
    .then(["ChoreReleased", {}]);
});
