import { Link } from "wouter";

// An order (job) number that opens the job. Use this wherever a job or order number is shown so it is always clickable: the job page shows everything about the job in one place.
// `id` is the job's id (the orders table id). Without an id the number is shown as plain text, never as a broken link.
export function jobHref(id: string | number | null | undefined): string | null {
  const n = id === null || id === undefined || id === "" ? null : String(id);
  return n && /^\d+$/.test(n) ? "~/om/jobs/" + n : null;
}

export function JobLink({ id, no, className = "" }: { id?: string | number | null; no?: string | null; className?: string }) {
  // With the job's id the link goes straight to the job. With only the number it goes through /om/jobs/no/<number>, which looks the job up.
  const href = jobHref(id) || (no && String(no).trim() && !/^awaiting po$/i.test(String(no).trim()) ? "~/om/jobs/no/" + encodeURIComponent(String(no).trim()) : null);
  const label = no || (id ? "Job " + id : "");
  if (!label) return null;
  if (!href) return <span className={className}>{label}</span>;
  return <Link href={href} className={"font-medium text-primary underline-offset-2 hover:underline " + className} data-testid="job-link">{label}</Link>;
}
