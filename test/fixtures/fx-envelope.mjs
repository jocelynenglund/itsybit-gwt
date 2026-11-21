import { chapter, scenario, configure } from "../../gwt.mjs";

configure({ shape: "envelope" });

// History arrives as { type, data } envelopes, events go out the same way.
function rename(history, cmd) {
  const known = history.some((e) => e.type === "ListCreated" && e.data.listId === cmd.listId);
  if (!known) return { rejected: "No such list" };
  return { events: [{ type: "ListRenamed", data: { listId: cmd.listId, name: cmd.name } }] };
}

chapter("Lists", () => {
  scenario("Renaming a list")
    .given(["ListCreated", { listId: "l-1", name: "Groceries" }])
    .slice(rename)   // written in the spec itself, so it has to be named
    .when("Rename List", { listId: "l-1", name: "Shopping" }, rename)
    .then(["ListRenamed", { listId: "l-1", name: "Shopping" }]);
});
