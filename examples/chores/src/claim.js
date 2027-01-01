export function claimChore(history, cmd) {
  const mine = history.filter((e) => e.choreId === cmd.choreId);
  if (!mine.some((e) => e.type === "ChoreCreated")) return { rejected: "No such chore" };
  if (mine.some((e) => e.type === "ChoreClaimed")) return { rejected: "Someone else has taken that one" };
  return { events: [{ type: "ChoreClaimed", choreId: cmd.choreId, by: cmd.by }] };
}
