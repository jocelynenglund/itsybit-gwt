import { chapter, scenario } from "itsybit-gwt";
import { claimChore } from "../src/claim.js";

const dishes = { type: "ChoreCreated", choreId: "c-1", name: "Dishes" };

chapter("Chores", () => {
  scenario("Anybody can take a free chore")
    .given(dishes)
    .when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore)
    .then({ type: "ChoreClaimed", choreId: "c-1", by: "Nova" });

  scenario("A chore that isn't there can't be taken")
    .given()
    .when("Claim Chore", { choreId: "c-9", by: "Nova" }, claimChore)
    .thenNothing("No such chore");

  scenario("A taken chore stays taken")
    .given(dishes, { type: "ChoreClaimed", choreId: "c-1", by: "Nova" })
    .when("Claim Chore", { choreId: "c-1", by: "Nils" }, claimChore)
    .thenNothing("Someone else has taken that one");
});
