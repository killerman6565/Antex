import { useEffect, useState } from "react";
import { Tile, TileGrid } from "@/modules/kiosk/tablet/ui";
import { type TabletProps as Props, useDone } from "@/modules/kiosk/tablet/common";
import { ReceiveTrimsFlow, IssueTrimsFlow, ReturnTrimsFlow, CountTrimsFlow, FindLotFlow, PrintLabelsFlow, ShortagesFlow } from "@/modules/kiosk/tablet/TrimsFlows";

// Trims store: receive against a purchase order, issue against a requisition, return, count, find a lot, print labels, and what is short.
// Each job is in TrimsFlows.tsx and calls the same Trims and Purchasing endpoints as the desk screens.
type Mode = "home" | "receive" | "issue" | "return" | "count" | "find" | "print" | "short";
export function TrimsTablet({ who, setHomeHandler }: Props) {
  const [mode, setMode] = useState<Mode>("home"); const d = useDone(); const goHome = () => setMode("home");
  useEffect(() => { setHomeHandler(mode === "home" ? null : goHome); return () => setHomeHandler(null); }, [mode]);
  const short = typeof window !== "undefined" && window.innerHeight < 700;
  const flow = { who, say: d.say, onExit: goHome };
  return <>
    {mode === "home" && <TileGrid cols={4}>
      <Tile emoji="📥" label="Receive trims" sub="Count against a PO" tone="green" small={short} onClick={() => setMode("receive")} />
      <Tile emoji="📤" label="Issue trims" sub="To a requisition" tone="green" small={short} onClick={() => setMode("issue")} />
      <Tile emoji="↩" label="Return to store" sub="Scan the lot" tone="blue" small={short} onClick={() => setMode("return")} />
      <Tile emoji="🧮" label="Stock take" sub="Count a lot" tone="blue" small={short} onClick={() => setMode("count")} />
      <Tile emoji="🔎" label="Find a lot" sub="Scan the label" tone="gray" small={short} onClick={() => setMode("find")} />
      <Tile emoji="🖨" label="Print labels" sub="Lot labels" tone="gray" small={short} onClick={() => setMode("print")} />
      <Tile emoji="⚠️" label="Shortages" sub="What is short" tone="amber" small={short} onClick={() => setMode("short")} />
    </TileGrid>}
    {mode === "receive" && <ReceiveTrimsFlow {...flow} />}
    {mode === "issue" && <IssueTrimsFlow {...flow} />}
    {mode === "return" && <ReturnTrimsFlow {...flow} />}
    {mode === "count" && <CountTrimsFlow {...flow} />}
    {mode === "find" && <FindLotFlow say={d.say} onExit={goHome} />}
    {mode === "print" && <PrintLabelsFlow say={d.say} onExit={goHome} />}
    {mode === "short" && <ShortagesFlow say={d.say} onExit={goHome} />}
    {d.el}
  </>;
}
