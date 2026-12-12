import { createRoot } from "react-dom/client";
import App from "./App";
import "./lib/auth-fetch";
import "./index.css";
import { reloadOnce } from "./components/error-boundary";
import { applyScale, getScale } from "./lib/displaySize";

// The screen size this device chose (top bar, magnifier), applied before anything is drawn so there is no jump.
applyScale(getScale());

createRoot(document.getElementById("root")!).render(<App />);

// A lazy page whose file changed on the server (a new publish while the page was open): reload once instead of a blank screen.
window.addEventListener("vite:preloadError", (e) => {
  e.preventDefault();
  reloadOnce();
});

// A service worker that caches nothing: browsers only offer to install a site that has one.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + "sw.js").catch(() => undefined);
  });
}
