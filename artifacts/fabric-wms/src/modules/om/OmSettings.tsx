import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/modules/om/lib/queryClient";
import { ConnectivityProvider } from "@/modules/om/lib/ConnectivityProvider";
import { SyncProvider } from "@/modules/om/lib/SyncProvider";
import { AuthProvider } from "@/modules/om/contexts/AuthContext";
import ControlPanel from "@/modules/om/pages/ControlPanel";

// The Order Management control panel with the providers it needs, so the central Settings page can show it
// without the rest of the Order Management module around it.
export default function OmSettings() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectivityProvider>
        <AuthProvider>
          <SyncProvider>
            <ControlPanel embedded tabs={["path", "loss", "lists", "import", "workbook"]} />
          </SyncProvider>
        </AuthProvider>
      </ConnectivityProvider>
    </QueryClientProvider>
  );
}
