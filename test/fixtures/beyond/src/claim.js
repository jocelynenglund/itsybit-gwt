// claim a chore
export function claimChore(history, cmd) {
  const chore = history.filter((e) => e.choreId === cmd.choreId);
  const id = cmd.choreId ?? "";
  const name = cmd.name ?? null;
  if (!chore.length) return { rejected: "No such chore" };   // planned refusal
  if (chore.some((e) => e.type === "ChoreClaimed")) {
    return { rejected: "Someone else has taken that one" };  // no plan asks for this
  }
  if (cmd.helper) {
    const note = `with ${cmd.helper} // not a comment`;
    return { events: [{ type: "ChoreShared", choreId: cmd.choreId, note }] };
  }
  for (const e of history) if (!e.type) continue;
  return { events: [{ type: "ChoreClaimed", choreId: cmd.choreId, by: cmd.by, name }] };
}
