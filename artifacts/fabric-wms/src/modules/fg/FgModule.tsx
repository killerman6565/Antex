import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Stock from "@/modules/fg/pages/Stock";
import Receipts from "@/modules/fg/pages/Receipts";
import Picks from "@/modules/fg/pages/Picks";
import PickPage from "@/modules/fg/pages/PickPage";
import Shipments from "@/modules/fg/pages/Shipments";
import ShipmentPage from "@/modules/fg/pages/ShipmentPage";
import Returns from "@/modules/fg/pages/Returns";
import Adjust from "@/modules/fg/pages/Adjust";
import Report from "@/modules/fg/pages/Report";

export default function FgModule() {
  return (
    <Layout moduleKey="fg">
      <Switch>
        <Route path="/" component={Stock} />
        <Route path="/receipts" component={Receipts} />
        <Route path="/picks" component={Picks} />
        <Route path="/picks/:id">{(p: { id: string }) => <PickPage id={p.id} />}</Route>
        <Route path="/shipments" component={Shipments} />
        <Route path="/shipments/:id">{(p: { id: string }) => <ShipmentPage id={p.id} />}</Route>
        <Route path="/returns" component={Returns} />
        <Route path="/adjust" component={Adjust} />
        <Route path="/report" component={Report} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
