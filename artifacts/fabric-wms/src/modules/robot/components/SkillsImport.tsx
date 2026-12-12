import { useMemo, useState } from "react";
import { fetchRef, saveRef, saveSkills, type RefData, type RefOperation, type RefOperator } from "@/lib/ref";
import { guessMachineType, parseSkillsMatrix } from "../lib/skillsImport";
import { readXlsx } from "@/modules/om/lib/xlsxLite";

const red = "#006600";
const sel = "h-7 rounded border border-gray-300 bg-white px-1 text-xs";
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

// Admin tool on the Skills page. Paste the matrix copied from Excel; it adds the operators and operations that are
// missing, matches the rest by clock number or name (operators) and by name (operations), and writes the levels.
export function SkillsImport({ data, onDone, onError }: { data: RefData; onDone: (m: string) => void; onError: (m: string) => void }) {
  const [text, setText] = useState("");
  const [mtOver, setMtOver] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => (text.trim() ? parseSkillsMatrix(text) : null), [text]);
  const [fileMsg, setFileMsg] = useState("");

  // Reads an .xlsx file and puts the sheet that holds the matrix into the box as tab separated text, so it goes
  // through the same preview and import as a paste.
  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setFileMsg("");
    try {
      const sheets = await readXlsx(await file.arrayBuffer());
      const isHeader = (c: any) => /^\s*operator(\s+name)?\s*$/i.test(String(c ?? ""));
      const name = Object.keys(sheets).find((n) => sheets[n].some((r) => r && Array.from(r).some(isHeader)));
      if (!name) {
        setFileMsg("No sheet in this file has an OPERATOR NAME heading.");
        return;
      }
      const grid = sheets[name].map((r) => (r ? Array.from(r, (v) => (v === null || v === undefined ? "" : String(v))) : []));
      setText(grid.map((r) => r.join("\t")).join("\n"));
      setFileMsg("Read sheet \"" + name + "\" from " + file.name + ".");
    } catch (e: any) {
      setFileMsg("Could not read that file: " + e.message);
    }
  };
  const mtByName = (n: string) => (data.machineTypes.find((m) => key(m.name) === key(n)) || { id: "" }).id;

  const plan = useMemo(() => {
    if (!parsed || parsed.ops.length === 0 || parsed.operators.length === 0) return null;
    const opByName = new Map(data.operations.map((o) => [key(o.name), o] as [string, RefOperation]));
    const newOps = parsed.ops.filter((o) => !opByName.has(key(o.name)));
    const byNo = new Map(data.operators.filter((o) => o.employeeNo.trim()).map((o) => [o.employeeNo.trim(), o] as [string, RefOperator]));
    const byName = new Map(data.operators.map((o) => [key(o.name), o] as [string, RefOperator]));
    let newPeople = 0;
    parsed.operators.forEach((p) => {
      if (!((p.employeeNo && byNo.has(p.employeeNo)) || byName.has(key(p.name)))) newPeople++;
    });
    let cells = 0;
    parsed.operators.forEach((p) => p.levels.forEach((l) => l > 0 && cells++));
    return { newOps, newPeople, cells, opByName, byNo, byName };
  }, [parsed, data]);

  const mtFor = (o: { name: string; group: string }) => (o.name in mtOver ? mtOver[o.name] : mtByName(guessMachineType(o.name, o.group)));

  const apply = async () => {
    if (!parsed || !plan) return;
    if (!window.confirm("Import " + parsed.operators.length + " operators and " + parsed.ops.length + " operations? Skill levels for these operators and operations are replaced by the pasted grid, and a blank cell clears the level.")) return;
    setBusy(true);
    onError("");
    try {
      // Read again so the import builds on what is saved now, not on what this page loaded earlier.
      const cur = await fetchRef();
      const opsList: RefOperation[] = cur.operations.slice();
      const opIdByName = new Map(opsList.map((o) => [key(o.name), o.id] as [string, string]));
      const colIds: string[] = parsed.ops.map((o) => {
        let id = opIdByName.get(key(o.name));
        if (!id) {
          id = uid();
          opsList.push({ id, name: o.name, machineTypeId: mtFor(o), category: "" });
          opIdByName.set(key(o.name), id);
        }
        return id;
      });

      const people: RefOperator[] = cur.operators.slice();
      const byNo = new Map(people.filter((o) => o.employeeNo.trim()).map((o) => [o.employeeNo.trim(), o] as [string, RefOperator]));
      const byName = new Map(people.map((o) => [key(o.name), o] as [string, RefOperator]));
      const rowIds: string[] = parsed.operators.map((p) => {
        let hit = (p.employeeNo && byNo.get(p.employeeNo)) || byName.get(key(p.name));
        if (!hit) {
          hit = { id: uid(), name: p.name, employeeNo: p.employeeNo, homeLineId: "", active: true, startDate: "" };
          people.push(hit);
        } else if (!hit.employeeNo && p.employeeNo) {
          hit.employeeNo = p.employeeNo;
        }
        return hit.id;
      });

      const skills = { levels: { ...cur.skills.levels }, updated: { ...cur.skills.updated } };
      const stamp = new Date().toISOString();
      parsed.operators.forEach((p, ri) => {
        const row = { ...(skills.levels[rowIds[ri]] || {}) };
        p.levels.forEach((l, ci) => {
          if (l > 0) row[colIds[ci]] = l;
          else delete row[colIds[ci]];
        });
        skills.levels[rowIds[ri]] = row;
        skills.updated[rowIds[ri]] = stamp;
      });

      // Operations and operators first, so the levels never point at a person or operation that was not saved.
      await saveRef("operations", opsList);
      await saveRef("operators", people);
      await saveSkills(skills);
      onDone("Imported " + parsed.operators.length + " operators, " + parsed.ops.length + " operations and " + plan.cells + " skill levels.");
      setText("");
      setMtOver({});
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-3 rounded border border-gray-200 bg-white p-3 text-sm">
      <div className="mb-1 font-semibold">Import the skills matrix from Excel</div>
      <p className="mb-2 text-xs text-gray-600">
        In Excel, select the whole table (clock number, operator name, every operation column, and the group row above the headings if there is one), copy it, and paste it here. A percentage maps to a level:
        50% = 1 (learning), 75% = 2 (can do, below standard pace), 90% = 3 (competent). A blank cell means the operator cannot do the operation. Nobody is placed at level 4 automatically.
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-gray-600">
        <label className="cursor-pointer rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50">
          Upload Excel file (.xlsx)
          <input type="file" accept=".xlsx" className="hidden" onChange={(e) => { loadFile(e.target.files && e.target.files[0]); e.target.value = ""; }} data-testid="input-skills-file" />
        </label>
        <span>or paste the table below</span>
        {fileMsg && <span className="text-amber-800">{fileMsg}</span>}
      </div>
      <textarea className="h-32 w-full rounded border border-gray-300 p-2 font-mono text-xs" value={text} placeholder="Paste here" onChange={(e) => setText(e.target.value)} />
      {parsed && parsed.warnings.length > 0 && (
        <ul className="mt-2 list-disc rounded border border-amber-300 bg-amber-50 p-2 pl-6 text-xs text-amber-900">
          {parsed.warnings.slice(0, 8).map((w, i) => <li key={i}>{w}</li>)}
          {parsed.warnings.length > 8 && <li>and {parsed.warnings.length - 8} more</li>}
        </ul>
      )}
      {plan && parsed && (
        <div className="mt-2">
          <div className="mb-2 text-xs text-gray-700">
            {parsed.operators.length} operators ({plan.newPeople} new), {parsed.ops.length} operations ({plan.newOps.length} new), {plan.cells} skill levels set.
          </div>
          {plan.newOps.length > 0 && (
            <div className="mb-2 max-h-56 overflow-auto rounded border border-gray-200">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-gray-50"><tr><th className="px-2 py-1 text-left">New operation</th><th className="px-2 py-1 text-left">Group</th><th className="px-2 py-1 text-left">Machine type</th></tr></thead>
                <tbody>
                  {plan.newOps.map((o) => (
                    <tr key={o.name} className="border-t border-gray-100">
                      <td className="px-2 py-0.5">{o.name}</td>
                      <td className="px-2 py-0.5 text-gray-500">{o.group}</td>
                      <td className="px-2 py-0.5">
                        <select className={sel} value={mtFor(o)} onChange={(e) => setMtOver((p) => ({ ...p, [o.name]: e.target.value }))}>
                          <option value="">No machine type</option>
                          {data.machineTypes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button className="rounded px-4 py-1.5 text-sm text-white disabled:opacity-40" style={{ background: red }} disabled={busy} onClick={apply}>{busy ? "Importing..." : "Import"}</button>
        </div>
      )}
    </div>
  );
}
