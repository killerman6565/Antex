import type { ReactNode } from "react";
import { Link } from "wouter";

// An order number that opens that order's critical path. Used wherever an order number is shown.
export function OrderLink({ id, children, className }: { id: string | number; children: ReactNode; className?: string }) {
  return (
    <Link
      href={"/critical-path?order=" + encodeURIComponent(String(id))}
      className={"underline decoration-dotted underline-offset-2 hover:text-primary " + (className || "")}
      title="Open the critical path"
      draggable={false}
      data-testid={"link-order-" + id}
    >
      {children}
    </Link>
  );
}
