export type SessionName = "Asia" | "London" | "New York" | "Off hours";

export function currentSessions(now = new Date()): SessionName[] {
  const hour = now.getUTCHours();
  const open: SessionName[] = [];
  if (hour >= 0 && hour < 9) open.push("Asia");
  if (hour >= 7 && hour < 16) open.push("London");
  if (hour >= 12 && hour < 21) open.push("New York");
  return open.length ? open : ["Off hours"];
}

export function sessionLabel(now = new Date()): string {
  return currentSessions(now).join(" + ");
}
