import { axApi, send } from "../shared";

type Sure = (o: { title: string; body: string; confirm: string; cancel: string }) => Promise<boolean>;

/** Issues yarn. A second dye lot on the same job is asked about first; null when the person says no. */
export async function issueYarn<T = any>(sure: Sure, body: Record<string, unknown>): Promise<T | null> {
  try { return await axApi<T>("/materials/issue", send("POST", body)); } catch (e: any) {
    if (!e.body?.needsConfirm) throw e;
    return (await sure({ title: "Two shades?", body: e.message, confirm: "Issue it anyway", cancel: "Stop" })) ? axApi<T>("/materials/issue", send("POST", { ...body, confirm: true })) : null;
  }
}
