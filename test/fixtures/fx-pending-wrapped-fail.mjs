import { chapter, scenario } from "../../gwt.mjs";
import { aggregateMixed, aggregateOther } from "./stubs.mjs";

const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];

// Wrapped with a different inner, or mixed: ordinary failures.
chapter("Wrapped failures", () => {
  scenario("A mixed AggregateError")
    .given(dishes).when("Release Chore", { choreId: "c-1" }, aggregateMixed).then(["ChoreReleased", {}]);
  scenario("An AggregateError of something else")
    .given(dishes).when("Release Chore", { choreId: "c-1" }, aggregateOther).then(["ChoreReleased", {}]);
});
