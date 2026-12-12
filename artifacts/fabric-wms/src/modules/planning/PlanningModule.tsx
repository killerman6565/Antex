import Sop from "@/modules/planning/pages/Sop";
import Projections from "@/modules/planning/pages/Projections";
import PlanVsActual from "@/modules/planning/pages/PlanVsActual";
import Penalties from "@/modules/planning/pages/Penalties";
import StyleMix from "@/modules/planning/pages/StyleMix";
import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Load from "@/modules/planning/Load";
import ValueChain from "@/modules/planning/pages/ValueChain";
import Plan from "@/modules/robot/pages/Plan";

// The planning board as a department of its own: it opens straight on the board (the Gantt chart of every line). The board itself is the Production Robot's order plan, with the planned
// days, drag to move, the draft plan and the running-behind forecast; the markers and the hover card on this page are added to it.
export default function PlanningModule() {
  return (
    <Layout moduleKey="planning">
      <Switch>
        <Route path="/" component={Plan} />
        <Route path="/chain" component={ValueChain} />
        <Route path="/load" component={Load} />
        <Route path="/sop" component={Sop} />
        <Route path="/projections" component={Projections} />
        <Route path="/plan-actual" component={PlanVsActual} />
        <Route path="/penalties" component={Penalties} />
        <Route path="/style-mix" component={StyleMix} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
