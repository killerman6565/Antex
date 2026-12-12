import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import PoList from "@/modules/purchasing/pages/PoList";
import PoPage from "@/modules/purchasing/pages/PoPage";
import Requirements from "@/modules/purchasing/pages/Requirements";
import Asns from "@/modules/purchasing/pages/Asns";
import Vendors from "@/modules/purchasing/pages/Vendors";

export default function PurchasingModule() {
  return (
    <Layout moduleKey="purchasing">
      <Switch>
        <Route path="/" component={PoList} />
        <Route path="/pos/new">{() => <PoPage id="new" />}</Route>
        <Route path="/pos/:id">{(p: { id: string }) => <PoPage id={p.id} />}</Route>
        <Route path="/requirements" component={Requirements} />
        <Route path="/asns" component={Asns} />
        <Route path="/vendors">{() => <Vendors tab="vendors" />}</Route>
        <Route path="/scorecard">{() => <Vendors tab="scorecard" />}</Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
