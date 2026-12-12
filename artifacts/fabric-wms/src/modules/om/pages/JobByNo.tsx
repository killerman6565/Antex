import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { omApi } from "@/lib/erpApi";

// Opens a job from its order number (the link every order number in a report or a list uses when it has no job id with it).
export default function JobByNo({ no }: { no: string }) {
  const [, navigate] = useLocation();
  const [err, setErr] = useState("");
  useEffect(() => {
    omApi<{ id: number }>("/jobs/by-no/" + encodeURIComponent(no)).then((r) => navigate("/jobs/" + r.id, { replace: true })).catch((e) => setErr(e.message));
  }, [no]);
  return <div className="p-6 text-sm">{err ? <span className="text-red-700">{err}</span> : "Opening " + decodeURIComponent(no) + "..."}</div>;
}
