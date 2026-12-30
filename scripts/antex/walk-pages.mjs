// Every main page at 1400, 1024 and 390 px: no sideways scroll, nothing to press under 40 px, no text under 12 px, no more than 20 cards
// in a list on a phone before "Show more", no errors. Needs the web app and a throwaway API with sample data: WEB=http://127.0.0.1:5191 node scripts/antex/walk-pages.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../package.json", import.meta.url))("playwright");
const WEB = process.env.WEB || "http://127.0.0.1:5191";
const PAGES = (process.env.PAGES || "/ /dash/management /morning /dash/orders /orders /orders?status=late /inbox /orders/new /planning /dash/planning /dash/floor /care /care/calls /quality /dash/quality /packing /dispatch /stock /materials /purchasing /dash/stock /reports /reports/uptime /reports/rejects /reports/waste /reports/lost-time /reports/output /costing /dash/money /dash/performance /people /dash/people /shift /settings /masters/products /masters/machines /masters/ready /trace /history").split(" ");
const SIZES = (process.env.SIZES || "1400,1024,390").split(",").map(Number);
const browser = await chromium.launch(); const found = new Map(); let pagesWithFaults = 0;
for (const mode of (process.env.MODES || "basic,advanced").split(",")) for (const w of SIZES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: w < 500 ? 844 : 800 }, hasTouch: w < 1100 });
  await ctx.addInitScript((m) => localStorage.setItem("ax.mode", m), mode);
  const page = await ctx.newPage(); let errors = [];
  page.on("pageerror", (e) => errors.push("page error " + String(e).slice(0, 120)));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(r.status() + " " + r.url().replace(WEB, "").slice(0, 100)); });
  for (const path of PAGES) {
    errors = [];
    await page.goto(WEB + path, { waitUntil: "networkidle" }).catch((e) => errors.push("did not load " + String(e).slice(0, 80)));
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => {
      const shown = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && !e.closest("[aria-hidden=true], .sr-only, nav"); };
      const root = document.querySelector("main") || document.body;
      // a link inside a sentence is text, not a button: only things drawn as controls are measured
      const press = [...root.querySelectorAll("button, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), summary, a")].filter((e) => shown(e) && !e.classList.contains("tap-small") && (e.tagName !== "A" || /border|bg-/.test(e.className))); // tap-small has its own larger hit area
      const low = press.filter((e) => e.getBoundingClientRect().height < 39.5).map((e) => e.tagName.toLowerCase() + " \"" + (e.innerText || e.getAttribute("aria-label") || e.getAttribute("placeholder") || "").trim().slice(0, 30) + "\" " + Math.round(e.getBoundingClientRect().height));
      const small = [...root.querySelectorAll("*")].filter((e) => shown(e) && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())).map((e) => ({ e, px: parseFloat(getComputedStyle(e).fontSize) * (e.ownerSVGElement && e.ownerSVGElement.viewBox.baseVal && e.ownerSVGElement.viewBox.baseVal.width ? e.ownerSVGElement.getBoundingClientRect().width / e.ownerSVGElement.viewBox.baseVal.width : 1) })).filter((x) => x.px < 11.5).map((x) => "\"" + x.e.textContent.trim().slice(0, 20) + "\" " + x.px.toFixed(1));
      const long = [...root.querySelectorAll("table.cards > tbody, ul.grid")].map((l) => [...l.children].filter((c) => c.getBoundingClientRect().height > 0).length).filter((n) => n > 20);
      return { wide: document.documentElement.scrollWidth - window.innerWidth, long, low: [...new Set(low)], small: [...new Set(small)] };
    });
    const faults = [...errors];
    if (seen.wide > 2) faults.push("scrolls sideways by " + seen.wide + " px");
    if (w < 500 && seen.long.length) faults.push("a list shows " + Math.max(...seen.long) + " cards at once");
    if (w < 1100 && seen.low.length) faults.push(seen.low.length + " under 40 px: " + seen.low.slice(0, 4).join(", "));
    if (seen.small.length) faults.push(seen.small.length + " text under 12 px: " + seen.small.slice(0, 4).join(", "));
    if (faults.length) { pagesWithFaults++; const key = path + " | " + faults.join(" | "); if (!found.has(key)) found.set(key, []); found.get(key).push(mode[0] + w); }
  }
  await ctx.close();
}
await browser.close();
for (const [k, where] of found) console.log("FAIL " + where.join(",") + " " + k);
console.log(pagesWithFaults ? pagesWithFaults + " page views with something to fix" : "ok   " + PAGES.length + " pages at " + SIZES.join(", ") + " px, basic and advanced");
process.exit(pagesWithFaults ? 1 : 0);
