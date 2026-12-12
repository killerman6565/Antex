import { omFetch } from "@/modules/om/lib/omFetch";
import { useState, useEffect, useCallback, useRef } from "react";
import { ConnectivityContext, setIsOnlineStore } from "./connectivity";

const HEARTBEAT_INTERVAL = 30_000;
const HEARTBEAT_TIMEOUT = 5_000;

export function ConnectivityProvider({ children }: { children: React.ReactNode }) {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const checkConnectivity = useCallback(async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), HEARTBEAT_TIMEOUT);
      const res = await omFetch("/api/health", { signal: ctrl.signal, credentials: "include" });
      clearTimeout(t);
      setIsOnline(res.ok);
      setIsOnlineStore(res.ok);
    } catch {
      setIsOnline(false);
      setIsOnlineStore(false);
    }
  }, []);

  useEffect(() => {
    const handleOnline = () => checkConnectivity();
    const handleOffline = () => { setIsOnline(false); setIsOnlineStore(false); };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    checkConnectivity();
    timerRef.current = setInterval(checkConnectivity, HEARTBEAT_INTERVAL);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [checkConnectivity]);

  return (
    <ConnectivityContext.Provider value={{ isOnline }}>
      {children}
    </ConnectivityContext.Provider>
  );
}
