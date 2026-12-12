import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import StylesList from "@/modules/styles/pages/StylesList";
import StylePage from "@/modules/styles/pages/StylePage";
import RangePlan from "@/modules/styles/pages/RangePlan";
import Organisation from "@/modules/styles/pages/Organisation";

export default function StylesModule() {
  return (
    <Layout moduleKey="styles">
      <Switch>
        <Route path="/" component={StylesList} />
        <Route path="/s/:id" component={StylePage} />
        <Route path="/range" component={RangePlan} />
        <Route path="/organisation" component={Organisation} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
