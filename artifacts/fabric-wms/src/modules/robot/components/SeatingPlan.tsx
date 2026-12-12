import { seatBenches, type Seat, type SeatStation } from "../lib/balanceLab";

// Where each person sits. Everyone faces the front (the top of the picture). Each bench is a long vertical strip with one person on it, and the benches come in pairs:
// the kanban table is a long vertical table between the two benches of a pair, so the first person has it on their right and the second on their left.
// Pairs run in operation order from the left and wrap onto the next row to fit the page. Same view for the practice tool and Start your lines.
function Bench({ seat }: { seat?: Seat }) {
  if (!seat) return <div className="h-36 w-24 rounded border border-dashed border-gray-300" aria-hidden />;
  return (
    <div className="flex h-36 w-24 flex-col items-center justify-start rounded border border-gray-300 bg-gray-100 px-1 pt-2 text-center text-xs" data-testid="seat">
      <div className="text-gray-400">&#9650;</div>
      <div className="w-full truncate font-medium">{seat.who}</div>
      <div className="w-full break-words text-gray-600">{seat.op}</div>
    </div>
  );
}

export function SeatingPlan({ stations, title }: { stations: SeatStation[]; title?: string }) {
  const pairs = seatBenches(stations);
  if (!pairs.length) return <div className="text-sm text-gray-500">Nobody is placed yet.</div>;
  return (
    <div data-testid="seating-plan">
      {title && <div className="mb-1 text-sm font-semibold">{title}</div>}
      <div className="flex flex-wrap gap-x-6 gap-y-4">
        {pairs.map((p, i) => (
          <div key={i} className="flex flex-col items-center" data-testid="bench">
            <div className="flex items-stretch gap-0">
              <Bench seat={p[0]} />
              <div className="mx-1 flex w-6 items-center justify-center rounded border border-dashed border-gray-400 bg-white" title="Kanban table">
                <span className="text-[11px] text-gray-500" style={{ writingMode: "vertical-rl" }}>kanban</span>
              </div>
              <Bench seat={p[1]} />
            </div>
            <div className="mt-1 text-[11px]  text-gray-400">Pair {i + 1}</div>
          </div>
        ))}
      </div>
      <div className="mt-1 text-xs text-gray-500">Everyone faces the front (the arrow). The kanban table sits between the two people of a pair: on the first person's right and the second person's left. Pairs follow the operation order.</div>
    </div>
  );
}
