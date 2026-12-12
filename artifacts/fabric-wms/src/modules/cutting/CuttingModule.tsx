import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import CuttingBoard from "@/modules/cutting/pages/CuttingBoard";
import CutSheets from "@/modules/cutting/pages/CutSheets";
import CutSheetPage from "@/modules/cutting/pages/CutSheetPage";
import Recuts from "@/modules/cutting/pages/Recuts";
import Wip from "@/modules/cutting/pages/Wip";
import Flow from "@/modules/cutting/pages/Flow";
import Utilisation from "@/modules/cutting/pages/Utilisation";

export default function CuttingModule() {
  return (
    <Layout moduleKey="cutting">
      <Switch>
        <Route path="/" component={CuttingBoard} />
        <Route path="/sheets" component={CutSheets} />
        <Route path="/sheets/:id">{(p: { id: string }) => <CutSheetPage id={p.id} />}</Route>
        <Route path="/recuts" component={Recuts} />
        <Route path="/wip" component={Wip} />
        <Route path="/utilisation" component={Utilisation} />
        <Route path="/flow" component={Flow} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
