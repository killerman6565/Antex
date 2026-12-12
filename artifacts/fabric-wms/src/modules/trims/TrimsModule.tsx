import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import TrimStock from "@/modules/trims/pages/TrimStock";
import TrimReceive from "@/modules/trims/pages/TrimReceive";
import Requisitions from "@/modules/trims/pages/Requisitions";
import RequisitionPage from "@/modules/trims/pages/RequisitionPage";
import Shortages from "@/modules/trims/pages/Shortages";
import Items from "@/pages/Items";

export default function TrimsModule() {
  return (
    <Layout moduleKey="trims">
      <Switch>
        <Route path="/" component={TrimStock} />
        <Route path="/receive" component={TrimReceive} />
        <Route path="/requisitions" component={Requisitions} />
        <Route path="/requisitions/:id">{(p: { id: string }) => <RequisitionPage id={p.id} />}</Route>
        <Route path="/shortages" component={Shortages} />
        <Route path="/items">{() => <Items initialKind="trim" />}</Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
