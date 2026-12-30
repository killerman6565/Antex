import { useEffect, useState } from "react";
import { Btn, Notice, Table, inputCls, useLoad } from "@/components/erp";
import { axApi, send } from "../shared";
import { WORDS, type Words } from "@/lib/words";

// What Antex calls things. A word changed here shows on menus, headings, buttons, the English tablet and print headings.
export default function WordsTab() {
  const { data, err, reload } = useLoad<{ words?: Words }>(() => axApi("/settings"), []);
  const [v, setV] = useState<Words>({}); const [msg, setMsg] = useState(""); const [ok, setOk] = useState("");
  useEffect(() => { if (data) setV(data.words || {}); }, [data]);
  const set = (key: string, i: number, to: string) => setV((x) => { const forms = [...(x[key] || [])]; while (forms.length <= i) forms.push(""); forms[i] = to; return { ...x, [key]: forms }; });
  const save = async () => {
    setMsg(""); setOk("");
    try { await axApi("/settings/words", send("PUT", { value: v })); setOk("Saved."); reload(); window.dispatchEvent(new Event("ax-words")); } catch (e: any) { setMsg(e.message || "Could not save"); }
  };
  return (
    <div>
      <p className="mb-3 max-w-2xl text-sm text-gray-600">Type your own word next to ours; leave it empty to keep ours. The tablet in Afrikaans, isiZulu and Sesotho keeps its own translation, which a first-language reader should check.</p>
      <Notice>{err || msg}</Notice>
      {ok ? <p className="mb-3 text-sm font-semibold text-green-800" role="status">{ok}</p> : null}
      <Table head={["What it means", "One", "Many", "Done to it"]} empty="">
        {WORDS.map((w) => (
          <tr key={w.key} className="border-t border-gray-100">
            <td className="p-2"><div className="font-medium">{w.forms[0]}</div><div className="text-xs text-gray-500">{w.what}</div></td>
            {[0, 1, 2].map((i) => <td key={i} className="p-2">{w.forms[i] ? <input aria-label={"Your word for " + w.forms[i]} className={inputCls} maxLength={40} placeholder={w.forms[i]} value={v[w.key]?.[i] || ""} onChange={(e) => set(w.key, i, e.target.value)} /> : null}</td>)}
          </tr>
        ))}
      </Table>
      <Btn type="button" className="mt-3 min-h-[44px]" onClick={save}>Save the words</Btn>
    </div>
  );
}
