import { Router } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import { queryClient } from "@/modules/om/lib/queryClient";
import { ConnectivityProvider } from "@/modules/om/lib/ConnectivityProvider";
import { SyncProvider } from "@/modules/om/lib/SyncProvider";
import { AuthProvider } from "@/modules/om/contexts/AuthContext";
import Dashboard from "@/modules/om/pages/Dashboard";

export default function OmHome() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectivityProvider>
        <AuthProvider>
          <SyncProvider>
            <Layout moduleKey="home">
              <Router base="/om">
                <Dashboard />
              </Router>
            </Layout>
          </SyncProvider>
        </AuthProvider>
      </ConnectivityProvider>
    </QueryClientProvider>
  );
}
