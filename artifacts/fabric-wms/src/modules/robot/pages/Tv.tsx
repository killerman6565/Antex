import Board from "@/modules/robot/pages/Board";

// Full-screen board for the factory-floor TV, outside the sidebar layout.
// Open it as /robot/tv?key=SECRET. The key is the ROBOT_TV_KEY secret on the server.
export default function Tv() {
  const key = new URLSearchParams(window.location.search).get("key") || undefined;
  return <Board tv tvKey={key} />;
}
