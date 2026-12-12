import { lazy, Suspense } from "react";
import { Switch, Route, Redirect } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import { queryClient } from "@/modules/om/lib/queryClient";
import { ConnectivityProvider } from "@/modules/om/lib/ConnectivityProvider";
import { SyncProvider } from "@/modules/om/lib/SyncProvider";
import { AuthProvider } from "@/modules/om/contexts/AuthContext";
import Dashboard from "@/modules/om/pages/Dashboard";
import { QMS_ENABLED } from "@/lib/features";

// Only the first page is in the main file. The others load when they are opened, so Order Management opens sooner.
const OrdersList = lazy(() => import("@/modules/om/pages/orders/OrdersList"));
const AddOrder = lazy(() => import("@/modules/om/pages/orders/AddOrder"));
const OrderSummary = lazy(() => import("@/modules/om/pages/OrderSummary"));
const JobPage = lazy(() => import("@/modules/om/pages/JobPage"));
const JobByNo = lazy(() => import("@/modules/om/pages/JobByNo"));
const Handovers = lazy(() => import("@/modules/om/pages/Handovers"));
const OtifReport = lazy(() => import("@/modules/om/pages/OtifReport"));
const HistorySummary = lazy(() => import("@/modules/om/pages/HistorySummary"));
const CuttingPlan = lazy(() => import("@/modules/om/pages/CuttingPlan"));
const SupplierScorecard = lazy(() => import("@/modules/om/pages/SupplierScorecard"));
const CapacityView = lazy(() => import("@/modules/om/pages/CapacityView"));
const CriticalPath = lazy(() => import("@/modules/om/pages/CriticalPath"));
const JobSteps = lazy(() => import("@/modules/om/pages/JobSteps"));
const CpReports = lazy(() => import("@/modules/om/pages/CpReports"));
const CpSetup = lazy(() => import("@/modules/om/pages/CpSetup"));
const JobsAtRisk = lazy(() => import("@/modules/om/pages/JobsAtRisk"));
const ProductionPlan = lazy(() => import("@/modules/robot/pages/Plan"));
const PreProduction = lazy(() => import("@/modules/om/pages/PreProduction"));
const DataView = lazy(() => import("@/modules/om/pages/DataView"));
const Restore = lazy(() => import("@/modules/om/pages/Restore"));
const QualityMeeting = lazy(() => import("@/modules/om/pages/QualityMeeting"));
const QualityDashboard = lazy(() => import("@/modules/om/pages/QualityDashboard"));
const OrderForms = lazy(() => import("@/modules/om/pages/OrderForms"));
const QualityActionPage = lazy(() => import("@/modules/om/pages/QualityAction"));
const Qms = lazy(() => import("@/modules/om/pages/Qms"));

export default function OmModule() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConnectivityProvider>
        <AuthProvider>
          <SyncProvider>
            <Layout moduleKey="om">
              <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading...</div>}>
                <Switch>
                  <Route path="/" component={Dashboard} />
                  <Route path="/orders" component={OrdersList} />
                  <Route path="/orders/add" component={AddOrder} />
                  <Route path="/orders/summary" component={OrderSummary} />
                  <Route path="/handovers" component={Handovers} />
                  <Route path="/jobs/no/:no">{(p: { no: string }) => <JobByNo no={p.no} />}</Route>
                  <Route path="/jobs/:id">{(p: { id: string }) => <JobPage id={p.id} />}</Route>
                  {QMS_ENABLED && <Route path="/qms" component={Qms} />}
                  {QMS_ENABLED && <Route path="/qms/:tab" component={Qms} />}
                  <Route path="/quality/dashboard" component={QualityDashboard} />
                  <Route path="/forms" component={OrderForms} />
                  <Route path="/quality" component={QualityMeeting} />
                  <Route path="/quality/actions/:id" component={QualityActionPage} />
                  <Route path="/report/otif" component={OtifReport} />
                  <Route path="/history" component={HistorySummary} />
                  <Route path="/cutting-plan" component={CuttingPlan} />
                  <Route path="/scorecard" component={SupplierScorecard} />
                  <Route path="/capacity" component={CapacityView} />
                  <Route path="/critical-path" component={CriticalPath} />
                  <Route path="/job-steps" component={JobSteps} />
                  <Route path="/cp-reports" component={CpReports} />
                  <Route path="/cp-setup" component={CpSetup} />
                  <Route path="/jobs-at-risk" component={JobsAtRisk} />
                  <Route path="/late-orders">{() => <CriticalPath lateView />}</Route>
                  <Route path="/production-plan" component={ProductionPlan} />
                  <Route path="/pre-production" component={PreProduction} />
                  <Route path="/data" component={DataView} />
                  <Route path="/admin/control-panel"><Redirect to="~/settings#om" /></Route>
                  <Route path="/admin/restore" component={Restore} />
                  <Route component={NotFound} />
                </Switch>
              </Suspense>
            </Layout>
          </SyncProvider>
        </AuthProvider>
      </ConnectivityProvider>
    </QueryClientProvider>
  );
}
