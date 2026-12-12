import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Catalogue from "@/modules/reports/pages/Catalogue";
import ReportPage from "@/modules/reports/pages/ReportPage";
import PaperRegister from "@/modules/reports/pages/PaperRegister";

export default function ReportsModule() {
  return (
    <Layout moduleKey="reports">
      <Switch>
        <Route path="/" component={Catalogue} />
        <Route path="/paper" component={PaperRegister} />
        <Route path="/:key">{(p: { key: string }) => <ReportPage reportKey={p.key} />}</Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
