import { useEffect, useState } from "react";
import { Tile, TileGrid } from "@/modules/kiosk/tablet/ui";
import { type TabletProps as Props, useDone } from "@/modules/kiosk/tablet/common";
import { InlineFlow, AqlFlow, MeasureFlow, ApprovalFlow } from "@/modules/kiosk/tablet/QualityFlows";
import { ChecklistFlow, ReceivingFlow, NcFlow, OpenFlow } from "@/modules/kiosk/tablet/QualityChecks";

// Quality inspector: one big button for every audit and check. Each job is in QualityFlows.tsx and QualityChecks.tsx and uses the quality system's own endpoints.
type Mode = "home" | "inline" | "aql" | "measure" | "approve" | "checklist" | "receiving" | "nc" | "open";
export function QualityTablet({ who, setHomeHandler }: Props) {
  const [mode, setMode] = useState<Mode>("home"); const d = useDone();
  useEffect(() => { setHomeHandler(mode === "home" ? null : () => setMode("home")); return () => setHomeHandler(null); }, [mode]);
  const short = typeof window !== "undefined" && window.innerHeight < 700; const exit = () => setMode("home");
  const p = { who, say: d.say, onExit: exit };
  const body = (() => {
    switch (mode) {
      case "inline": return <InlineFlow {...p} />;
      case "aql": return <AqlFlow {...p} />;
      case "measure": return <MeasureFlow {...p} />;
      case "approve": return <ApprovalFlow {...p} />;
      case "checklist": return <ChecklistFlow {...p} />;
      case "receiving": return <ReceivingFlow {...p} />;
      case "nc": return <NcFlow {...p} />;
      case "open": return <OpenFlow say={d.say} onExit={exit} />;
      default: return (
        <TileGrid cols={4}>
          <Tile emoji="🔍" label="In-line audit" sub="Pick a line, tap defects" tone="green" small={short} onClick={() => setMode("inline")} />
          <Tile emoji="🏁" label="Final AQL audit" sub="Sample and count" tone="green" small={short} onClick={() => setMode("aql")} />
          <Tile emoji="📏" label="Measurements" sub="Against the spec" tone="green" small={short} onClick={() => setMode("measure")} />
          <Tile emoji="👍" label="Fit and PPS" sub="Approve or reject" tone="green" small={short} onClick={() => setMode("approve")} />
          <Tile emoji="📋" label="Order checklists" sub="Pass or fail each question" tone="blue" small={short} onClick={() => setMode("checklist")} />
          <Tile emoji="📥" label="Receiving check" sub="Fabric or trims" tone="blue" small={short} onClick={() => setMode("receiving")} />
          <Tile emoji="⚠️" label="Raise a non-conformance" sub="Something is wrong" tone="red" small={short} onClick={() => setMode("nc")} />
          <Tile emoji="🔎" label="What is open" sub="Actions and non-conformances" tone="gray" small={short} onClick={() => setMode("open")} />
        </TileGrid>
      );
    }
  })();
  return <>{body}{d.el}</>;
}
