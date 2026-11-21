// A careless slice that pushes onto the history it was handed. The exported Given must still
// be what the spec said, not what the slice did to it.
import { chapter, scenario } from "../../gwt.mjs";

const sloppy = (history, input) => {
  history.push({ type: "Scribbled", by: input.by });
  return { events: [{ type: "Noted", by: input.by }] };
};

chapter("Mutation", () => {
  scenario("A slice that writes to its history doesn't change the exported Given")
    .given(["Started", { id: "s-1" }])
    .when("Note", { by: "Nova" }, sloppy)
    .then(["Noted", { by: "Nova" }]);
});
