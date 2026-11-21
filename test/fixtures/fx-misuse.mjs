import { createRequire } from "node:module";
import { chapter, scenario } from "../../gwt.mjs";
import { releaseChore } from "./stubs.mjs";
const { choreBoard, claimChore } = createRequire(import.meta.url)("./chores.cjs");

// Harness misuse is an ordinary failure, stub or not: this file must fail.
chapter("Misuse", () => {
  scenario("then with no events").when("Release Chore", { choreId: "c-1", by: "Nova" }, releaseChore).then();
});
chapter("Misuse 2", () => {
  scenario("view after a when").when("Claim Chore", { choreId: "c-1", by: "Nova" }, claimChore)
    .thenView("Chore Board", choreBoard, {});
});
chapter("Misuse 3", () => {
  scenario("then with no when").then(["ChoreClaimed", {}]);
});
