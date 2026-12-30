// All the help the app shows, in one place. Written for a clerk or an operator: short steps, plain words, no jargon.
// Keyed by the first part of the page address ("orders", "orders/new", ...). helpFor() takes the longest key that matches.
export type PageHelp = { title: string; steps: string[]; tip?: string };

export const HELP: Record<string, PageHelp> = {
  "": { title: "Overview", steps: ["Look at the coloured tiles: green is on track, amber is at risk, red is late.", "Tap a tile to open the order or department behind it.", "Check the numbers at the top once at the start of the shift and again before you go home."] },
  orders: { title: "Orders", steps: ["Find an order by its number, the customer's PO or the customer's name.", "Tap an order to see its lines, jobs and history.", "Use the department buttons to see only one department's orders.", "Tap New order to add one."], tip: "Red means the order will be late. Open it to see which step is behind." },
  "orders/new": { title: "New order", steps: ["Pick the customer. Their last order can be repeated with one tap.", "Type the product code or name, then the metres. Press Enter to add the next line.", "Set the due date and check the lines.", "Save. The order goes to the right department by itself."], tip: "An order should take under two minutes." },
  inbox: { title: "Order inbox", steps: ["Every order request sent to Antex lands here, so none is lost.", "Open a request and check the draft order the system made from it.", "Tap Make order to confirm it, or Dismiss if it is not an order.", "Anything waiting more than a day is shown in red."] },
  planning: { title: "Planning", steps: ["Pick a department. Each tile is a job on a machine.", "Drag a tile to move it. Dotted tiles are a draft that has not been approved.", "Hover over or tap a tile to see the customer, metres, product and predicted finish.", "Press Approve to send the draft to the tablets."] },
  tablet: { title: "Tablet", steps: ["Enter your clock number and PIN.", "Pick the machine and press Start on the job shown.", "Press a big coloured button when the machine stops, and choose the reason. Press Restart when it runs again.", "Record rejects and metres made when asked."] },
  tv: { title: "Floor screen", steps: ["This screen is for the wall. It updates by itself.", "Green is on target, amber is close, red needs help.", "Tap a department to see only that one."] },
  packing: { title: "Packing", steps: ["Pick the job you are packing.", "Put the roll or spool on the scale and read the weight.", "Check the metres on screen, then press Print label.", "Stick the label on the pack. Every label has its own barcode."], tip: "If the weight looks wrong the screen warns you before the label prints." },
  stock: { title: "Finished stock", steps: ["See what is packed and waiting, by customer or product.", "Search by label, order or product.", "Tap a customer to see their boxes, metres and value."] },
  materials: { title: "Raw materials", steps: ["Each row is a yarn, spandex, rubber or thread with kilograms on hand and kilograms promised to jobs.", "Receive stock when a delivery arrives: choose the material, the lot and the kilograms, then print the lot label.", "Issue stock to a job when it leaves the store.", "A reorder note appears when stock falls below the minimum."] },
  dispatch: { title: "Dispatch", steps: ["Start a delivery note and pick the customer.", "Scan each packed unit onto it, or tick them from the list.", "Add the courier and waybill, then confirm.", "Anything on quality hold cannot be dispatched."] },
  reports: { title: "Reports", steps: ["Choose a report tab: uptime, lost time, rejects, overproduction and so on.", "Change the dates at the top to look at another week.", "Use Download to get the table as a spreadsheet."] },
  masters: { title: "Settings", steps: ["These lists run the whole system: products, machines, departments, people, customers.", "Change a list only if you are an administrator.", "Every table can be downloaded from the Admin tab."], tip: "Numbers marked est. are estimates. Confirm them on site." },
  quality: { title: "Quality", steps: ["Holds stop a unit, lot or job from moving until someone releases it.", "Raise a hold when something looks wrong and say why.", "Release it only after it has been checked, and write what was done.", "Record checks and non-conformances so the same fault is not repeated."] },
  trace: { title: "Trace", steps: ["Scan or type a label, lot, job or order number.", "The page shows where it came from and where it went: yarn lot, job, machine, pack, customer.", "Use this when a customer reports a fault."] },
  care: { title: "Care and calls", steps: ["Log a breakdown or a planned service against a machine.", "Calls for help show here until someone answers.", "Close a call when the problem is fixed and say what was done."] },
  purchasing: { title: "Purchasing", steps: ["Low stock shows up as a suggested order.", "Make a purchase order for a supplier and add the lines.", "When the goods arrive, receive them in Raw materials."] },
  costing: { title: "Costing", steps: ["Pick an order or product to see what it cost.", "Lost time is costed at the minute rate.", "Compare the quoted cost with the real cost."], tip: "The minute rate is an estimate until Antex confirms it." },
  shift: { title: "Shift report and huddle", steps: ["Pick your department and the day. The numbers fill in by themselves.", "Write a short note: what went wrong, what the next shift must know.", "Type your name and press Sign off. The report is saved and cannot be changed.", "Advanced: the Huddle tab is the board for the 10-minute stand-up, with action items and owners."] },
  people: { title: "People", steps: ["Find a person by name or clock number.", "Reset a forgotten PIN: the person sets a new one the next time they log in on a tablet.", "Advanced: mark who is in today, set skills by machine group and plan the shift roster."] },
  admin: { title: "Backups and history", steps: ["A backup runs every night. Press Back up now to make one yourself.", "Download a copy and keep it somewhere safe that is not this server.", "The history list shows who did what and when."] },
};

export function helpFor(path: string): PageHelp {
  const p = path.replace(/^\/+|\/+$/g, "");
  const parts = p.split("/");
  for (let n = Math.min(parts.length, 2); n >= 0; n--) { const k = parts.slice(0, n).join("/"); if (k in HELP) return HELP[k]; }
  return { title: "Help", steps: ["Use the menu at the top to move between pages.", "Press Ctrl and K to find an order, product, machine or person."] };
}

export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: "Beam", meaning: "A large spool that holds many warp threads side by side, wound ready to go on a loom or knitting machine." },
  { term: "Warp", meaning: "The threads that run the length of the fabric or tape." },
  { term: "Weft", meaning: "The thread that crosses the warp from side to side to hold it together." },
  { term: "Pick", meaning: "One pass of weft across the width. More picks per centimetre means a tighter weave." },
  { term: "End", meaning: "One single warp thread. A tape of 120 ends has 120 threads running down it." },
  { term: "Heads", meaning: "The separate stations on one machine. Each head makes one tape at the same time." },
  { term: "Lane", meaning: "The place of one head on a machine. Lane 3 is the third head." },
  { term: "Tare", meaning: "The weight of the empty spool, core or box. It is taken off the scale reading." },
  { term: "Gross", meaning: "The full weight on the scale: the product plus the tare." },
  { term: "Net", meaning: "The weight of the product alone: gross minus tare." },
  { term: "Piece weight", meaning: "Grams per metre. It is used to check the metres on a roll against its weight." },
  { term: "Dye lot", meaning: "One batch of yarn dyed together. Colour can differ slightly between lots, so keep one lot to a job." },
  { term: "Uptime", meaning: "The share of planned time a machine was actually running. The target is set in Settings, Targets." },
  { term: "Hold", meaning: "A stop put on a unit, lot or job until quality releases it." },
  { term: "PO", meaning: "Purchase order: the customer's own order number." },
];
