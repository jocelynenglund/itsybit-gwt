export function addChore(history, cmd) {
  if (!cmd.name) return { rejected: "A chore needs a name" };
  return { events: [{ type: "ChoreCreated", name: cmd.name }] };
}

export function addPet(history, cmd) {
  if (!cmd.name) return { rejected: "A pet needs a name" };
  return { events: [{ type: "PetAdded", name: cmd.name }] };
}
