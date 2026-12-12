import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import RollCall from "@/modules/robot/pages/RollCall";
import Skills from "@/modules/robot/pages/Skills";
import ClockImport from "@/modules/people/pages/ClockImport";
import OperatorMinutes from "@/modules/people/pages/OperatorMinutes";
import CriticalSkills from "@/modules/people/pages/CriticalSkills";
import Training from "@/modules/people/pages/Training";
import Induction from "@/modules/people/pages/Induction";
import WhereMinutes from "@/modules/people/pages/WhereMinutes";
import Bonus from "@/modules/people/pages/Bonus";

// The people side of the factory as its own module: who is in today, what each person can do, and the minutes of work each carries.
// The roll call and the skills matrix are the Production Robot's own pages, so nothing is copied or kept twice.
export default function PeopleModule() {
  return (
    <Layout moduleKey="people">
      <Switch>
        <Route path="/">{() => <RollCall />}</Route>
        <Route path="/skills" component={Skills} />
        <Route path="/clock" component={ClockImport} />
        <Route path="/minutes" component={OperatorMinutes} />
        <Route path="/critical" component={CriticalSkills} />
        <Route path="/training" component={Training} />
        <Route path="/induction" component={Induction} />
        <Route path="/where" component={WhereMinutes} />
        <Route path="/bonus" component={Bonus} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
