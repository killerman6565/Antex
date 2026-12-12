// The model behind the assistant. Real: Replit's own AI service (see below); the key is set for the app by Replit and is never stored in the database or sent to the browser.
// Mock: set ASSISTANT_MOCK=1 and a small scripted model answers from the tools, so the whole chain (consent, cap, tools, cost record, screen) can be tested without a key or any cost.
export type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: any } | { type: "tool_result"; tool_use_id: string; content: string };
export type Msg = { role: "user" | "assistant"; content: string | Block[] };
export type Reply = { content: Block[]; stop_reason: string; usage: { input_tokens: number; output_tokens: number } };

export const mockOn = () => process.env.ASSISTANT_MOCK === "1";
// The model is reached through Replit's own AI service (Replit AI Integrations), which Replit bills to the app's credits: it sets AI_INTEGRATIONS_OPENAI_BASE_URL and AI_INTEGRATIONS_OPENAI_API_KEY for the app, so there is no key to copy or keep.
// Any other service that speaks the same OpenAI-style chat format can be used instead by setting ASSISTANT_BASE_URL and ASSISTANT_API_KEY.
const base = () => String(process.env.ASSISTANT_BASE_URL || process.env.AI_INTEGRATIONS_OPENAI_BASE_URL || "").replace(/\/$/, "");
const key = () => String(process.env.ASSISTANT_API_KEY || process.env.AI_INTEGRATIONS_OPENAI_API_KEY || "");
export const keyOn = () => !!base() && key().length > 3;

// The rest of the assistant works with block-shaped messages (text, tool use, tool result); this turns them into the chat format Replit's service takes and back.
function toChat(system: string, messages: Msg[]): any[] {
  const out: any[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (typeof m.content === "string") { out.push({ role: m.role, content: m.content }); continue; }
    if (m.role === "assistant") {
      const calls = m.content.filter((b) => b.type === "tool_use") as any[]; const txt = m.content.filter((b) => b.type === "text").map((b: any) => b.text).join("\n");
      out.push({ role: "assistant", content: txt || null, tool_calls: calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input || {}) } })) });
    } else for (const b of m.content as any[]) if (b.type === "tool_result") out.push({ role: "tool", tool_call_id: b.tool_use_id, content: b.content });
  }
  return out;
}

export async function callModel(o: { model: string; system: string; tools: any[]; messages: Msg[]; maxTokens: number }): Promise<Reply> {
  if (mockOn()) return mock(o.messages);
  const r = await fetch(base() + "/chat/completions", {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + key() },
    body: JSON.stringify({ model: o.model, max_completion_tokens: o.maxTokens, messages: toChat(o.system, o.messages), tools: o.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) }), signal: AbortSignal.timeout(90_000),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    const why = String((j && j.error && (j.error.message || j.error)) || "").slice(0, 200);
    throw Object.assign(new Error(r.status === 401 || r.status === 403 ? "Replit's AI service did not accept this app's key. Check that AI Integrations is switched on for the app." : r.status === 429 ? "Replit's AI service is busy or the app is out of AI credits. Try again shortly." : r.status === 404 || /model/i.test(why) ? "Replit's AI service does not offer the model '" + o.model + "'. Change the model in Settings, Business rules, AI assistant." : "Replit's AI service could not answer (" + r.status + ")."), { status: 502, detail: why });
  }
  const ch = j.choices && j.choices[0]; const msg = (ch && ch.message) || {}; const content: Block[] = [];
  if (msg.content) content.push({ type: "text", text: String(msg.content) });
  for (const c of msg.tool_calls || []) { let input: any = {}; try { input = JSON.parse(c.function.arguments || "{}"); } catch { /* the model sent something unreadable: run the tool with no input */ } content.push({ type: "tool_use", id: c.id, name: c.function.name, input }); }
  return { content, stop_reason: (msg.tool_calls || []).length ? "tool_use" : "end_turn", usage: { input_tokens: Number(j.usage && j.usage.prompt_tokens) || 0, output_tokens: Number(j.usage && j.usage.completion_tokens) || 0 } };
}

// A scripted stand-in: picks a tool from the words in the question, then writes a short answer from what the tool returned.
function mock(messages: Msg[]): Reply {
  const last = messages[messages.length - 1];
  const usage = { input_tokens: 900, output_tokens: 150 };
  if (last.role === "user" && typeof last.content === "string") {
    const q = last.content.toLowerCase();
    const tool = /customer|top|biggest/.test(q) ? "top_customers" : /cash|paid|debtor|owe/.test(q) ? "cash_position" : /where|stuck|stage|chain|waiting/.test(q) ? "value_chain" : "attention_today";
    return { content: [{ type: "text", text: "Let me look." }, { type: "tool_use", id: "mock_" + tool, name: tool, input: {} }], stop_reason: "tool_use", usage };
  }
  const res = Array.isArray(last.content) ? (last.content.find((b: any) => b.type === "tool_result") as any) : null;
  let data: any = {}; try { data = JSON.parse(res ? res.content : "{}"); } catch { /* shortened */ }
  let text = "I could not find anything to report.";
  if (data.bySales) text = data.bySales.length ? "Your top customer over the last " + data.periodDays + " days is " + data.bySales[0].customer + ", with R" + Number(data.bySales[0].invoiced_zar).toLocaleString("en-ZA") + " invoiced." : "There are no invoices in that period.";
  else if (data.cashCycle) text = "The cash cycle for the latest month is " + (data.cashCycle[data.cashCycle.length - 1] || {}).cycleDays + " days. Receivables past due: R" + Number(data.receivablesPastDueZar || 0).toLocaleString("en-ZA") + " on " + data.invoicesPastDue + " invoices.";
  else if (data.stages) text = data.totals.jobs + " jobs are in the factory. " + data.totals.red + " have been in their stage longer than allowed. The busiest stage is " + data.stages.slice().sort((a: any, b: any) => b.jobs - a.jobs)[0].stage + ".";
  else if (data.areasNeedingAttention) text = (data.jobsPredictedLate ?? 0) + " jobs are predicted late and " + (data.jobsAtRisk ?? 0) + " are at risk. " + data.areasNeedingAttention.length + " areas are amber or red" + (data.areasNeedingAttention[0] ? ", starting with " + data.areasNeedingAttention[0].area + "." : ".");
  return { content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1400, output_tokens: 120 } };
}
