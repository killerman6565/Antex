import { BRAND_NAME } from "@/lib/brand";
import { HELP2 } from "@/lib/help2";
// The text behind the Help button. One entry per page; the key is "<module>:<page path>" with the path relative to the
// module (the same paths the menu uses). A page with no entry of its own shows its module's general entry.
// Plain language, written for the person on the floor. Change the text here; nothing else needs touching.
//
// An entry can have: a summary (what the page is for), sections (what is on the page and what each part does),
// fields (what needs to be filled in), steps (the order to do things in) and tips (good to know).

export type HelpEntry = {
  title: string;
  summary: string;
  sections?: { name: string; text: string }[];
  fields?: { name: string; text: string }[];
  steps?: string[];
  tips?: string[];
  /** What to look for on the page (the insight). */
  insight?: string[];
};

export const HELP: Record<string, HelpEntry> = {
  // ---------------------------------------------------------------- Home
  "home:*": {
    title: BRAND_NAME + " home",
    summary: "Each tile opens one of the " + BRAND_NAME + " apps. Use All apps in the menu at any time to come back here.",
    sections: [
      { name: "Fabric stores", text: "Rolls of fabric: receiving, stock, issuing to cutting, quarantine and stock takes." },
      { name: "Order management", text: "Each order from the purchase order to dispatch, with its critical path and the quality numbers." },
      { name: "Costing", text: "What a garment costs to make and what to quote." },
      { name: "Production robot", text: "The daily plan, hourly scores and the board for each line." },
    ],
    tips: ["The Back button at the top left goes up one level on any page.", "Administrators also see Settings and User management here."],
  },
  "home:/settings": {
    title: "Settings",
    summary: "The one place for everything the apps share, grouped by what you are setting up. Each fact is entered once here and every app reads it from here.",
    sections: [
      { name: "Customers", text: "The customer list, then Products per customer: garment type, fabric, yield, price and kanban levels." },
      { name: "Garments and fabrics", text: "Garment types with their SMV (minutes to make one), then the fabric list and prices." },
      { name: "Factory floor", text: "Lines, operators (with birthdays), machines, operations, skill levels, absence reasons and the robot's time slots." },
      { name: "Order process", text: "Critical path steps, late reasons, targets and order imports." },
      { name: "Quality", text: "What the quality dashboard measures and who owns each number, the reason codes, the tick-sheets and audit sheets, and the quality meeting agendas." },
      { name: "Costing and Fabric stores", text: "Their own groups: costing rates, and the stores layout and data export." },
    ],
    tips: ["Each tab says how it saves: either press Save on each card (the button flashes when there is something unsaved), or changes save when you leave a field.", "Customers and lines are only entered once, in Customer list and Lines. The other tabs read them from there.", "Hover over a field name for a short explanation of it."],
  },

  // ---------------------------------------------------------------- Fabric stores (MMS)
  "mms:*": {
    title: "Fabric stores (MMS)",
    summary: "Keeps track of every roll of fabric: what came in, where it is, and what was issued to cutting.",
    sections: [
      { name: "Receive", text: "Put new fabric on the system, from an expected delivery or an unexpected one." },
      { name: "Issuing", text: "Take fabric out to a cutting job, or put a returned balance back." },
      { name: "Stock", text: "See, search and correct every roll. Print labels." },
      { name: "Quarantine", text: "Fabric with a quality problem, kept apart until someone decides what to do with it." },
      { name: "Stock take", text: "Count a bin and compare it with the system." },
    ],
    tips: ["Every roll has a label with a QR code. Scanning it is the quickest and safest way to find a roll.", "A remnant is not a quality problem. It stays in stock with its remaining metres."],
  },
  "mms:/": {
    title: "Stores report",
    summary: "A summary of the stores: how much fabric you have, what is low and what needs attention.",
    tips: ["Red or amber items need action: fabric running low, or a count that does not match the system."],
  },
  "mms:/expected": {
    title: "Receive: expected deliveries",
    summary: "Where fabric comes in. Load the supplier's packing list before the truck arrives, then tick the rolls off as they are offloaded.",
    sections: [
      { name: "List of deliveries", text: "Every loaded packing list with its status: Expected, Received or Part received." },
      { name: "Load a packing list", text: "Download the template, fill in one row per roll, then upload it. If a row has a problem nothing is loaded and you are told which row." },
      { name: "Receive window", text: "Opens when you press Receive. Shows each roll on the list with a tick box so you can mark what actually arrived." },
    ],
    fields: [
      { name: "Tick box and metres per roll", text: "Untick a roll that did not arrive. Correct the metres if the roll is a different length from the list." },
      { name: "Storage location", text: "The bin or shelf, for example A-1-1. Use RECEIVING if it is not put away yet." },
      { name: "Receiving inspection", text: "Colour, width or weight, and packaging: Pass, Fail or Not checked. A Fail sends the rolls to Quarantine." },
      { name: "Sign off", text: "The security guard and the stores manager both sign." },
    ],
    steps: ["Load the packing list.", "When the truck arrives, press Receive on that delivery.", "Untick rolls that did not arrive and correct metres.", "Enter the storage location, do the inspection and sign off.", "Save. The roll labels are ready to print straight away."],
    tips: ["Nothing on the packing list? Use Receive unexpected delivery at the top.", "Missing and extra rolls are counted against the supplier on the scorecard.", "An administrator can delete a delivery that was loaded by mistake."],
  },
  "mms:/receive": {
    title: "Receive an unexpected delivery",
    summary: "For fabric that arrives without a packing list loaded. Each line is one lot: the lot number, how many rolls are in it and the total metres.",
    sections: [
      { name: "Delivery details", text: "Who it came from and who received it." },
      { name: "Lot lines", text: "One line per lot. A lot is a set of rolls from the same dye batch, so each shade has its own line." },
      { name: "Receiving inspection", text: "A quick check of colour, width or weight, and packaging. Optional, but a Fail sends the rolls straight to Quarantine." },
      { name: "Sign off and save", text: "Confirm, then print the labels and stick one on every roll." },
    ],
    fields: [
      { name: "Supplier", text: "Who delivered the fabric." },
      { name: "Delivery note and date", text: "The number on the supplier's delivery note, and the date it arrived." },
      { name: "Received by", text: "Your name." },
      { name: "Customer", text: "Whose fabric it is (for customer-supplied fabric) or the customer it is bought for." },
      { name: "Lot number", text: "The lot or batch number on the supplier's label, for example BN122779." },
      { name: "Rolls", text: "How many rolls are in that lot." },
      { name: "Total metres", text: "The metres for all the rolls in the lot together. They are shared equally between the rolls." },
      { name: "Storage location", text: "Where it is put. Use RECEIVING if it is not put away yet." },
    ],
    steps: ["Fill in the delivery details.", "Add a line for each lot.", "Do the inspection if you can.", "Sign off and press Confirm and save.", "Print the labels."],
    tips: ["If an inspection check is marked Fail the page warns you: the rolls will go to Quarantine so nobody cuts them by mistake.", "You can correct a single roll's length later in Stock.", "Entered something wrong? Ask an administrator to delete the receiving in the Receiving Register and enter it again."],
  },
  "mms:/jobs": {
    title: "Issue by job",
    summary: "Issue fabric to a cutting job and see what each job has used.",
    sections: [
      { name: "Job list", text: "Every cutting job with its order number, status and the metres issued and used." },
      { name: "New job", text: "Starts a job for an order. The order number is what links it to Order management." },
      { name: "Job window", text: "Shows the rolls issued to the job, the units required and what comes back." },
    ],
    fields: [
      { name: "Order number", text: "Type it exactly as it is in Order management so the two can be matched." },
      { name: "Units required", text: "How many garments are to be cut." },
      { name: "Rolls and metres issued", text: "Scan each roll, or pick it from the list, and enter the metres that leave the store." },
      { name: "Units actually cut", text: "Entered when the job is closed." },
    ],
    steps: ["Open or start the job.", "Scan each roll as it leaves the store.", "Enter the metres issued and press Issue.", "When cutting is done close the job and record what is returned and any remnants."],
    tips: ["Once fabric is issued, the order's Material check in Order management suggests Mark Material ready. It only suggests, someone has to press it.", "A closed job also suggests the Cutting date on the Critical Path."],
  },
  "mms:/issue": {
    title: "Issue or return a roll",
    summary: "Take metres off a roll when it goes to cutting, or put a returned balance back.",
    fields: [
      { name: "Roll", text: "Scan the label, or type the Roll ID and press Enter." },
      { name: "Metres", text: "How many metres leave the roll (for an issue), or the new balance left (for a return)." },
      { name: "Your name and the reason", text: "So there is a record of who took what and why." },
    ],
    steps: ["Scan the roll's label.", "Check the details on screen match the roll in your hands.", "Enter the metres, your name and the reason.", "Press Issue (or Return)."],
    tips: ["If the label is damaged or the scanner will not work, use Cannot scan the label?. You must give a reason and your name, and the issue is marked as confirmed by hand.", "Asking for more than one roll has? The app helps you pick the other rolls of the same lot."],
  },
  "mms:/stock": {
    title: "Stock",
    summary: "Every roll in the store. Search, filter, open a roll to see its history, correct it, add a photo or print its label.",
    sections: [
      { name: "Search and filters", text: "By Roll ID, fabric or lot number, and by location or status." },
      { name: "Roll list", text: "Each roll with its fabric, lot, metres left and storage location." },
      { name: "Roll window", text: "History of the roll, its details to edit, its photo and its label." },
    ],
    steps: ["Search for the roll.", "Open it to correct its details, add a photo (on a tablet it opens the camera) or move it.", "Use Print labels to print one or several labels."],
    tips: ["Storage location is the shelf or bin where the roll sits, for example A-1-1.", "Lot number identifies the shade. Rolls with the same lot number are the same shade."],
  },
  "mms:/bin-cards": {
    title: "Bin cards",
    summary: "What should be in each bin, the way a paper bin card would show it.",
    tips: ["Use it to check a bin against the system."],
  },
  "mms:/dye-lots": {
    title: "Lots",
    summary: "Fabric grouped by lot number, with a swatch photo for each lot as evidence if a supplier's shade is wrong.",
    tips: ["Rolls from different lots should not be mixed in one cutting job."],
  },
  "mms:/quarantine": {
    title: "Quarantine",
    summary: "Fabric with a quality defect, kept apart until someone decides what to do with it. Remnants do not come here: they stay in stock.",
    sections: [
      { name: "Flagged on receiving", text: "Rolls that failed the receiving inspection arrive here by themselves." },
      { name: "Quarantine list", text: "Every quarantined roll with the reason, the date it was put here and the decision, if any." },
    ],
    fields: [
      { name: "Reason", text: "Fabric flaw, shade variation, shortage or short roll, damaged in storage, inspection failed or other." },
      { name: "Decision", text: "Release it, use it, return it to the supplier or scrap it." },
    ],
    steps: ["Move a roll to quarantine from Stock, with the reason.", "Later, record the decision and a note.", "Released rolls go back to normal stock."],
  },
  "mms:/stocktake": {
    title: "Stock take",
    summary: "Count the rolls in a bin and compare the count with the system.",
    steps: ["Pick the bin or scan a roll.", "Enter the metres you measure.", "Differences are raised so someone can check them."],
  },
  "mms:/dispatch": {
    title: "eKanban",
    summary: "Customer fabric requests and replenishment signals, so the store knows what to prepare.",
  },
  "mms:/dashboard": {
    title: "Insights dashboard",
    summary: "Administrators only. Trends and totals for the stores.",
  },
  "mms:/scorecard": {
    title: "Supplier scorecard",
    summary: "Administrators only. How each supplier performs: missing rolls, extra rolls and metres that do not match the packing list.",
  },
  "mms:/history": {
    title: "History",
    summary: "Administrators only. Every receipt, issue, return and correction, with who did it and when.",
  },
  "mms:/pricing": {
    title: "Stores settings",
    summary: "Fabric prices, minimum stock levels, bins and the fabric list used by the stores.",
  },

  // ---------------------------------------------------------------- Order management (OM)
  "om:*": {
    title: "Order management",
    summary: "Follows each order from the customer's purchase order to dispatch, and warns early when a date is at risk.",
    sections: [
      { name: "Orders", text: "Add and edit orders." },
      { name: "Critical path", text: "The steps of an order with planned and actual dates, readiness checks and the paper job card results." },
      { name: "Quality", text: "The quality dashboard, the weekly quality meeting and the audits." },
      { name: "Forms", text: "Print the job card and lay sheet for any order." },
    ],
  },
  "om:/": {
    title: "Order dashboard",
    summary: "The orders that need attention today: late, at risk or waiting for something.",
  },
  "om:/orders": {
    title: "Orders",
    summary: "All orders. Add an order with the button at the top, open one to see its steps and readiness.",
    fields: [
      { name: "Customer", text: "Who the order is for." },
      { name: "Order No.", text: "The customer's purchase order number. Use the same number when you open the cutting job in the stores." },
      { name: "Style name and style code", text: "The garment as the customer calls it." },
      { name: "Colour", text: "The colour of the order." },
      { name: "Ordered Qty and Cut Qty", text: "How many were ordered, and how many have been cut." },
      { name: "Garment type", text: "Picks the garment from Settings so times and costs line up." },
      { name: "Production lines", text: "The line or lines that will sew it." },
      { name: "Priority and Status", text: "How urgent it is, and where it is now." },
      { name: "Required delivery date", text: "The date the customer wants it. If it will be late you are asked for a reason." },
    ],
    steps: ["Add the order with its customer, style, quantity and dates.", "Tick off material, cutting, trims and prep readiness as each is ready.", "The critical path shows the dates that follow from them."],
  },
  "om:/critical-path": {
    title: "Critical path",
    summary: "The steps of each order in order, with planned and actual dates, so you can see where it is slipping.",
    sections: [
      { name: "Order picker", text: "Choose the order to look at. Late and at-risk orders are marked." },
      { name: "Production readiness check", text: "Each item (material, cutting, prep, trims and so on) is Ready, Not ready or Not required. Cutting cannot be recorded until all are ready, unless a manager overrides." },
      { name: "Steps table", text: "Each step with its planned date and an actual date box. Type the date it really happened." },
      { name: "Quality for this order", text: "The checks for this order in one tap (tick-sheets, in-line, end-of-line, final inspection, packing). They are filled in with the order, and kept against it." },
      { name: "Forms for this order", text: "Print the job card or lay sheet, and type in the job card results." },
    ],
    steps: [
      "Check the readiness items. Where the stores have issued fabric, Material shows a yellow suggestion with a button.",
      "At Cutting, use the stores suggestion for the cutting date if it is right, or type the date.",
      "At Sewing start and Sewing end, the Production Robot suggests the dates it recorded. Press Use to accept.",
      "Near the end, before dispatch, press Job card results and type in the numbers from the paper job card, phase by phase.",
      "Enter the dispatched quantity and date at Dispatch.",
    ],
    tips: ["Yellow suggestions never write anything by themselves. Someone has to press the button.", "A step turns red when it is late.", "Job card results feed the Quality dashboard: rejects, reworks and time per phase."],
  },
  "om:/cutting-plan": {
    title: "Cutting plan",
    summary: "What to cut and when, so fabric and cutters are ready.",
  },
  "om:/capacity": {
    title: "Factory capacity view",
    summary: "How much work is planned against what the lines can do each week.",
  },
  "om:/pre-production": {
    title: "Pre-production",
    summary: "Samples and approvals that must be finished before bulk production starts.",
  },
  "om:/qms": {
    title: "Inspections and audits",
    summary: "Where the checks are done on the way from inbound fabric to dispatch, and where failures are followed up. Press a form to fill it in. Every check is one record, whichever form it is, and the results feed the quality dashboard.",
    sections: [
      { name: "Forms", text: "In-line check, end-of-line inspection, print and embroidery check, pressing and finishing check, final inspection (AQL), packing check (four signatures), and the tick-sheets (first-off, line start, pre-submission, pattern and marker, carton quantity)." },
      { name: "Audits", text: "An internal audit is a tick-sheet about whether a procedure is being followed. There is one for each area. Pick it from Tick-sheet or audit." },
      { name: "Non-conformances and actions", text: "The second tab. One register of every failure: reason code, quantity, what happens to the goods, owner, due date and days open." },
    ],
    fields: [
      { name: "Date, order number, line, inspector", text: "Type the order number or pick it: the customer and style fill in. The line and inspector are remembered for next time." },
      { name: "Pieces checked and defects", text: "For the tally forms: how many pieces were checked, then add each defect with its reason code, severity and quantity. The pass rate works itself out." },
      { name: "Lot size (final inspection)", text: "The sample size and the numbers of major and minor defects the lot may have are worked out from the lot size (ISO 2859-1, level II). The result follows the numbers." },
      { name: "Names (packing check)", text: "Packer, first checker, final checker and team leader. The same person cannot be named twice." },
      { name: "Result and what happens to the goods", text: "Pass, Fail or Hold. Failed goods are labelled and kept apart until somebody decides: rework, release with concession or reject." },
    ],
    tips: ["Press Print to get the same form on one A4 page, write on it and type it in later.", "Raise non-conformance on a failed record opens the register entry with the problem already written. Closing it needs a solution and a result.", "The reason codes, tick-sheets and audit sheets are set up in Settings, Quality.", "The same checks are one tap away on the Critical Path, under Quality for this order."],
  },
  "om:/qms/ncs": {
    title: "Non-conformances and actions",
    summary: "The one register of non-conformances and corrective actions. Open a line to fill in the five whys, the solution and the result.",
    tips: ["Closing needs a solution and a result.", "Days open stops counting when it is closed.", "A failed receiving inspection in the fabric stores, a failed fit or PPS, a DC reject and a failed inspection all end up here."],
  },
  "om:/quality/dashboard": {
    title: "Quality dashboard",
    summary: "The backbone of the quality system. It shows what " + BRAND_NAME + " is measured on for quality and who owns each number, so everyone knows. Below the scorecard are the graphs behind it.",
    sections: [
      { name: "Scorecard", text: "Every KPI grouped by owner, with the latest number, the target, where it started and what it is based on. The numbers are worked out from what the factory records." },
      { name: "Print scorecard", text: "Prints the scorecard with two empty columns beside every number. The first is for what went right or wrong, and why. The second is for what will be done: how to fix it if it went badly, how to keep it going or use it elsewhere if it went well, and what was learned." },
      { name: "Meeting agendas", text: "The agendas of the quality meetings in a pop-up. The meetings are held in person." },
      { name: "Cost of poor quality", text: "The rand value of what was scrapped, rejected at the DC and reworked in the last 30 days, with a hidden-cost multiple. The price, rework share and multiple can be changed." },
      { name: "Graphs", text: "Fit and PPS pass rates, DC rejects, orders in full, defects from audits, defects by reason code and rejects and reworks per phase. Each has a Start A3 button." },
    ],
    steps: ["Print the scorecard before the quality meeting.", "At the meeting each owner explains their own numbers and writes the cause and the action beside them.", "For a number that keeps going the wrong way, press A3 and take it through the A3 steps."],
    tips: ["Owners, targets and wording are set in Settings, Quality. Targets stay blank until there is a baseline.", "A KPI says no data source yet until the app has something to work it out from. Rejects and reworks come from Enter scores in the Production Robot.", "The A3 says the target is a starting point, so the team can confirm or change it."],
  },
  "om:/forms": {
    title: "Order forms",
    summary: "Print the factory's own paper forms for any order, with what the app already knows filled in: the job card and the cutting roll and lay record (lay sheet).",
    steps: ["Search for the order.", "Press Job card or Lay sheet.", "Print it. People fill in the rest by hand, exactly as before."],
    tips: ["The lay sheet lists the rolls to fetch from the store, with barcodes, once a fabric job exists for the order in the stores. Before that the roll rows are blank.", "The job card ticks the production lines and the trims the order needs. Trims are ticked only where the readiness check says Ready or Not ready.", "The same two buttons are on the Critical Path, at the Cutting step."],
  },
  "om:/quality": {
    title: "Quality records",
    summary: "Where the week's Fit approvals, PPS approvals, DC rejects and audit findings are recorded. A corrective action is raised for every failure.",
    steps: ["Pick the week.", "Record each approval or reject and why it failed.", "Add any audit findings (RBA reports and the like) with major or minor."],
    tips: ["These records feed the numbers on the quality dashboard.", "The meeting pack is the printed scorecard on the quality dashboard, not this page."],
  },
  "om:/orders/summary": { title: "Active order summary", summary: "One line for every order that is still open." },
  "om:/report/otif": { title: "OTIF report", summary: "On time, in full: how many orders were delivered on the promised date and complete." },
  "om:/scorecard": { title: "Supplier scorecard", summary: "How suppliers deliver against their promised dates." },
  "om:/history": { title: "Historical performance", summary: "Past orders and how they performed." },
  "om:/data": { title: "Data", summary: "The order data as a table, for checking or export." },

  // ---------------------------------------------------------------- Costing
  "costing:*": {
    title: "Costing proposals",
    summary: "Works out what a garment costs to make and what to quote, using the time study, fabric and your factory costs.",
  },
  "costing:/": { title: "Proposals", summary: "All the quotes you have worked out. Open one to review, change or print it." },
  "costing:/new": {
    title: "New proposal",
    summary: "Build a quote for a garment.",
    sections: [
      { name: "Garment and customer", text: "Who the quote is for and what is being made." },
      { name: "Time and labour", text: "The minutes to make one garment, from the time study, and what that costs." },
      { name: "Fabric and trims", text: "How much fabric one garment uses and what it costs." },
      { name: "Result", text: "Cost to make, price and margin." },
    ],
    steps: ["Choose the customer and the garment type. The minutes come from the time study.", "Check the fabric and trims.", "Review the cost and the margin, then save."],
    tips: ["Margin is the price the customer pays per garment (excluding VAT) minus the cost to make it.", "Accept proposal and create order puts the order into Order Management with the customer, style, colour, garment, quantity and due date already filled in, so nothing is typed twice. Its order number is Awaiting PO. When the PO arrives, open the order in Order Management and type the PO number over it. A proposal can only be accepted once."],
  },
  "costing:/capacity": {
    title: "Stock capacity",
    summary: "How many garments the fabric in stock can make, by garment.",
    tips: ["Darker red means less fabric cover."],
  },

  // ---------------------------------------------------------------- Production robot
  "robot:*": {
    title: "Production robot",
    summary: "Plans each day on the lines, takes the hourly scores and shows how the day is going against target.",
    sections: [
      { name: "Start your lines", text: "Roll call, balance the factory, set up each line." },
      { name: "Board", text: "The live board for the day." },
      { name: "Skills matrix and Takt times", text: "Who can do what, and how long each operation takes. The plan depends on both." },
      { name: "A3, Actions and 5S", text: "Problem solving and housekeeping." },
    ],
    tips: ["A normal morning: Start your lines, then Board all day.", "The skills matrix and time studies sit behind the line balance, so keep them current."],
  },
  "robot:/": {
    title: "Board",
    summary: "The live board: each line's target, what has been made so far and whether it is on track.",
    steps: ["Press Enter scores at each hourly check.", "Type the units made in that hour for each line.", "The colours show how each line is doing against target."],
  },
  "robot:/entry": {
    title: "Enter scores",
    summary: "Type in what each line made this hour.",
    fields: [
      { name: "Units made", text: "The number of garments the line finished in the hour." },
      { name: "Why?", text: "When you leave a box and the hour is below the green line, a window asks why. Tap the main reason (machine breakdown, waiting for work and so on). If the target itself is wrong, pick Target or SMV too high. The reason stays under the hour in an amber box until you fill it in, and you can change it any time. The reasons are shown again at End of shift, and a line that keeps missing its target is listed on the dashboard under Targets worth checking." },
      { name: "End of shift", text: "Under each line a button shows whether its End of shift is done. Lost minutes, rejects and reworks are entered there, once." },
    ],
  },
  "robot:/end-of-shift": {
    title: "End of shift",
    summary: "For each line: where the time went and how the quality check came out. This is what turns the hourly scores into reasons.",
    steps: ["Pick the date and the line.", "Lost time: for each reason, the minutes lost and how many operators it affected (blank means the whole line). The reasons given on Enter scores are shown beside the rows.", "Quality: units checked, rejected and reworked. If any were defective, say what was wrong with them.", "Save. It moves on to the next line that is still to do."],
    fields: [
      { name: "OEE", text: "(Output - rejects - reworks) x SMV, divided by the minutes people were at work. The same as efficiency x quality." },
      { name: "Quality", text: "Good units divided by total output. Good units are the output less rejects and reworks." },
      { name: "Reject rate and rework rate", text: "Rejects divided by total output, and reworks divided by total output." },
      { name: "Gross efficiency", text: "Units x SMV divided by the minutes people were at work." },
      { name: "Availability and performance", text: "Availability is the share of minutes at work not lost to recorded stoppages. Performance is the minutes earned divided by the minutes not lost." },
    ],
    tips: ["Rejects and reworks entered here also feed the QMS reject and rework rates, so they are typed once.", "The Dashboard shows OEE, the top lost-time drivers and the top quality issues from these records.", "The reasons, defect types and OEE target are in Settings, Production robot."],
  },
  "robot:/dashboard": {
    title: "Dashboard",
    summary: "How the lines have done over the days and weeks.",
    fields: [
      { name: "OEE", text: "(Output - rejects - reworks) x SMV, divided by the minutes people were at work. The same as efficiency x quality." },
      { name: "Quality", text: "Good units divided by total output. Reject rate is rejects divided by total output; rework rate is reworks divided by total output." },
      { name: "Efficiency on standard", text: "Units x SMV divided by the minutes at work, less lost time the line could not control." },
    ],
  },
  "robot:/huddle": {
    title: "Huddle",
    summary: "A one-page summary for the daily team meeting: yesterday, today's targets, quality and what is in the way. Quality is part of the same meeting, not a separate one.",
    sections: [
      { name: "Rejects and reworks yesterday", text: "What this line scrapped and repaired yesterday, from End of shift." },
      { name: "Daily quality log", text: "One line per issue: what happened, the reason code, one action and its owner. An issue that comes back within a week is flagged as a repeat. The weekly quality review tallies these to choose the defect of the week." },
    ],
  },
  "robot:/plan": { title: "Order plan", summary: "Plans which orders go on which line and when, using the time study and the lines' capacity." },
  "robot:/morning": {
    title: "Start your lines",
    summary: "Walks you through the morning in order: plan, roll call, balance the factory, set up each line.",
    steps: ["Check who is in.", "Choose what each line makes. If a garment has no operation breakdown yet, type its SMV.", "Press Work out who goes where, change anyone with the Move list, then place them.", "Look at each line's balance chart, then save to set today's targets."],
    tips: ["The target for a line comes from the people on it: their skill level on each operation sets how fast they work, and the slowest operation sets the pace.", "Nobody needs a home line."],
  },
  "robot:/line-balance": {
    title: "Line balance",
    summary: "A place to try balances out for training. It uses the real garments, times, operators and skills, but changes nothing in the factory.",
    steps: ["Choose a garment, or type an SMV.", "Choose the people, or press Pick the best people.", "Press Balance automatically, then add or move people on each operation and watch the bar chart.", "Switch to Stages if there are fewer people than operations."],
    tips: ["Nothing here is saved to the board or today's plan.", "Save scenario keeps a balance on this device so you can compare options."],
  },
  "robot:/setup": {
    title: "Line setup",
    summary: "Set up one line for the day: the order, the people on it and the target.",
    fields: [
      { name: "Order", text: "The order the line is sewing today." },
      { name: "People", text: "Who is on the line. Only people marked in at roll call are offered." },
      { name: "Target", text: "How many garments the line should make each hour." },
    ],
    tips: ["Print hourly sheet gives you the paper hourly sheet for this line and day, with the style, operators and the target for each hour filled in."],
  },
  "robot:/rollcall": { title: "Roll call", summary: "Mark who is in, absent or late, and why. The plan uses only the people who are in." },
  "robot:/factory": { title: "Factory balance", summary: "Spreads the people who are in across all the lines so the work is balanced, using each person's skills." },
  "robot:/balance": { title: "Line balance", summary: "Shows which person does which operation on a line, and where the bottleneck is." },
  "robot:/skills": {
    title: "Skills matrix",
    summary: "Who can do which operation, and how well (level 1 to 4). The balance only gives a person an operation they have a level for.",
    tips: ["Keep it honest: a level that is too high makes the plan look better than the day will be."],
  },
  "robot:/takt": {
    title: "Takt times",
    summary: "The operations of each garment and the time each takes, from the time study. These give the garment's SMV.",
    tips: ["A green Factory study badge means the times are from the factory's own measurement.", "Up to 10 timed cycles per operation are kept."],
  },
  "robot:/actions": { title: "Actions and ideas", summary: "A list of improvements, who owns each and when it is due." },
  "robot:/a3": { title: "A3 reports", summary: "A one-page problem-solving report for a recurring problem: what, why, what we will do." },
  "robot:/s5": { title: "5S audit", summary: "A tidiness and organisation audit of an area, with a score and actions." },
  "robot:/history": { title: "History", summary: "Past days' scores and targets." },
};

