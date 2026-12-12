import { Switch, Route, Redirect } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Proposals from "@/modules/costing/pages/Proposals";
import Calculator from "@/modules/costing/pages/Calculator";
import Capacity from "@/modules/costing/pages/Capacity";

export default function CostingModule() {
  return (
    <Layout moduleKey="costing">
      <Switch>
        <Route path="/" component={Proposals} />
        <Route path="/new" component={Calculator} />
        <Route path="/p/:id" component={Calculator} />
        <Route path="/capacity" component={Capacity} />
        <Route path="/settings"><Redirect to="~/settings#costing" /></Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
