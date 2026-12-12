import { useState, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ClipboardCheck, TrendingDown, ShieldCheck, Package2, AlertTriangle, Download, FileText, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { ClaimDialog, ClaimsTile } from "@/components/claim-dialog";

interface QcBreakdown {
  label: string;
  passes: number;
  total: number;
}

interface SupplierScore {
  supplier: string;
  deliveries: number;
  totalRolls: number;
  discRolls: number;
  deliveryAccuracy: number | null;
  qcBreakdown: QcBreakdown[];
  qcPassTotal: number;
  qcCheckTotal: number;
  qcScore: number | null;
  shadingIssueMetres: number;
  fabricFlawMetres: number;
  remnantMetres: number;
  totalQualityMetres: number;
  totalMetresSupplied: number;
  qualityHealth: number | null;
  healthScore: number | null;
}

interface ScorecardResponse {
  suppliers: SupplierScore[];
  availableMonths: string[];
}

function fetchScorecard(month: string): Promise<ScorecardResponse> {
  const params = month && month !== "ALL" ? `?month=${encodeURIComponent(month)}` : "";
  return fetch(`/api/supplier-scorecard${params}`).then((r) => r.json());
}

function healthLabel(score: number | null): { label: string; color: string; badge: string } {
  if (score === null) return { label: "No Data", color: "text-muted-foreground", badge: "bg-muted text-muted-foreground" };
  if (score >= 90) return { label: "Excellent", color: "text-green-600", badge: "bg-green-100 text-green-800 border-green-200" };
  if (score >= 75) return { label: "Good", color: "text-blue-600", badge: "bg-blue-100 text-blue-800 border-blue-200" };
  if (score >= 60) return { label: "Acceptable", color: "text-amber-600", badge: "bg-amber-100 text-amber-800 border-amber-200" };
  return { label: "Needs Review", color: "text-red-600", badge: "bg-red-100 text-red-800 border-red-200" };
}

function scoreColor(score: number | null) {
  if (score === null) return "text-muted-foreground";
  if (score >= 85) return "text-green-600 font-semibold";
  if (score >= 70) return "text-amber-600 font-semibold";
  return "text-red-600 font-semibold";
}

function ScoreBar({ value, size = "md" }: { value: number | null; size?: "sm" | "md" }) {
  const pct = Math.min(100, Math.max(0, value ?? 0));
  const color =
    pct >= 85 ? "bg-green-500" : pct >= 70 ? "bg-amber-500" : "bg-red-500";
  return (
    <div className={`w-full rounded-full bg-muted ${size === "sm" ? "h-1.5" : "h-2"}`}>
      <div
        className={`${color} rounded-full h-full`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function MetricTile({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="rounded-lg bg-muted/40 p-3 text-center">
      <p className={`text-xl font-semibold leading-none ${color || "text-foreground"}`}>{value}</p>
      <p className="text-[11px] text-muted-foreground mt-1">{label}</p>
      {sub && <p className="text-[11px] text-muted-foreground/70 mt-0.5">{sub}</p>}
    </div>
  );
}

function SupplierCard({ s, onClaim }: { s: SupplierScore; onClaim: (s: SupplierScore) => void }) {
  const health = healthLabel(s.healthScore);
  const qualityPct =
    s.totalMetresSupplied > 0
      ? ((s.totalQualityMetres / s.totalMetresSupplied) * 100).toFixed(1)
      : null;

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Package2 className="h-5 w-5 text-muted-foreground shrink-0" />
            <CardTitle className="text-base leading-tight truncate">{s.supplier}</CardTitle>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {s.healthScore !== null && (
              <span className={`text-lg font-semibold ${health.color}`}>
                {s.healthScore}%
              </span>
            )}
            <Badge variant="outline" className={`text-[11px] px-2 ${health.badge}`}>
              {health.label}
            </Badge>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {s.deliveries} {s.deliveries === 1 ? "delivery" : "deliveries"} &middot; {s.totalRolls} rolls &middot; {s.totalMetresSupplied}m supplied
        </p>
      </CardHeader>

      <CardContent className="flex-1 space-y-5 pt-0">
        {/* Delivery Accuracy */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-sm font-medium flex items-center gap-1.5">
              <TrendingDown className="h-3.5 w-3.5 text-muted-foreground" />
              Delivery Accuracy
            </span>
            <span className={`text-sm ${scoreColor(s.deliveryAccuracy)}`}>
              {s.deliveryAccuracy !== null ? `${s.deliveryAccuracy}%` : "—"}
            </span>
          </div>
          <ScoreBar value={s.deliveryAccuracy} />
          <p className="text-[11px] text-muted-foreground mt-1">
            {s.discRolls === 0
              ? "All rolls on-spec"
              : `${s.discRolls} roll${s.discRolls !== 1 ? "s" : ""} had metre discrepancies`}
          </p>
        </div>

        {/* QC Inspection */}
        {s.qcCheckTotal > 0 && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground" />
                QC Inspection
              </span>
              <span className={`text-sm ${scoreColor(s.qcScore)}`}>
                {s.qcScore !== null ? `${s.qcScore}%` : "—"}
              </span>
            </div>
            <div className="space-y-1.5">
              {s.qcBreakdown
                .filter((d) => d.total > 0)
                .map((dim) => {
                  const pct = dim.total > 0 ? (dim.passes / dim.total) * 100 : 0;
                  return (
                    <div key={dim.label} className="flex items-center gap-2 text-[11px]">
                      <span className="w-28 text-muted-foreground shrink-0">{dim.label}</span>
                      <ScoreBar value={pct} size="sm" />
                      <span className={`w-12 text-right shrink-0 ${pct >= 85 ? "text-green-600" : pct >= 70 ? "text-amber-600" : "text-red-600"}`}>
                        {dim.passes}/{dim.total}
                      </span>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Quality Write-offs */}
        <div>
          <p className="text-sm font-medium flex items-center gap-1.5 mb-2">
            <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground" />
            Quality Write-offs
          </p>
          <div className="grid grid-cols-3 gap-2">
            <MetricTile
              label="Shading"
              value={`${s.shadingIssueMetres}m`}
              color={s.shadingIssueMetres > 0 ? "text-amber-700" : "text-muted-foreground"}
            />
            <MetricTile
              label="Fabric Flaw"
              value={`${s.fabricFlawMetres}m`}
              color={s.fabricFlawMetres > 0 ? "text-red-700" : "text-muted-foreground"}
            />
            <MetricTile
              label="Remnant"
              value={`${s.remnantMetres}m`}
              color={s.remnantMetres > 0 ? "text-slate-700" : "text-muted-foreground"}
            />
          </div>
          {qualityPct !== null && s.totalQualityMetres > 0 && (
            <p className="text-[11px] text-muted-foreground text-center mt-2">
              {s.totalQualityMetres}m written off out of {s.totalMetresSupplied}m supplied ({qualityPct}%)
            </p>
          )}
          {s.totalQualityMetres === 0 && (
            <p className="text-[11px] text-green-600 text-center mt-2">No quality write-offs</p>
          )}
        </div>
      </CardContent>
      <div className="px-6 pb-4">
        <Button size="sm" variant="outline" className="w-full" onClick={() => onClaim(s)}><Mail className="h-3.5 w-3.5 mr-1" /> Send claim or report</Button>
      </div>
    </Card>
  );
}

// ─── PDF PRINT LAYOUT ───────────────────────────────────────────────────────

function scoreBarPrint(value: number | null, width = 120): string {
  const pct = Math.min(100, Math.max(0, value ?? 0));
  const color = pct >= 85 ? "#16a34a" : pct >= 70 ? "#d97706" : "#dc2626";
  const filled = Math.round((pct / 100) * width);
  return `<div style="display:inline-block;width:${width}px;height:8px;background:#e5e7eb;border-radius:4px;vertical-align:middle;"><div style="width:${filled}px;height:8px;background:${color};border-radius:4px;"></div></div>`;
}

function healthLabelPrint(score: number | null) {
  if (score === null) return { label: "No Data", bg: "#f3f4f6", color: "#6b7280", border: "#d1d5db" };
  if (score >= 90) return { label: "Excellent", bg: "#dcfce7", color: "#166534", border: "#bbf7d0" };
  if (score >= 75) return { label: "Good", bg: "#dbeafe", color: "#1e40af", border: "#bfdbfe" };
  if (score >= 60) return { label: "Acceptable", bg: "#fef3c7", color: "#92400e", border: "#fde68a" };
  return { label: "Needs Review", bg: "#fee2e2", color: "#991b1b", border: "#fecaca" };
}

function generateScorecardPDF(suppliers: SupplierScore[], filterMonth: string) {
  const reportDate = format(new Date(), "dd MMM yyyy");
  const periodLabel = filterMonth === "ALL" ? "All Time" : filterMonth;

  const supplierBlocks = suppliers.map((s) => {
    const health = healthLabelPrint(s.healthScore);
    const qualityPct = s.totalMetresSupplied > 0
      ? ((s.totalQualityMetres / s.totalMetresSupplied) * 100).toFixed(1)
      : null;

    const qcRows = s.qcBreakdown.filter(d => d.total > 0).map(dim => {
      const pct = dim.total > 0 ? Math.round((dim.passes / dim.total) * 100) : 0;
      const col = pct >= 85 ? "#16a34a" : pct >= 70 ? "#d97706" : "#dc2626";
      return `
        <tr>
          <td style="padding:4px 8px;font-size:11px;color:#6b7280;">${dim.label}</td>
          <td style="padding:4px 8px;">${scoreBarPrint(pct, 100)}</td>
          <td style="padding:4px 8px;font-size:11px;font-weight:600;color:${col};text-align:right;">${pct}%</td>
          <td style="padding:4px 8px;font-size:11px;color:#6b7280;text-align:right;">${dim.passes}/${dim.total}</td>
        </tr>`;
    }).join("");

    const daColor = s.deliveryAccuracy === null ? "#6b7280" : s.deliveryAccuracy >= 85 ? "#16a34a" : s.deliveryAccuracy >= 70 ? "#d97706" : "#dc2626";
    const qcColor = s.qcScore === null ? "#6b7280" : s.qcScore >= 85 ? "#16a34a" : s.qcScore >= 70 ? "#d97706" : "#dc2626";
    const hsColor = s.healthScore === null ? "#6b7280" : s.healthScore >= 85 ? "#16a34a" : s.healthScore >= 70 ? "#d97706" : "#dc2626";

    return `
    <div style="page-break-inside:avoid;margin-bottom:24px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;">
      <!-- Supplier header -->
      <div style="background:#f8fafc;padding:14px 16px;border-bottom:1px solid #e5e7eb;display:flex;justify-content:space-between;align-items:flex-start;">
        <div>
          <div style="font-size:16px;font-weight:700;color:#111827;">${s.supplier}</div>
          <div style="font-size:11px;color:#6b7280;margin-top:2px;">
            ${s.deliveries} ${s.deliveries === 1 ? "delivery" : "deliveries"} &bull; ${s.totalRolls} rolls &bull; ${s.totalMetresSupplied}m supplied
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:22px;font-weight:800;color:${hsColor};">${s.healthScore !== null ? s.healthScore + "%" : "—"}</div>
          <div style="display:inline-block;padding:2px 8px;font-size:10px;font-weight:600;border-radius:4px;border:1px solid ${health.border};background:${health.bg};color:${health.color};">${health.label}</div>
        </div>
      </div>

      <div style="padding:16px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;">

        <!-- Delivery Accuracy -->
        <div style="border:1px solid #e5e7eb;border-radius:6px;padding:12px;">
          <div style="font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">Delivery Accuracy</div>
          <div style="font-size:24px;font-weight:800;color:${daColor};margin-bottom:6px;">${s.deliveryAccuracy !== null ? s.deliveryAccuracy + "%" : "—"}</div>
          ${scoreBarPrint(s.deliveryAccuracy)}
          <div style="font-size:10px;color:#6b7280;margin-top:6px;">
            ${s.discRolls === 0 ? "All rolls on-spec" : `${s.discRolls} roll${s.discRolls !== 1 ? "s" : ""} with discrepancies`}
          </div>
        </div>

        <!-- QC Inspection -->
        <div style="border:1px solid #e5e7eb;border-radius:6px;padding:12px;">
          <div style="font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">QC Inspection</div>
          <div style="font-size:24px;font-weight:800;color:${qcColor};margin-bottom:6px;">${s.qcScore !== null ? s.qcScore + "%" : "—"}</div>
          ${s.qcCheckTotal > 0 ? scoreBarPrint(s.qcScore) : '<div style="font-size:10px;color:#6b7280;">No QC data recorded</div>'}
          <div style="font-size:10px;color:#6b7280;margin-top:6px;">${s.qcPassTotal}/${s.qcCheckTotal} checks passed</div>
          ${s.qcCheckTotal > 0 ? `
          <table style="width:100%;margin-top:8px;border-collapse:collapse;">
            ${qcRows}
          </table>` : ""}
        </div>

        <!-- Quality Write-offs -->
        <div style="border:1px solid #e5e7eb;border-radius:6px;padding:12px;">
          <div style="font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px;">Quality Write-offs</div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;">
            <div style="text-align:center;padding:6px;background:#fefce8;border-radius:4px;">
              <div style="font-size:14px;font-weight:700;color:${s.shadingIssueMetres > 0 ? "#92400e" : "#6b7280"};">${s.shadingIssueMetres}m</div>
              <div style="font-size:9px;color:#6b7280;">Shading</div>
            </div>
            <div style="text-align:center;padding:6px;background:#fef2f2;border-radius:4px;">
              <div style="font-size:14px;font-weight:700;color:${s.fabricFlawMetres > 0 ? "#991b1b" : "#6b7280"};">${s.fabricFlawMetres}m</div>
              <div style="font-size:9px;color:#6b7280;">Fabric Flaw</div>
            </div>
            <div style="text-align:center;padding:6px;background:#f5f3ff;border-radius:4px;">
              <div style="font-size:14px;font-weight:700;color:${s.remnantMetres > 0 ? "#6d28d9" : "#6b7280"};">${s.remnantMetres}m</div>
              <div style="font-size:9px;color:#6b7280;">Remnant</div>
            </div>
          </div>
          <div style="font-size:10px;color:#6b7280;text-align:center;">
            ${s.totalQualityMetres === 0
              ? '<span style="color:#16a34a;font-weight:600;">No quality write-offs</span>'
              : `Total: ${s.totalQualityMetres}m of ${s.totalMetresSupplied}m (${qualityPct}%)`}
          </div>
          ${s.totalQualityMetres > 0 ? scoreBarPrint(s.qualityHealth) : ""}
        </div>

      </div>

      <!-- Recommendation / Action note -->
      <div style="padding:10px 16px;background:${s.healthScore !== null && s.healthScore < 60 ? "#fef2f2" : s.healthScore !== null && s.healthScore < 75 ? "#fefce8" : "#f0fdf4"};border-top:1px solid #e5e7eb;">
        <span style="font-size:11px;font-weight:600;color:#374151;">Recommendation: </span>
        <span style="font-size:11px;color:#6b7280;">
          ${s.healthScore === null ? "Insufficient data to assess supplier performance." :
            s.healthScore >= 90 ? "Excellent supplier. Maintain current relationship and volume." :
            s.healthScore >= 75 ? "Good performance. Monitor for consistency." :
            s.healthScore >= 60 ? "Acceptable. Address flagged areas before next order." :
            "Below acceptable threshold. Review supplier terms. Consider corrective action or alternative sourcing."}
        </span>
      </div>
    </div>`;
  }).join("");

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Supplier Scorecard — ${periodLabel}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111827; background: white; padding: 24px; }
  @media print {
    @page { size: A4; margin: 12mm; }
    body { padding: 0; }
  }
</style>
</head>
<body>

  <!-- Header -->
  <div style="display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:16px;border-bottom:3px solid #111827;margin-bottom:24px;">
    <div>
      <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#111827;">BMA — Fabric Supplier Scorecard</div>
      <div style="font-size:13px;color:#6b7280;margin-top:4px;">Performance review for period: <strong>${periodLabel}</strong></div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:11px;color:#6b7280;">Generated</div>
      <div style="font-size:13px;font-weight:600;">${reportDate}</div>
      <div style="font-size:11px;color:#6b7280;margin-top:4px;">${suppliers.length} supplier${suppliers.length !== 1 ? "s" : ""} reviewed</div>
    </div>
  </div>

  <!-- Scoring legend -->
  <div style="display:flex;gap:12px;margin-bottom:20px;flex-wrap:wrap;align-items:center;">
    <span style="font-size:11px;font-weight:600;color:#6b7280;text-transform:uppercase;letter-spacing:0.05em;">Score Key:</span>
    ${[
      { label: "Excellent ≥90%", bg: "#dcfce7", color: "#166534", border: "#bbf7d0" },
      { label: "Good ≥75%", bg: "#dbeafe", color: "#1e40af", border: "#bfdbfe" },
      { label: "Acceptable ≥60%", bg: "#fef3c7", color: "#92400e", border: "#fde68a" },
      { label: "Needs Review <60%", bg: "#fee2e2", color: "#991b1b", border: "#fecaca" },
    ].map(h => `<span style="padding:3px 10px;font-size:10px;font-weight:600;border-radius:4px;border:1px solid ${h.border};background:${h.bg};color:${h.color};">${h.label}</span>`).join("")}
    <span style="font-size:10px;color:#9ca3af;margin-left:4px;">Score = avg. Delivery Accuracy + QC Pass Rate + Quality Health</span>
  </div>

  <!-- Summary table -->
  <table style="width:100%;border-collapse:collapse;margin-bottom:28px;font-size:12px;">
    <thead>
      <tr style="background:#f3f4f6;">
        <th style="padding:8px 10px;text-align:left;font-weight:700;border:1px solid #e5e7eb;">Supplier</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Deliveries</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Rolls</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Supplied (m)</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Delivery Acc.</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">QC Score</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Write-offs (m)</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Health Score</th>
        <th style="padding:8px 10px;text-align:center;font-weight:700;border:1px solid #e5e7eb;">Rating</th>
      </tr>
    </thead>
    <tbody>
      ${suppliers.map((s, i) => {
        const health = healthLabelPrint(s.healthScore);
        const hsColor = s.healthScore === null ? "#6b7280" : s.healthScore >= 85 ? "#16a34a" : s.healthScore >= 70 ? "#d97706" : "#dc2626";
        return `
        <tr style="background:${i % 2 === 0 ? "white" : "#f9fafb"};">
          <td style="padding:7px 10px;border:1px solid #e5e7eb;font-weight:600;">${s.supplier}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;">${s.deliveries}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;">${s.totalRolls}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;font-family:monospace;">${s.totalMetresSupplied}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;font-weight:600;color:${s.deliveryAccuracy === null ? "#6b7280" : s.deliveryAccuracy >= 85 ? "#16a34a" : s.deliveryAccuracy >= 70 ? "#d97706" : "#dc2626"};">${s.deliveryAccuracy !== null ? s.deliveryAccuracy + "%" : "—"}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;font-weight:600;color:${s.qcScore === null ? "#6b7280" : s.qcScore >= 85 ? "#16a34a" : s.qcScore >= 70 ? "#d97706" : "#dc2626"};">${s.qcScore !== null ? s.qcScore + "%" : "—"}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;font-family:monospace;color:${s.totalQualityMetres > 0 ? "#dc2626" : "#16a34a"};">${s.totalQualityMetres}m</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;font-size:14px;font-weight:800;color:${hsColor};">${s.healthScore !== null ? s.healthScore + "%" : "—"}</td>
          <td style="padding:7px 10px;border:1px solid #e5e7eb;text-align:center;"><span style="padding:2px 8px;font-size:10px;font-weight:600;border-radius:4px;border:1px solid ${health.border};background:${health.bg};color:${health.color};">${health.label}</span></td>
        </tr>`;
      }).join("")}
    </tbody>
  </table>

  <!-- Detailed blocks -->
  <div style="font-size:14px;font-weight:700;color:#374151;margin-bottom:14px;text-transform:uppercase;letter-spacing:0.05em;border-bottom:2px solid #e5e7eb;padding-bottom:8px;">Detailed Performance Breakdown</div>

  ${supplierBlocks}

  <!-- Footer -->
  <div style="margin-top:32px;padding-top:12px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;font-size:10px;color:#9ca3af;">
    <span>BMA MMS</span>
    <span>Generated ${reportDate} &bull; Confidential — For supplier communication only</span>
  </div>

</body>
</html>`;

  const win = window.open("", "_blank");
  if (!win) return;
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => { win.print(); }, 500);
}

function exportScorecardCSV(suppliers: SupplierScore[]) {
  const headers = [
    "Supplier", "Deliveries", "Total Rolls", "Disc Rolls",
    "Delivery Accuracy %", "QC Score %", "Quality Health %", "Health Score %",
    "Shading (m)", "Fabric Flaw (m)", "Remnant (m)", "Total Write-offs (m)", "Total Supplied (m)",
  ];
  const esc = (v: any) => {
    const s = String(v ?? "");
    return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = suppliers.map(s => [
    esc(s.supplier), s.deliveries, s.totalRolls, s.discRolls,
    s.deliveryAccuracy ?? "", s.qcScore ?? "", s.qualityHealth ?? "", s.healthScore ?? "",
    s.shadingIssueMetres, s.fabricFlawMetres, s.remnantMetres, s.totalQualityMetres, s.totalMetresSupplied,
  ].join(","));
  const csv = [headers.join(","), ...lines].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `supplier-scorecard-${format(new Date(), "yyyy-MM-dd")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// Merges supplier spellings for the scorecard through an alias map kept on the server. Nothing on the rolls or receivings is rewritten, and a merge can be undone.
function MergeSuppliersDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { data, refetch } = useQuery<{ aliases: Record<string, string>; names: { name: string; receivings: number; rolls: number }[] }>({
    queryKey: ["/api/supplier-scorecard/aliases"],
    queryFn: () => fetch("/api/supplier-scorecard/aliases").then((r) => r.json()),
  });
  const [picked, setPicked] = useState<string[]>([]);
  const [keep, setKeep] = useState("");
  const [preview, setPreview] = useState<{ name: string; receivings: number; rolls: number }[] | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const aliases = data?.aliases || {};
  // Names already merged away are hidden from the pick list: they show under "Current merges".
  const names = (data?.names || []).filter((n) => !aliases[n.name.trim().toLowerCase()]);
  const toggle = (n: string) => { setPreview(null); setPicked((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n])); if (keep === n) setKeep(""); };
  const call = async (path: string, body: any) => {
    const r = await fetch("/api/supplier-scorecard/" + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Request failed");
    return j;
  };
  const run = async (confirm: boolean) => {
    setBusy(true); setMsg("");
    try {
      const j = await call("merge", { names: picked, canonical: keep, confirm });
      if (!confirm) setPreview(j.affected);
      else { setMsg("Merged into " + keep + "."); setPicked([]); setKeep(""); setPreview(null); await refetch(); qc.invalidateQueries({ queryKey: ["/api/supplier-scorecard"] }); }
    } catch (e: any) { setMsg(String(e.message || e)); } finally { setBusy(false); }
  };
  const undo = async (name: string) => {
    setBusy(true); setMsg("");
    try { await call("unmerge", { name }); await refetch(); qc.invalidateQueries({ queryKey: ["/api/supplier-scorecard"] }); } catch (e: any) { setMsg(String(e.message || e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Merge supplier names</DialogTitle>
          <DialogDescription>Tick the spellings that are the same supplier, then choose the name to keep. The scorecard then counts them as one supplier. Rolls and receivings keep what was typed, and you can undo a merge.</DialogDescription>
        </DialogHeader>
        <div className="max-h-56 overflow-y-auto rounded border divide-y">
          {names.length === 0 && <div className="p-3 text-sm text-muted-foreground">No supplier names found.</div>}
          {names.map((n) => (
            <label key={n.name} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer">
              <input type="checkbox" checked={picked.includes(n.name)} onChange={() => toggle(n.name)} />
              <span className="flex-1">{n.name}</span>
              <span className="text-xs text-muted-foreground">{n.receivings} deliveries, {n.rolls} rolls</span>
            </label>
          ))}
        </div>
        {picked.length > 1 && (
          <label className="text-xs font-medium text-muted-foreground block">
            Name to keep
            <select className="mt-1 block h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground" value={keep} onChange={(e) => { setKeep(e.target.value); setPreview(null); }}>
              <option value="">Choose…</option>
              {picked.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        {preview && (
          <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Merging into <b>{keep}</b>: {preview.map((a) => a.name + " (" + a.receivings + " deliveries, " + a.rolls + " rolls)").join("; ")}. Press Confirm merge to apply.
          </div>
        )}
        {msg && <div className="text-sm">{msg}</div>}
        {Object.keys(aliases).length > 0 && (
          <div className="text-sm space-y-1">
            <div className="text-xs font-medium text-muted-foreground">Current merges</div>
            {Object.entries(aliases).map(([from, to]) => (
              <div key={from} className="flex items-center justify-between gap-2"><span>{from} is shown as <b>{to}</b></span><Button size="sm" variant="ghost" disabled={busy} onClick={() => undo(from)}>Undo</Button></div>
            ))}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          {preview
            ? <Button disabled={busy} onClick={() => run(true)}>Confirm merge</Button>
            : <Button disabled={busy || picked.length < 2 || !keep} onClick={() => run(false)}>Review merge</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function Scorecard() {
  const [filterMonth, setFilterMonth] = useState("ALL");
  const [filterSupplier, setFilterSupplier] = useState("ALL");
  const [claimFor, setClaimFor] = useState<SupplierScore | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);

  const { data, isLoading } = useQuery<ScorecardResponse>({
    queryKey: ["/api/supplier-scorecard", { month: filterMonth }],
    queryFn: () => fetchScorecard(filterMonth),
  });

  const displayed = useMemo(() => {
    if (!data?.suppliers) return [];
    if (filterSupplier === "ALL") return data.suppliers;
    return data.suppliers.filter((s) => s.supplier === filterSupplier);
  }, [data, filterSupplier]);

  const allSuppliers = useMemo(() => {
    return [...new Set((data?.suppliers || []).map((s) => s.supplier))].sort();
  }, [data]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <ClipboardCheck className="h-7 w-7 text-primary" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Supplier Scorecard</h1>
            <p className="text-muted-foreground text-sm">
              Health check on delivery accuracy, QC inspection results, and quality write-offs per supplier.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => setMergeOpen(true)}>Merge supplier names</Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 shrink-0"
            disabled={!displayed.length}
            onClick={() => generateScorecardPDF(displayed, filterMonth)}
          >
            <FileText className="h-4 w-4" />
            Export PDF
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 shrink-0"
            disabled={!displayed.length}
            onClick={() => exportScorecardCSV(displayed)}
          >
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 text-xs">
        {[
          { label: "Excellent", cls: "bg-green-100 text-green-800 border-green-200" },
          { label: "Good", cls: "bg-blue-100 text-blue-800 border-blue-200" },
          { label: "Acceptable", cls: "bg-amber-100 text-amber-800 border-amber-200" },
          { label: "Needs Review", cls: "bg-red-100 text-red-800 border-red-200" },
        ].map((h) => (
          <Badge key={h.label} variant="outline" className={`${h.cls} text-[11px] px-2`}>
            {h.label}
          </Badge>
        ))}
        <span className="text-muted-foreground self-center">
          Score = avg. of Delivery Accuracy + QC Pass Rate + Quality Health
        </span>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex-1">
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Month</label>
              <Select value={filterMonth} onValueChange={setFilterMonth}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="All months" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Time</SelectItem>
                  {(data?.availableMonths || []).map((m) => (
                    <SelectItem key={m} value={m}>{m}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1">
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Supplier</label>
              <Select value={filterSupplier} onValueChange={setFilterSupplier}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="All suppliers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Suppliers</SelectItem>
                  {allSuppliers.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {mergeOpen && <MergeSuppliersDialog onClose={() => setMergeOpen(false)} />}
      <ClaimsTile month={filterMonth} />
      {claimFor && <ClaimDialog score={claimFor} month={filterMonth} onClose={() => setClaimFor(null)} />}

      {/* Supplier Cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Card key={i} className="p-6 space-y-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-2 w-full" />
              <Skeleton className="h-16 w-full" />
            </Card>
          ))}
        </div>
      ) : displayed.length === 0 ? (
        <Card className="py-16">
          <div className="text-center text-muted-foreground">
            <ClipboardCheck className="h-10 w-10 mx-auto mb-3 opacity-30" />
            <p className="font-medium">No supplier data found</p>
            <p className="text-sm">Receive fabric to start tracking supplier performance.</p>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {displayed.map((s) => (
            <SupplierCard key={s.supplier} s={s} onClaim={setClaimFor} />
          ))}
        </div>
      )}
    </div>
  );
}
