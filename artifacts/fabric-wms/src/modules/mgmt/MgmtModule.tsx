import { Switch, Route } from "wouter";
import Utilities from "@/modules/mgmt/pages/Utilities";
import UtilityCapture from "@/modules/mgmt/pages/UtilityCapture";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Health from "@/modules/mgmt/pages/Health";
import TodayPage from "@/modules/mgmt/pages/Today";
import Risk from "@/modules/mgmt/pages/Risk";
import Review from "@/modules/mgmt/pages/Review";
import AssistantPage from "@/modules/assistant/AssistantPage";
import Thresholds from "@/modules/mgmt/pages/Thresholds";

export default function MgmtModule() {
  return (
    <Layout moduleKey="mgmt">
      <Switch>
        <Route path="/" component={Health} />
        <Route path="/today" component={TodayPage} />
        <Route path="/risk" component={Risk} />
        <Route path="/review" component={Review} />
        <Route path="/thresholds" component={Thresholds} />
        <Route path="/assistant" component={AssistantPage} />
        <Route path="/utilities" component={Utilities} />
        <Route path="/utilities/capture" component={UtilityCapture} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
