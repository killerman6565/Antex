import { Link } from "wouter";
import { usePermissions } from "@/lib/permissions";

export type SettingsTab = "customers" | "garments" | "lines";

/**
 * Customers, garment types and production lines are added and edited in Settings only.
 * Admins get a link (the children) to the right Settings tab; everyone else sees plain text
 * telling them to ask an admin.
 */
export function SettingsLink({ tab, children, className }: { tab: SettingsTab; children: string; className?: string }) {
  const { isAdmin } = usePermissions();
  if (!isAdmin) {
    return <span className={className}>Ask an admin to add it in Settings</span>;
  }
  const cls = className ? className + " underline" : "underline";
  // Order Management's own settings are shown inside the Settings page. There a link to another tab only needs the
  // address hash to change, which the Settings page listens for.
  if (typeof window !== "undefined" && /\/settings\/?$/.test(window.location.pathname)) {
    return (
      <a
        href={"#" + tab}
        className={cls}
        onClick={(e) => {
          e.preventDefault();
          window.location.hash = tab;
        }}
      >
        {children}
      </a>
    );
  }
  return (
    <Link href={"~/settings#" + tab} className={cls}>
      {children}
    </Link>
  );
}
