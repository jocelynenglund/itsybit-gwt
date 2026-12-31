import { chapter, scenario } from "../../../../gwt.mjs";
import { addChore } from "../src/add.js";

// two tests with one chapter and title: both run, and one of them fails
chapter("Chores", () => {
  scenario("It can be added").when("Add Chore", { name: "Dishes" }, addChore).then(["ChoreCreated", {}]);
  scenario("It can be added").when("Add Chore", {}, addChore).then(["ChoreCreated", {}]);
});
