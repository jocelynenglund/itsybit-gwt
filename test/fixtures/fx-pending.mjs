import { createRequire } from "node:module";
import { chapter, scenario, ANY, exact } from "../../gwt.mjs";
import { releaseChore, choreReport } from "./stubs.mjs";
const { claimChore } = createRequire(import.meta.url)("./chores.cjs");

const TODAY = "2026-10-24";
const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

// Pending comes from the stub: releaseChore / choreReport throw NotBuiltYet.
chapter("Pending", () => {
  scenario("Events from a stub")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1", by: "Nova" }, releaseChore)
    .then(["ChoreReleased", { choreId: "c-1", by: ANY, on: (v) => typeof v === "string" }]);

  scenario("A refusal from a stub")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1", by: "Nils" }, releaseChore)
    .thenNothing("Not yours to release");

  scenario("Nothing from a stub")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1", by: "Nils" }, releaseChore)
    .thenNothing();

  scenario("A view from a stub")
    .given(dishes)
    .thenView("Chore Report", choreReport, { total: ANY, chores: exact([{ choreId: "c-1" }]) });

  scenario("A real slice that passes")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)
    .then(["ChoreClaimed", { choreId: "c-1", by: "Nova" }]);
});
