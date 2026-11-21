// Every scenario here must fail: the harness test counts them.
import { createRequire } from "node:module";
import { chapter, scenario, exact } from "../../gwt.mjs";
const { claimChore, choreBoard } = createRequire(import.meta.url)("./chores.cjs");

const TODAY = "2026-10-24";
const dishes = ["ChoreCreated", { choreId: "c-1", name: "Dishes" }];
const claim = (by) => ["Claim Chore", { choreId: "c-1", by }, claimChore, TODAY];

chapter("Failing", () => {
  scenario("wrong field").given(dishes).when(...claim("Nova")).then(["ChoreClaimed", { by: "Nils" }]);
  scenario("wrong type").given(dishes).when(...claim("Nova")).then(["ChoreReleased", {}]);
  scenario("too many expected").given(dishes).when(...claim("Nova")).then(["ChoreClaimed", {}], ["ChoreClaimed", {}]);
  scenario("whole event has an extra field").given(dishes).when(...claim("Nova"))
    .then({ type: "ChoreClaimed", choreId: "c-1", by: "Nova" });
  scenario("expected events, got a refusal").when(...claim("Nova")).then(["ChoreClaimed", {}]);
  scenario("expected nothing, got events").given(dishes).when(...claim("Nova")).thenNothing();
  scenario("bare thenNothing over a refusal").when(...claim("Nova")).thenNothing();
  scenario("wrong refusal").when(...claim("Nova")).thenNothing("Nope");
  scenario("wrong refusal kind").when(...claim("Nova")).thenNothing("No such chore", "Conflict");
  scenario("refusal expected, accepted with no change")
    .given(dishes, ["ChoreClaimed", { choreId: "c-1", by: "Nova", on: TODAY }])
    .when(...claim("Nova")).thenNothing("No such chore");
  scenario("view mismatch").given(dishes).thenView("Chore Board", choreBoard, { chores: [{ takenBy: "Nova" }] });
  scenario("view list length").given(dishes).thenView("Chore Board", choreBoard, { chores: [] });
  scenario("exact view").given(dishes).thenView("Chore Board", choreBoard, exact({ chores: [{ choreId: "c-1" }] }));
  scenario("a decide that throws").when("Claim Chore", () => { throw new Error("boom"); }).thenNothing();
  scenario("then without a when").given(dishes).then(["ChoreClaimed", {}]);
});
