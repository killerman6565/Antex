import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Boards from "@/modules/daily/pages/Boards";
import Standard from "@/modules/daily/pages/Standard";
import Walk from "@/modules/daily/pages/Walk";
import Improve from "@/modules/daily/pages/Improve";
import Ideas from "@/modules/daily/pages/Ideas";
import Waste from "@/modules/daily/pages/Waste";
import Safety from "@/modules/daily/pages/Safety";
import Needles from "@/modules/daily/pages/Needles";

// Daily management: the three meeting boards built from yesterday's data, standard work for leaders, floor walks, the one improvement register, ideas, and the cost of waste.
export default function DailyModule() {
  return (
    <Layout moduleKey="daily">
      <Switch>
        <Route path="/" component={Boards} />
        <Route path="/standard" component={Standard} />
        <Route path="/walk" component={Walk} />
        <Route path="/improve" component={Improve} />
        <Route path="/ideas" component={Ideas} />
        <Route path="/waste" component={Waste} />
        <Route path="/safety" component={Safety} />
        <Route path="/needles" component={Needles} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