// Looks up the entry for a page: the page itself, then the pages above it, then the module's general entry.
// The pages added in the ERP build and the older pages that had no entry (lib/help2.ts) join the same table.
Object.assign(HELP, Object.fromEntries(Object.entries(HELP2).filter(([k]) => !(k in HELP))));

// Every module that opens on a dashboard says so on its first page's help.
const DASH_TIP = "The dashboard at the top of this page shows the numbers that matter with the change on last week, a chart that shows the trend, and what needs attention. Press Hide to close it; it stays closed on this device.";
for (const m of ["om", "sales", "styles", "purchasing", "mms", "trims", "cutting", "quality", "maintenance", "fg", "finance", "people"]) { const e = HELP[m + ":/"]; if (e && !(e.tips || []).includes(DASH_TIP)) e.tips = [...(e.tips || []), DASH_TIP]; }

export function helpFor(moduleKey: string, location: string): HelpEntry | null {
  const clean = location.split("?")[0].replace(/\/+$/, "") || "/";
  const parts = clean.split("/").filter(Boolean);
  for (let n = parts.length; n >= 1; n--) {
    const upto = parts.slice(0, n);
    const hit = HELP[moduleKey + ":/" + upto.join("/")];
    if (hit) return hit;
    // a page for one record (/orders/12) uses the entry written for /orders/:id
    if (n >= 2) { const generic = HELP[moduleKey + ":/" + [...upto.slice(0, -1), ":id"].join("/")]; if (generic) return generic; }
  }
  // a module whose pages are all one record (reports:/:id)
  if (parts.length === 1) { const only = HELP[moduleKey + ":/:id"]; if (only && !HELP[moduleKey + ":/" + parts[0]]) return only; }
  if (clean === "/" && HELP[moduleKey + ":/"]) return HELP[moduleKey + ":/"];
  return HELP[moduleKey + ":*"] || null;
}
