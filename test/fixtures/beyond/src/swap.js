// A slice no scenario names at all: no test file loads it.
// reject("not this one: it's a comment")
export function swap(history, cmd) {
  if (cmd.from === cmd.to) return { rejected: "You can't swap with yourself" };
  const open = history.filter((e) => e.type === "ChoreClaimed");
  if (!open.length) {
    return { rejected: "Nothing to swap" };
  }
  return { events: [{ type: "ChoresSwapped", data: cmd }] };
}
