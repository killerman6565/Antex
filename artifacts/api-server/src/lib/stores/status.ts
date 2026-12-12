export function statusOf(remain: number, len: number): "ok" | "low" | "depleted" {
  if (remain <= 0) return "depleted";
  if (len > 0 && remain / len < 0.2) return "low";
  return "ok";
}
