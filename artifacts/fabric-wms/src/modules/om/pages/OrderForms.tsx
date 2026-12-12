import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { OrderFormButtons } from "@/modules/om/components/orders/OrderFormButtons";

const fmt = (s: string) => {
  try {
    return s ? format(parseISO(s), "d MMM yyyy") : "-";
  } catch {
    return s || "-";
  }
};

// Any order's paper forms, any time. The same buttons also sit on the Critical Path, at the Cutting step.
export default function OrderForms() {
  const { data: orders = [] } = useOrders();
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (orders as any[])
      .filter((o) => !t || [o.orderNo, o.client, o.styleName, o.colour].some((x) => String(x || "").toLowerCase().includes(t)))
      .sort((a, b) => String(b.deliveryDate || "").localeCompare(String(a.deliveryDate || "")))
      .slice(0, 60);
  }, [orders, q]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Order forms</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          The factory's own paper forms, printed with what the app already knows filled in. They copy the paper forms line for line, so people fill them in by hand as they do now.
          The job card and the lay sheet are also on the Critical Path, at the Cutting step. The hourly sheet is printed from the Production Robot, Line setup.
        </p>
      </div>
      <input
        className="h-9 w-full max-w-md rounded-md border border-input bg-background px-3 text-sm"
        placeholder="Search by order number, customer or style"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Orders ({list.length}{(orders as any[]).length > list.length ? " shown" : ""})</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          {list.length === 0 && <div className="py-6 text-center text-sm text-muted-foreground">No orders found.</div>}
          {list.map((o: any) => (
            <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div className="text-sm">
                <span className="font-semibold">{o.orderNo}</span> <span className="text-muted-foreground">{o.client} | {o.styleName}{o.colour ? " " + o.colour : ""} | {o.orderedQuantity} units | due {fmt(o.deliveryDate)}</span>
              </div>
              <OrderFormButtons order={o} />
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
