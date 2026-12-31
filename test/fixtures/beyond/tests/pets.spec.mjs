import { chapter, scenario } from "../../../../gwt.mjs";
import { addPet } from "../src/add.js";
import { remind } from "../src/remind.js";

chapter("Pets", () => {
  scenario("It can be added")
    .when("Add Pet", { name: "Rex" }, addPet)
    .then(["PetAdded", { name: "Rex" }]);
});

chapter("Reminders", () => {
  scenario("A reminder goes out")
    .given(["ChoreCreated", { name: "Dishes" }])
    .when("Remind", remind)
    .then(["ReminderSent", {}]);
});
