export const choreBoard = (history) => ({
  chores: history.filter((e) => e.type === "ChoreCreated").map((e) => e.name),
});
