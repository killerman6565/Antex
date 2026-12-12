import Care from "@/modules/maintenance/pages/Care";
import Modes from "@/modules/maintenance/pages/Modes";
import { Switch, Route, Redirect } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Machines from "@/modules/maintenance/pages/Machines";
import MachinePage from "@/modules/maintenance/pages/MachinePage";
import Breakdowns from "@/modules/maintenance/pages/Breakdowns";
import Services from "@/modules/maintenance/pages/Services";
import Downtime from "@/modules/maintenance/pages/Downtime";

export default function MaintenanceModule() {
  return (
    <Layout moduleKey="maintenance">
      <Switch>
        <Route path="/" component={Machines} />
        <Route path="/machines/:id">{(p: { id: string }) => <MachinePage id={p.id} />}</Route>
        <Route path="/breakdowns" component={Breakdowns} />
        <Route path="/services" component={Services} />
        <Route path="/downtime" component={Downtime} />
        <Route path="/care" component={Care} />
        <Route path="/modes" component={Modes} />
        <Route path="/utilities"><Redirect to="~/mgmt/utilities" /></Route>
        <Route path="/utilities/capture"><Redirect to="~/mgmt/utilities/capture" /></Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
