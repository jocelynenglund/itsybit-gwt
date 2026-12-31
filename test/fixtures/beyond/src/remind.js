export function remind(history) {
  return history.length ? [{ type: "ReminderSent" }] : [];
}
