// A tiny plain-JS slice module, the way an app writes one: events are flat
// objects { type, ...fields }, and each command is a pure function of history.
function choreState(history, choreId) {
  let s = { name: null, by: null };
  for (const e of history) {
    if (e.choreId !== choreId) continue;
    if (e.type === "ChoreCreated") s = { ...s, name: e.name };
    if (e.type === "ChoreClaimed") s = { ...s, by: e.by };
  }
  return s;
}

function claimChore(history, cmd, today) {
  const chore = choreState(history, cmd.choreId);
  if (!chore.name) return { rejected: "No such chore", kind: "NotFound" };
  if (chore.by === cmd.by) return { events: [] };
  if (chore.by) return { rejected: "Someone else has taken that one", kind: "Conflict" };
  return { events: [{ type: "ChoreClaimed", choreId: cmd.choreId, by: cmd.by, on: today }] };
}

function choreBoard(history) {
  const rows = new Map();
  for (const e of history) {
    if (e.type === "ChoreCreated") rows.set(e.choreId, { choreId: e.choreId, name: e.name, takenBy: null });
    if (e.type === "ChoreClaimed" && rows.has(e.choreId)) rows.get(e.choreId).takenBy = e.by;
  }
  return { chores: [...rows.values()] };
}

module.exports = { claimChore, choreBoard };
