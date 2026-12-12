import Inline from "@/modules/quality/pages/Inline";
import Receiving from "@/modules/quality/pages/Receiving";
import Suppliers from "@/modules/quality/pages/Suppliers";
import Loop from "@/modules/quality/pages/Loop";
import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Insights from "@/modules/quality/pages/Insights";
import BundleDefects from "@/modules/quality/pages/BundleDefects";
import Measurements from "@/modules/quality/pages/Measurements";
import AqlAudits from "@/modules/quality/pages/AqlAudits";

export default function QualityModule() {
  return (
    <Layout moduleKey="quality">
      <Switch>
        <Route path="/" component={Insights} />
        <Route path="/bundles" component={BundleDefects} />
        <Route path="/measurements" component={Measurements} />
        <Route path="/aql" component={AqlAudits} />
        <Route path="/inline" component={Inline} />
        <Route path="/receiving" component={Receiving} />
        <Route path="/suppliers" component={Suppliers} />
        <Route path="/loop" component={Loop} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
