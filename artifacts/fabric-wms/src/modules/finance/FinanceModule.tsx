import Cash from "@/modules/finance/pages/Cash";
import JobsMoney from "@/modules/finance/pages/JobsMoney";
import MinuteRate from "@/modules/finance/pages/MinuteRate";
import Sourcing from "@/modules/finance/pages/Sourcing";
import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Overview from "@/modules/finance/pages/Overview";
import Invoices from "@/modules/finance/pages/Invoices";
import Bills from "@/modules/finance/pages/Bills";
import InvoicePage from "@/modules/finance/pages/InvoicePage";
import Match from "@/modules/finance/pages/Match";
import Payments from "@/modules/finance/pages/Payments";
import Ageing from "@/modules/finance/pages/Ageing";
import CmtOps from "@/modules/finance/pages/CmtOps";
import CmtPage from "@/modules/finance/pages/CmtPage";
import AfterCost from "@/modules/finance/pages/AfterCost";
import AfterCostJob from "@/modules/finance/pages/AfterCostJob";
import Export from "@/modules/finance/pages/Export";

export default function FinanceModule() {
  return (
    <Layout moduleKey="finance">
      <Switch>
        <Route path="/" component={Overview} />
        <Route path="/invoices" component={Invoices} />
        <Route path="/cash" component={Cash} />
        <Route path="/minute-rate" component={MinuteRate} />
        <Route path="/jobs-money" component={JobsMoney} />
        <Route path="/sourcing" component={Sourcing} />
        <Route path="/invoices/:id">{(p: { id: string }) => <InvoicePage id={p.id} />}</Route>
        <Route path="/bills" component={Bills} />
        <Route path="/match" component={Match} />
        <Route path="/payments" component={Payments} />
        <Route path="/ar">{() => <Ageing dir="out" />}</Route>
        <Route path="/ap">{() => <Ageing dir="in" />}</Route>
        <Route path="/cmt" component={CmtOps} />
        <Route path="/cmt/:id">{(p: { id: string }) => <CmtPage id={p.id} />}</Route>
        <Route path="/aftercost" component={AfterCost} />
        <Route path="/aftercost/:id">{(p: { id: string }) => <AfterCostJob id={p.id} />}</Route>
        <Route path="/export" component={Export} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
