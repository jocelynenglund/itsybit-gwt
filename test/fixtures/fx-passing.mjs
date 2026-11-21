import { createRequire } from "node:module";
import { chapter, scenario, ANY } from "../../gwt.mjs";
const { claimChore, choreBoard } = createRequire(import.meta.url)("./chores.cjs");

const TODAY = "2026-10-24";
const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

chapter("Chores", () => {
  scenario("Anybody can take a free chore")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)
    .then(["ChoreClaimed", { choreId: "c-1", by: "Nova", on: ANY }]);

  scenario("A taken chore can't be taken by anybody else")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }])
    .when("Claim Chore", { choreId: "c-1", by: "Nils" }, claimChore, TODAY)
    .thenNothing("Someone else has taken that one", "Conflict");

  scenario("Taking your own chore again records nothing")
    .given([dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }]])
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)
    .thenNothing();

  scenario("A whole event matches whole")
    .given({ type: "ChoreCreated", choreId: "c-1", name: "Dishes" })
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore, TODAY)
    .then({ type: "ChoreClaimed", choreId: "c-1", by: "Nova", on: (v) => v.startsWith("2026-") });

  scenario("A helper arrow hides the slice")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, (h, cmd) => claimChore(h, cmd, TODAY))
    .then(["ChoreClaimed", {}]);

  scenario("An explicit slice wins")
    .given(dishes)
    .slice(claimChore)
    .when("Claim Chore", (h) => claimChore(h, { choreId: "c-1", by: "Nova" }, TODAY))
    .then(["ChoreClaimed", { by: "Nova" }]);
});

chapter("Board", () => {
  scenario("The board shows who has taken a chore")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }])
    .thenView("Chore Board", choreBoard, { chores: [{ takenBy: "Nova" }] });
});
