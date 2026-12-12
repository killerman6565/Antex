import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import OrderBook from "@/modules/sales/pages/OrderBook";
import Customers from "@/modules/sales/pages/Customers";
import SalesProposals from "@/modules/sales/pages/SalesProposals";
import PriceLists from "@/modules/sales/pages/PriceLists";
import SalesOrders from "@/modules/sales/pages/SalesOrders";
import SalesOrderPage from "@/modules/sales/pages/SalesOrderPage";
import CustomerCodes from "@/modules/sales/pages/CustomerCodes";
import CustomerPortal from "@/modules/sales/pages/CustomerPortal";

export default function SalesModule() {
  return (
    <Layout moduleKey="sales">
      <Switch>
        <Route path="/" component={OrderBook} />
        <Route path="/orders" component={SalesOrders} />
        <Route path="/orders/:id">{(p: { id: string }) => <SalesOrderPage id={p.id} />}</Route>
        <Route path="/customers" component={Customers} />
        <Route path="/codes" component={CustomerCodes} />
        <Route path="/portal" component={CustomerPortal} />
        <Route path="/proposals" component={SalesProposals} />
        <Route path="/price-lists" component={PriceLists} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
