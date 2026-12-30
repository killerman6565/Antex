import { useState } from "react";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Shows the BMA logo. If the file is missing it falls back to the company name,
// so the app never shows a broken image.
export function BrandLogo({ className = "h-10 w-auto" }: { className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="text-[13px] font-semibold">BMA</span>;
  return <img src={LOGO_URL} alt={BRAND_NAME} className={className} onError={() => setFailed(true)} />;
}
