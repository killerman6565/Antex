import { BrandLogo } from "@/components/brand-logo";
import { calc, fmtDate, fmtR, type CostSettings, type Proposal } from "../lib/calc";

const css = [
  "@media screen { #cost-print { display: none; } }",
  "@media print { body * { visibility: hidden; } #cost-print, #cost-print * { visibility: visible; } #cost-print { position: absolute; left: 0; top: 0; width: 100%; padding: 28px; color: #111; font-family: sans-serif; } }",
].join(" ");

export function ProposalPrint(props: { p: Proposal; s: CostSettings }) {
  const { p, s } = props;
  const c = calc(p, s);
  const today = new Date();
  const until = new Date(today.getTime() + (parseInt(p.validityDays, 10) || 30) * 86400000);
  const lines: [string, number][] = [
    ["Fabric", c.fabric],
    ["Trims and labels", c.trims],
    ["Outwork", c.outwork],
    ["Packaging", c.packaging],
    ["Pattern and markers", c.pattern],
    ["CMT (sewing)", c.cmt],
    ["Transport", c.transport],
    ["Reject allowance", c.reject],
    ["Margin", c.markup],
    ["Merchandiser and finance", c.merch + c.finance],
  ];
  const photos = p.photos || [];
  const cover = photos.find((x) => x.cover) || photos[0];
  const others = photos.filter((x) => x !== cover);
  const cell = { padding: "4px 0", borderBottom: "1px solid #ddd" } as const;
  return (
    <div id="cost-print">
      <style>{css}</style>
      <div style={{ borderBottom: "3px solid #006600", paddingBottom: 8, marginBottom: 16, display: "flex", alignItems: "center", gap: 16 }}>
        <BrandLogo className="h-16 w-auto" />
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: "#006600" }}>Demo Clothing Co</div>
          <div style={{ fontSize: 14 }}>Costing proposal</div>
        </div>
        {cover && (
          <div style={{ textAlign: "center" }}>
            <img src={"/api/storage" + cover.objectPath} alt={cover.caption || "Cover photo"} style={{ maxHeight: 190, maxWidth: 280, objectFit: "contain", display: "block" }} />
            {cover.caption && <div style={{ fontSize: 10, color: "#555", marginTop: 2 }}>{cover.caption}</div>}
          </div>
        )}
      </div>
      {others.length > 0 && (
        <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
          {others.map((ph) => (
            <div key={ph.objectPath} style={{ width: 120, textAlign: "center" }}>
              <img src={"/api/storage" + ph.objectPath} alt={ph.caption || "Photo"} style={{ height: 80, width: 120, objectFit: "cover", display: "block" }} />
              {ph.caption && <div style={{ fontSize: 9, color: "#555", marginTop: 2 }}>{ph.caption}</div>}
            </div>
          ))}
        </div>
      )}
      <table style={{ width: "100%", fontSize: 13, marginBottom: 16 }}>
        <tbody>
          <tr><td style={cell}>Customer</td><td style={cell}>{p.customer}</td><td style={cell}>Date</td><td style={cell}>{fmtDate(today)}</td></tr>
          <tr><td style={cell}>Style</td><td style={cell}>{p.style}</td><td style={cell}>Valid until</td><td style={cell}>{fmtDate(until)}</td></tr>
          <tr><td style={cell}>Garment</td><td style={cell}>{p.garmentType}</td><td style={cell}>Payment terms</td><td style={cell}>{p.paymentTerms}</td></tr>
          <tr><td style={cell}>Colours</td><td style={cell}>{p.colour}</td><td style={cell}>Size range</td><td style={cell}>{p.sizeRange}</td></tr>
          <tr><td style={cell}>Quantity</td><td style={cell}>{c.units} units</td><td style={cell}>Delivery</td><td style={cell}>{p.dueDate ? fmtDate(new Date(p.dueDate + "T00:00:00")) : ""}</td></tr>
        </tbody>
      </table>
      <div style={{ fontSize: 16, marginBottom: 4 }}>Price per unit: <b>{fmtR(c.finalCost)}</b></div>
      <div style={{ fontSize: 16, marginBottom: 16 }}>Order value: <b>{fmtR(c.orderValue)}</b></div>
      {p.showInternal && (
        <table style={{ width: "100%", fontSize: 12, marginBottom: 16 }}>
          <tbody>
            {lines.filter((l) => l[1] > 0).map((l) => (
              <tr key={l[0]}><td style={cell}>{l[0]}</td><td style={{ ...cell, textAlign: "right" }}>{fmtR(l[1])}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {p.notes && <div style={{ fontSize: 12, marginBottom: 12 }}>{p.notes}</div>}
      <div style={{ fontSize: 11, color: "#555" }}>{s.terms}</div>
    </div>
  );
}
