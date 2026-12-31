import { test } from "node:test";
import { chapter, scenario } from "../../../../gwt.mjs";
import { claimChore } from "../src/claim.js";
import { addChore } from "../src/add.js";
import { choreBoard } from "../src/board.js";
import { releaseChore } from "../src/release.js";

const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

// not a scenario: must not run, or it would count as reaching the helper branch
test("plain test of the app", () => { claimChore([{ type: "ChoreCreated", choreId: "c-1" }], { choreId: "c-1", helper: "Bo" }); });

chapter("Chores", () => {
  scenario("It can be added")
    .when("Add Chore", { name: "Dishes" }, addChore)
    .then(["ChoreCreated", { name: "Dishes" }]);

  scenario("A chore that isn't there can't be claimed")
    .when("Claim Chore", { choreId: "c-9" }, claimChore)
    .thenNothing("No such chore");

  scenario("Anybody can claim a free chore")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore)
    .then(["ChoreClaimed", { by: "Nova" }]);

  // the app's own cover of the second refusal; the plan can leave it out
  scenario("A taken chore stays taken")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova" }])
    .when("Claim Chore", { choreId: "c-1", by: "Nils" }, claimChore)
    .thenNothing("Someone else has taken that one");

  scenario("The board lists chores")
    .given(dishes)
    .thenView("Chore Board", choreBoard, { chores: ["Dishes"] });

  scenario("A claimed chore can be released")
    .given(dishes)
    .when("Release Chore", { choreId: "c-1" }, releaseChore)
    .then(["ChoreReleased", {}]);
});
