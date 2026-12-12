import { createContext, useContext } from "react";

interface ConnectivityContextValue {
  isOnline: boolean;
}

export const ConnectivityContext = createContext<ConnectivityContextValue>({ isOnline: true });

export function useConnectivity() {
  return useContext(ConnectivityContext);
}

let _isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
export function getIsOnline(): boolean { return _isOnline; }
export function setIsOnlineStore(v: boolean): void { _isOnline = v; }
