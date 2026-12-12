import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { api } from "../lib/api";
import { fmtR, type Proposal } from "../lib/calc";

export default function Proposals() {
  const [, navigate] = useLocation();
  const [rows, setRows] = useState<Proposal[] | null>(null);
  const [err, setErr] = useState("");

  const load = () => {
    api<Proposal[]>("/proposals")
      .then((r) => setRows(r))
      .catch((e) => setErr(e.message));
  };
  useEffect(load, []);

  const del = async (id: string) => {
    if (!window.confirm("Delete this proposal?")) return;
    try {
      await api("/proposals/" + id, { method: "DELETE" });
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div className="p-4 md:p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Costing proposals</h1>
        <button className="rounded px-3 py-1.5 text-sm text-white" style={{ background: "#006600" }} onClick={() => navigate("/new")}>
          New proposal
        </button>
      </div>
      {err && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{err}</div>}
      {rows === null && !err && <div className="text-sm text-gray-500">Loading</div>}
      {rows && rows.length === 0 && <div className="text-sm text-gray-500">No proposals yet.</div>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs  text-gray-500">
              <tr>
                <th className="p-2">Customer</th>
                <th className="p-2">Style</th>
                <th className="p-2 text-right">Units</th>
                <th className="p-2 text-right">Price per unit</th>
                <th className="p-2 text-right">Order value</th>
                <th className="p-2">Status</th>
                <th className="p-2">Order Management</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => navigate("/p/" + r.id)}>
                  <td className="p-2">{r.customer}</td>
                  <td className="p-2">{r.style}</td>
                  <td className="p-2 text-right">{r.units}</td>
                  <td className="p-2 text-right">{fmtR(r.finalCost || 0)}</td>
                  <td className="p-2 text-right">{fmtR(r.totalValue || 0)}</td>
                  <td className="p-2">{r.status}</td>
                  <td className="p-2">{r.pushedOrderId ? "Pushed" : ""}</td>
                  <td className="p-2 text-right">
                    <button
                      className="text-xs text-gray-500 hover:text-red-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        del(r.id);
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
