import { Switch, Route } from "wouter";
import { Layout } from "@/components/layout";
import NotFound from "@/pages/not-found";
import Inbox from "@/modules/calls/pages/Inbox";
import Actions from "@/modules/calls/pages/Actions";
import Report from "@/modules/calls/pages/Report";
import Types from "@/modules/calls/pages/Types";

// Calls: the one place where "something is wrong here, someone else must act" is raised, answered and measured.
export default function CallsModule() {
  return (
    <Layout moduleKey="calls">
      <Switch>
        <Route path="/" component={Inbox} />
        <Route path="/actions" component={Actions} />
        <Route path="/report" component={Report} />
        <Route path="/types" component={Types} />
        <Route component={NotFound} />
      </Switch>
    </Layout>
  );
}
