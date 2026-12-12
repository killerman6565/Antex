import Flow from "@/modules/robot/pages/Flow";
import Changeover from "@/modules/robot/pages/Changeover";
import { Switch, Route, Redirect } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Board from "@/modules/robot/pages/Board";
import Entry from "@/modules/robot/pages/Entry";
import History from "@/modules/robot/pages/History";
import Takt from "@/modules/robot/pages/Takt";
import Setup from "@/modules/robot/pages/Setup";
import QuickSetup from "@/modules/robot/pages/QuickSetup";
import Balance from "@/modules/robot/pages/Balance";
import LineBalanceLab from "@/modules/robot/pages/LineBalanceLab";
import Factory from "@/modules/robot/pages/Factory";
import RollCall from "@/modules/robot/pages/RollCall";
import Morning from "@/modules/robot/pages/Morning";
import Dashboard from "@/modules/robot/pages/Dashboard";
import Skills from "@/modules/robot/pages/Skills";
import EndOfShift from "@/modules/robot/pages/EndOfShift";
import QuickCapture from "@/modules/robot/pages/QuickCapture";
import Bundles from "@/modules/robot/pages/Bundles";
import BundleRun from "@/modules/robot/pages/BundleRun";
import Plan from "@/modules/robot/pages/Plan";
import LineChanges from "@/modules/robot/pages/LineChanges";
import Huddle from "@/modules/robot/pages/Huddle";
import Actions from "@/modules/robot/pages/Actions";
import A3 from "@/modules/robot/pages/A3";
import A3Edit from "@/modules/robot/pages/A3Edit";
import S5 from "@/modules/robot/pages/S5";
import S5Edit from "@/modules/robot/pages/S5Edit";

export default function RobotModule() {
  return (
    <Layout moduleKey="robot">
      <Switch>
        <Route path="/" component={Board} />
        <Route path="/entry" component={Entry} />
        <Route path="/history" component={History} />
        <Route path="/takt" component={Takt} />
        <Route path="/setup" component={Setup} />
        <Route path="/flow" component={Flow} />
        <Route path="/changeover" component={Changeover} />
        <Route path="/setup/quick" component={QuickSetup} />
        <Route path="/balance" component={Balance} />
        <Route path="/line-balance" component={LineBalanceLab} />
        <Route path="/factory" component={Factory} />
        <Route path="/rollcall" component={RollCall} />
        <Route path="/morning">{() => <Morning />}</Route>
        <Route path="/dashboard" component={Dashboard} />
        <Route path="/end-of-shift" component={EndOfShift} />
        <Route path="/quick" component={QuickCapture} />
        <Route path="/bundles" component={Bundles} />
        <Route path="/bundles/:id" component={BundleRun} />
        <Route path="/skills" component={Skills} />
        <Route path="/plan" component={Plan} />
        <Route path="/line-changes" component={LineChanges} />
        <Route path="/huddle" component={Huddle} />
        <Route path="/actions" component={Actions} />
        <Route path="/a3" component={A3} />
        <Route path="/a3/:id" component={A3Edit} />
        <Route path="/s5" component={S5} />
        <Route path="/s5/:id" component={S5Edit} />
        <Route path="/settings"><Redirect to="~/settings#robot" /></Route>
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
