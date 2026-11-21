import { chapter, scenario } from "../../gwt.mjs";
import { duplicateInstallChore, aggregateStub } from "./stubs.mjs";

const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

// NotBuiltYet reached indirectly is still pending.
chapter("Wrapped", () => {
  scenario("An AggregateError of NotBuiltYet")
    .given(dishes).when("Release Chore", { choreId: "c-1" }, aggregateStub).then(["ChoreReleased", {}]);
  scenario("A NotBuiltYet from another install, matched by name")
    .given(dishes).when("Release Chore", { choreId: "c-1" }, duplicateInstallChore).then(["ChoreReleased", {}]);
});
