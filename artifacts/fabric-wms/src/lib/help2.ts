import type { HelpEntry } from "@/lib/help";

// Help for the pages added in the ERP build (Management, Styles, Sales, Purchasing, Trims, Cutting, Quality, Product stock, Invoicing, Reports, Maintenance, People) and the pages of
// the older modules that had none. Same format as lib/help.ts. "insight" is what to look for on the page. A check script (scripts/check-help.mjs) fails when a page has no entry.
export const HELP2: Record<string, HelpEntry> = {
  // ---------------------------------------------------------------- Management
  "mgmt:*": {
    title: "Management",
    summary: "How the whole factory is doing on one page, then the pages behind each number. Everything here is read from the other apps; nothing is typed in except the thresholds.",
    sections: [{ name: "Health check", text: "Twelve areas, each with a colour, a headline, a 13 week trend and the exceptions to look at." }, { name: "Today by role", text: "What each job should look at first." }, { name: "Jobs at risk", text: "Jobs predicted to miss their delivery date, and why." }, { name: "Weekly review", text: "A one page pack for the weekly meeting." }, { name: "Thresholds", text: "Where amber and red start for each measure." }],
  },
  "mgmt:/": {
    title: "Health check",
    summary: "One card per area of the business (sales, styles, purchasing, materials, trims, cutting, production, quality, maintenance, finished goods, despatch, finance). Each card has a colour, a headline number, a trend over 13 weeks and the worst exceptions, each linking to the order or page that needs attention.",
    sections: [{ name: "Colour", text: "Green is inside the target, amber is close, red is outside. The colours come from the Thresholds page, so a number is red only because a limit you set says so." }, { name: "Trend line", text: "13 weeks, oldest on the left. A line going up is good for some measures and bad for others; the card says which." }, { name: "Exceptions", text: "The three worst items. Click one to go straight to it." }],
    steps: ["Look at the red and amber cards first.", "Click an exception to open the order, bill or machine behind it.", "If a colour looks wrong for your factory, change its limits on the Thresholds page."],
    insight: ["A card that stays amber for weeks is a problem nobody owns: give it an owner.", "A trend that turns down before the colour changes is the early warning.", "A card with no colour has no threshold yet."],
  },
  "mgmt:/today": {
    title: "Today by role",
    summary: "Pick a role to see what that job should look at first this morning, as numbers that link straight to the work.",
    steps: ["Choose a role at the top.", "Click a tile to open the list behind it, already filtered."],
    tips: ["Your choice is remembered on this device."],
    insight: ["Red tiles are things already late. Amber tiles are things about to be."],
  },
  "mgmt:/risk": {
    title: "Jobs at risk (management view)",
    summary: "Open jobs whose predicted finish is after the delivery date, or close to it, worst first, with the cause and who should act.",
    sections: [{ name: "Cause", text: "Fabric late, trims late, steps before sewing running past the date, not enough line capacity, line running below plan, or quality rework. The cause decides who should act." }, { name: "Method and confidence", text: "How the date was predicted (the line's own recent pace, the plan, or the delivery date alone) and how sure the system is." }],
    insight: ["Many jobs with the same cause means a process problem, not a job problem.", "A job that moves from at risk to late over several days is a decision waiting to be made."],
  },
  "mgmt:/review": {
    title: "Weekly review",
    summary: "The pack for the weekly meeting: each area's number this week against last week, the jobs at risk, and what changed. Print it or open it on the meeting screen.",
    steps: ["Pick the week.", "Go through the red areas first.", "Print or save as PDF for the minutes."],
  },
  "mgmt:/thresholds": {
    title: "Thresholds",
    summary: "Where amber and red start for each measure on the health check. A measure where higher is better turns amber and red as it falls; one where lower is better turns amber and red as it rises.",
    fields: [{ name: "Amber", text: "The first warning level." }, { name: "Red", text: "The level that needs action." }, { name: "Direction", text: "Whether a higher number is better or worse." }],
    tips: ["Red must be beyond amber in the direction that is worse.", "Change one at a time and look at the health check after."],
  },

  // ---------------------------------------------------------------- Styles
  "styles:*": {
    title: "Styles",
    summary: "The product catalogue: every garment style with its colours, sizes, bill of materials, measurements, samples and jobs. Orders, costing, purchasing and cutting all read from here.",
  },
  "styles:/": {
    title: "Styles list",
    summary: "All styles with customer, status, season and SMV (the standard minutes to sew one garment). Open a style to see everything about it.",
    steps: ["Search or filter by customer, season or status.", "Click a style to open it.", "Use New style to add one."],
    insight: ["A style with no bill of materials cannot be costed or bought for.", "A style with no SMV cannot be planned on a line."],
  },
  "styles:/s/:id": {
    title: "A style",
    summary: "Everything about one style on tabs: details, colours and sizes, bill of materials, measurements, samples and the jobs made from it. Hover over a field name for what it means.",
    sections: [{ name: "Details", text: "Customer, garment type, season, SMV, royalty, status and notes." }, { name: "Colours and sizes", text: "The colourways and the size scale the style is made in." }, { name: "Bill of materials", text: "Every fabric and trim the garment needs, with consumption, wastage and cost. This drives costing, purchasing and what stores issues." }, { name: "Measurements", text: "The points of measure and the tolerance for each size. The quality checks read these." }, { name: "Samples", text: "Sample requests and their approval dates." }, { name: "Jobs", text: "Every production order made from this style." }],
    steps: ["Fill the details first, then colours and sizes.", "Build the bill of materials, with the unit cost of each line.", "Add the measurements.", "Request and approve the samples."],
    tips: ["Print the tech pack from the button at the top.", "Changing the bill of materials changes the requirements of open jobs."],
    insight: ["The cost shown on the bill of materials is what after-costing compares the real spend against."],
  },
  "styles:/range": {
    title: "Range plan",
    summary: "Plan the range for a season: how many styles in each category for each customer, against how many are developed so far.",
    steps: ["Pick the season.", "Set the target number of styles per category.", "See which targets are filled by styles that exist."],
    insight: ["A category with many styles and few orders is range you carry for no return."],
  },
  "styles:/organisation": {
    title: "Seasons, divisions and sizes",
    summary: "The lists the styles pick from: seasons, divisions, departments, categories and size scales. Add one here and it appears everywhere.",
    tips: ["Rename rather than delete: old styles keep pointing at the old name."],
  },

  // ---------------------------------------------------------------- Sales
  "sales:*": {
    title: "Sales",
    summary: "The order book, sales orders by product (colour and size), customers, enquiries and proposals, and price lists.",
  },
  "sales:/": {
    title: "Order book",
    summary: "Every open order by customer with what is ordered, shipped and still to ship, and the value of the balance.",
    insight: ["A customer with a large balance and old dates is a delivery risk.", "Value only shows where a price is set on the order or the price list."],
  },
  "sales:/orders": {
    title: "Sales orders",
    summary: "Orders by colour and size (SKU), as customers place them. Each can be allocated to stock and linked to a production job.",
    steps: ["Add an order, or import a customer file (their own codes are matched to ours).", "Allocate stock to it from Product stock.", "Link it to a job if it needs making."],
    insight: ["Orders with no job and no stock are the ones nobody is working on yet."],
  },
  "sales:/orders/:id": {
    title: "A sales order",
    summary: "The lines of one order by colour and size with quantity ordered, allocated, shipped and invoiced.",
    sections: [{ name: "Lines", text: "One per colour and size. Price per unit comes from the order or the customer's price list." }, { name: "Status", text: "Open, part shipped, shipped, closed or cancelled." }],
  },
  "sales:/customers": {
    title: "Customers",
    summary: "Who we make for: payment terms, VAT treatment, currency, ship-to addresses and what is open. The same list is used by Order Management, Costing and Invoicing.",
    tips: ["Payment terms here set the due date on invoices.", "Switch a customer off rather than deleting."],
  },
  "sales:/codes": {
    title: "Customer codes",
    summary: "A customer's own code for each of our products (their SKU or article number), so their order files can be read without retyping.",
    steps: ["Pick the customer.", "Match each of their codes to our style, colour and size.", "Import their next order file."],
  },
  "people:/where": { title: "Where the minutes went", summary: "Every paid minute in one bucket: producing at standard, lost outside the line's control, absent, on leave, in training, or unaccounted.", insight: ["Unaccounted is the number to shrink: it is time people were at work that nobody can explain.", "A growing absent or training share points to a staffing or planning problem, not an efficiency one."] },
  "people:/critical": { title: "Critical skills cover", summary: "Operations that fewer than two people can run on their own, with the ones open jobs need first.", steps: ["Look at the red rows first: nobody can run them.", "Press Plan training to teach someone."], insight: ["One name on a row is one day off away from a stopped line."] },
  "people:/training": { title: "Training plan", summary: "The skills the next four weeks of work need against who has them. Add a suggestion to the plan, and when the person is ready press Done with the level they reached: the skills matrix is updated.", tips: ["People already learning an operation, or running the same machine, are suggested first."] },
  "people:/induction": { title: "Induction and probation", summary: "A checklist for each new starter with review dates up to the end of probation. Tick each step when it is done.", tips: ["The steps and their days come from one template that an administrator can change."] },
  "people:/bonus": { title: "Team bonus", summary: "An optional calculator by line and week from efficiency on standard minutes. It is off unless switched on in Settings, Business rules, People, and it only calculates: nothing is paid or exported." },
  "daily:/safety": { title: "Safety", summary: "Incidents and near misses: report one, investigate it with a root cause and an action, close it. Days since the last incident show on the site board.", steps: ["Report from here or from any station tablet.", "Press Investigate, write the root cause and the action, give it an owner and a date.", "The action goes on the improvement register."], insight: ["Near misses are free lessons. More reports is a good sign, not a bad one."] },
  "daily:/needles": { title: "Needle and blade control", summary: "Needles and blades issued and how they came back. A broken needle with a piece missing opens a near miss and raises a call so the garments are checked.", tips: ["Keep it only if a customer requires it."] },
  "mgmt:/utilities": { title: "Utilities, waste and carbon", summary: "Usage and cost by month for each utility against the same month last year, per unit made, by area, and a simple carbon figure from the utilities only.", insight: ["The carbon figure covers utilities only: no suppliers, transport or products.", "Until the factors are checked against a published figure the carbon number is flagged and should not be quoted."] },
  "mgmt:/utilities/capture": { title: "Enter readings and waste", summary: "Add a meter, enter a reading or a month's usage from the bill, enter waste by stream, and check the carbon factors.", steps: ["Add a meter once.", "Each month enter the reading, or the usage and cost from the bill.", "If a meter was replaced, tick Meter replaced."] },
  "planning:/chain": { title: "Job flow", summary: "Every job not yet delivered, in the stage it is really in: not ordered, waiting for fabric or trims, ready to cut, cutting, waiting for a line, sewing, finishing, ready to ship, shipped. The colour shows how long it has been there against the time that stage is allowed. The board and the critical path are one record: what people do on the floor moves the card and dates the step, and moving a card dates the steps it passes.", steps: ["Look at the red cards first: they have been in their stage longer than allowed.", "When a stage's work is finished, press Done on the card (or drag it to the next column). It asks only for what the critical path needs: a date, how an approval ended, why it is late, the quantity dispatched.", "Tick Print the handover slip to give the next department what to expect.", "Press Time allowed in each stage to change what counts as slow or stuck.", "When a customer has a shipped job, drag it to Delivered or press Delivered on the card."], insight: ["A pile in one column is the bottleneck. A pile of red in Shipped, not delivered means nobody is confirming delivery.", "The card also shows the next critical path step and any step overdue, so the board and the critical path never disagree."] },
  "mgmt:/assistant": { title: "AI assistant", summary: "Ask questions about your business in plain words. Administrators only. It looks things up in the system (it can read, never change) and answers, showing what it looked at and what the answer cost." },
  "sales:/portal": {
    title: "Customer portal",
    summary: "Switch the portal on for a customer, add the people who sign in, make read-only links and see who looked at what. The portal itself is switched on in Settings, Business rules.",
    steps: ["Tick the customer to switch the portal on for them.", "Open a job and press Publish to set the status, date and reason the customer sees.", "Use View as this customer to check what they see before you tell them."],
    tips: ["The customer never sees cost, minutes, other customers or what the factory predicts.", "A link without a sign-in is shown once. Copy it when it appears."],
  },
  "sales:/proposals": {
    title: "Enquiries and proposals",
    summary: "Quotes and enquiries, with the result (won or lost) and the reason for a loss.",
    insight: ["The lost reasons show whether you lose on price, lead time or capacity."],
  },
  "sales:/price-lists": {
    title: "Price lists",
    summary: "Selling prices by style (and size) for each customer, with the dates they apply from.",
    tips: ["An order uses the price list in force on the order date."],
  },

  // ---------------------------------------------------------------- Purchasing
  "purchasing:*": {
    title: "Purchasing",
    summary: "Buying fabric and trims: purchase orders, what each job needs and what is short, supplier deliveries and supplier performance.",
  },
  "purchasing:/": {
    title: "Purchase orders",
    summary: "Every purchase order with supplier, value, status and due date. Late ones are shown in red.",
    steps: ["Raise a new order, or start from the requirements page.", "Approve it (a second person if the rules say so), then issue it to the supplier.", "Receive against it as the goods arrive."],
    insight: ["Orders waiting for approval hold up the whole chain behind them."],
  },
  "purchasing:/pos/new": {
    title: "New purchase order",
    summary: "Choose the supplier and add lines for the items, with quantity, price and the date you need them.",
    fields: [{ name: "Supplier", text: "Their terms and currency come with them." }, { name: "Job", text: "Tie a line to a job so the shortage clears when it is received." }, { name: "Due", text: "The date it must be here for the job." }],
  },
  "purchasing:/pos/:id": {
    title: "A purchase order",
    summary: "One order with its lines, what has been received, revisions and the goods received notes.",
    sections: [{ name: "Revisions", text: "Changes after issue are kept as revisions so the supplier and you can see what changed." }, { name: "Receipts", text: "Each delivery against the order." }],
  },
  "purchasing:/requirements": {
    title: "What each job needs",
    summary: "For every open job: the fabric and trims its bill of materials needs, against what is in stock and already on order, and what is still short.",
    steps: ["Look for jobs with a shortfall.", "Raise a purchase order for the short lines."],
    insight: ["On hand is shared between jobs, so two jobs can both look covered by the same stock: check the largest first."],
  },
  "purchasing:/asns": {
    title: "Advance shipping notices",
    summary: "What suppliers say is on its way, with the expected date. When it arrives the gate and stores match it to the notice.",
  },
  "purchasing:/vendors": {
    title: "Suppliers",
    summary: "The supplier list with contact, terms, currency and what they supply.",
  },
  "purchasing:/scorecard": {
    title: "Supplier scorecard",
    summary: "How each supplier is doing: delivered on time, delivered in full, price against order and claims.",
    insight: ["A supplier that is cheap but late costs you the lateness: look at both."],
  },

  // ---------------------------------------------------------------- Trims
  "trims:*": {
    title: "Trims",
    summary: "Buttons, zips, labels, thread and packaging: receiving them, keeping them by lot and bin, issuing them to jobs and seeing what is short.",
  },
  "trims:/": {
    title: "Trims stock",
    summary: "Trim stock by item and lot with what is free and what is already requisitioned for jobs.",
    insight: ["Stock below its minimum is shown first."],
  },
  "trims:/receive": {
    title: "Receive trims",
    summary: "Book a delivery in: the item, quantity, lot, delivery note, unit cost and the bin it goes to. A label is printed for the lot.",
    steps: ["Pick the purchase order line.", "Enter what was actually counted.", "Add the lot number, delivery note and bin.", "Print the label and put the trims away."],
    tips: ["Receive what you counted, not what the note says: the difference is the supplier's claim."],
  },
  "trims:/requisitions": {
    title: "Requisitions",
    summary: "A request for the trims a job needs, made from its bill of materials. Stores picks and issues against it.",
    steps: ["Make a requisition from the job.", "Stores picks the lots.", "Issue by scanning the label."],
  },
  "trims:/requisitions/:id": {
    title: "A requisition",
    summary: "The lines of one requisition with quantity required, picked and issued. Issue by scanning each lot's label.",
    tips: ["Issuing writes to the stock ledger and to the job's cost."],
  },
  "trims:/shortages": {
    title: "Trim shortages",
    summary: "Trims short for jobs due in the next days (change the window at the top), with the next purchase order due for each.",
    insight: ["A shortage with no purchase order is a job that will stop. Raise the order now."],
  },
  "trims:/items": {
    title: "Trim items",
    summary: "The list of trim items with code, supplier, unit and standard cost.",
  },

  // ---------------------------------------------------------------- Cutting
  "cutting:*": {
    title: "Cutting",
    summary: "From fabric issued to bundles ready for the line: cut sheets, lays, recuts and how well the fabric was used.",
  },
  "cutting:/": {
    title: "Cutting board",
    summary: "Every cut sheet by stage, with the fabric waiting to be issued, work in progress and bundles waiting for a line.",
    insight: ["Cut work waiting in front of a line shows how many days of work that line has."],
  },
  "cutting:/flow": {
    title: "Cutting flow",
    summary: "Jobs started each day and how long each really took against what was expected. A cutter only starts a job on the tablet; that start ends the previous job at the same table, so nothing has to be stopped by hand.",
    tips: ["A job that ran well over is asked about once: on the tablet when it is stopped, or here by the supervisor.", "Ends marked (next start) were not stopped by hand: the time is the gap until the next job began."],
  },
  "cutting:/sheets": {
    title: "Cut sheets",
    summary: "Each cut sheet (job card for cutting) with its job, fabric, lays and units cut.",
    steps: ["Make a cut sheet from a job's bill of materials.", "Issue the fabric rolls.", "Record each lay and the units cut.", "Close the sheet to roll the units into the job."],
  },
  "cutting:/sheets/:id": {
    title: "A cut sheet",
    summary: "One cut sheet: the rolls issued, the lays (metres used by roll), units cut, and the bundles made.",
    tips: ["Bundles are made from the cut sheet and printed as tickets for the line."],
    insight: ["Metres per garment against the costing shows whether the marker is as good as quoted."],
  },
  "cutting:/recuts": {
    title: "Recuts",
    summary: "Panels cut again because of a fault, with the reason and what it cost.",
    insight: ["The reasons show whether recuts come from fabric, cutting or sewing."],
  },
  "cutting:/wip": {
    title: "Bundles waiting",
    summary: "Cut bundles that have not yet gone on a line, by job and age.",
    insight: ["Old bundles waiting are cash sitting on a shelf."],
  },
  "cutting:/utilisation": {
    title: "Fabric utilisation",
    summary: "How much of the fabric became garments, per cut sheet, against what was costed.",
    insight: ["Low utilisation on a job is a marker or lay problem; low on every job is a fabric width problem."],
  },

  // ---------------------------------------------------------------- Quality
  "quality:*": {
    title: "Quality",
    summary: "Defects found on the line and at examining, measurements against the spec, and audits that can hold a shipment.",
  },
  "quality:/": {
    title: "Quality insights",
    summary: "Where the defects are: by type (Pareto), by line (DHU, defects per hundred units), by style and customer, and what poor quality costs.",
    insight: ["The top two defect types are usually half of all defects: fix those first.", "A line with a high DHU and high efficiency is running too fast to check."],
  },
  "quality:/bundles": {
    title: "Defects on bundles",
    summary: "Defects recorded against a scanned bundle, with the defect type and operator.",
    steps: ["Scan the bundle ticket.", "Pick the defect and the count.", "Save."],
  },
  "quality:/measurements": {
    title: "Measurements",
    summary: "Garment measurements taken at the line or examining, against the style's spec and tolerance.",
    insight: ["A measurement point always on the high side is a pattern or cutting problem."],
  },
  "quality:/aql": {
    title: "AQL audits",
    summary: "Final audits on a sample from each job. A failed audit blocks the shipment until it passes again.",
    steps: ["Start an audit for the job.", "Record the defects found in the sample.", "The result (pass or fail) follows the AQL table."],
  },

  // ---------------------------------------------------------------- Product stock
  "fg:*": {
    title: "Product stock",
    summary: "Finished garments from the end of the line to the truck: receipts, stock by colour and size, picking, cartons, shipments and returns.",
  },
  "fg:/": {
    title: "Stock by product",
    summary: "Finished stock by style, colour and size, with grade (first or second) and bin, and what is allocated to orders.",
    insight: ["Stock older than 30 days that no order is waiting for ties up cash."],
  },
  "fg:/receipts": {
    title: "Receipts",
    summary: "Book finished garments in from the line with the count of firsts and seconds.",
    tips: ["A receipt more than 10% over what was ordered needs a reason."],
  },
  "fg:/picks": {
    title: "Picks",
    summary: "The lists of what to take from stock for a sales order.",
  },
  "fg:/picks/:id": {
    title: "A pick",
    summary: "One pick with its lines and the cartons packed from it. Pack by scanning.",
  },
  "fg:/shipments": {
    title: "Shipments",
    summary: "Cartons loaded on a truck for a customer, with the signature at the gate. A job with a failed audit cannot ship.",
    steps: ["Plan the shipment.", "Add closed cartons.", "Get the signature and ship it."],
  },
  "fg:/shipments/:id": {
    title: "A shipment",
    summary: "One shipment with its cartons, the packing list and the delivery note to print.",
    tips: ["Shipping marks the job as dispatched; Invoicing then offers it to invoice."],
  },
  "fg:/returns": {
    title: "Customer returns",
    summary: "Goods a customer sent back, with the reason and what was done (back to stock, second grade, scrap).",
    insight: ["Return reasons feed quality: a return is a defect the customer found."],
  },
  "fg:/adjust": {
    title: "Counts and adjustments",
    summary: "Count stock and correct differences, or move stock between bins.",
  },
  "fg:/report": {
    title: "Product stock report",
    summary: "Stock by age and value, and orders short of stock.",
  },

  // ---------------------------------------------------------------- Invoicing
  "finance:*": {
    title: "Invoicing",
    summary: "Invoices to customers, bills from suppliers and contractors (matched before they are paid), money owed both ways, and what each job really cost.",
  },
  "finance:/": {
    title: "Invoicing overview",
    summary: "What is owed to you, what you owe, bills waiting to be checked and shipments waiting to be invoiced.",
    insight: ["Money owed over 60 days is the number to watch.", "Shipments not yet invoiced are revenue sitting unbilled."],
  },
  "finance:/invoices": {
    title: "Invoices out",
    summary: "Tax invoices and credit notes to customers. A shipped shipment becomes an invoice in one click, with VAT and the due date set from the customer's terms.",
    steps: ["Pick a shipment waiting to be invoiced and press Invoice.", "Check it, then (if drafts are on) issue it.", "Record payments as they arrive."],
    tips: ["New invoices can be drafts first: set in Settings, Business rules.", "An invoice in another currency uses the rate set in Business rules."],
  },
  "finance:/invoices/:id": {
    title: "An invoice or bill",
    summary: "One document with its lines, payments, credit notes and the actions that fit its state. A bill shows what matching expected beside what the supplier charged.",
    sections: [{ name: "Match", text: "A bill line is compared with what was received and the order price. Differences beyond the tolerance hold the bill as disputed." }, { name: "Payments", text: "Money received (or paid) against it." }],
  },
  "finance:/bills": {
    title: "Bills in",
    summary: "Supplier and contractor bills. Each is matched against what was received and the agreed price or rate before it can be approved and paid.",
    steps: ["Capture the bill with the supplier's number.", "The match marks it matched or disputed.", "Approve for payment (with a reason if disputed).", "Pay."],
  },
  "finance:/match": {
    title: "Bills to check",
    summary: "Bills waiting for approval or held as disputed, with the reason. Set the tolerance for price and quantity here.",
  },
  "finance:/payments": {
    title: "Payments",
    summary: "Every payment received and made, by date and method.",
  },
  "finance:/ar": {
    title: "Owed to us",
    summary: "Customer invoices not yet paid, aged: current, 1 to 30, 31 to 60, 61 to 90 and over 90 days. Print a statement per customer.",
    insight: ["The 61+ columns are what to chase. Average days to get paid shows how fast customers really pay."],
  },
  "finance:/ap": {
    title: "We owe",
    summary: "Supplier and contractor bills not yet paid, aged, with disputed amounts shown separately.",
  },
  "finance:/cmt": {
    title: "Contractor work (CMT)",
    summary: "Work sent to contractors: what was issued, what came back by size, and what is still with them.",
    steps: ["Make the operation for a job and contractor.", "Issue the cut work and trims with a signed note.", "Receive the finished units back, with rejects and the reason."],
  },
  "finance:/cmt/:id": {
    title: "A contractor operation",
    summary: "One operation with issues, returns, the stock at the contractor and what can be invoiced. Rejects are not paid.",
  },
  "finance:/jobs-money": {
    title: "Jobs and money",
    summary: "Every job with what it was quoted at, invoiced, paid and still owed, and what it earns a standard minute against what a minute costs the factory. The same card that is on every job, as a list you can filter and sort.",
    tips: ["Choose Shipped, not invoiced to find work that has left and not been billed.", "Choose Below the cost of a minute to find jobs that lose money on the floor even if they were paid."],
  },
  "finance:/minute-rate": {
    title: "Factory minute rate",
    summary: "What a minute of the factory's time costs, worked out once. The cost categories are the same list the Bills in screen allocates to, so a bill can move the rate. Costing, after-costing, the loss tree, downtime and waste in rand and the job money card all read it from here.",
    tips: ["Follow the bills is off until you tick it: bills only recommend.", "Add a category here and it appears in the Bills in allocation list at once."],
    insight: ["The measured cost per earned minute is the same cost over the standard minutes really earned. If it is well above the planned rate, the factory is paying for minutes it does not earn."],
  },
  "finance:/aftercost": {
    title: "After-costing",
    summary: "Every job with a costing: what it was costed at against what it really cost, by fabric, trims, sewing, other and rejects, with the cause of each difference.",
    insight: ["A job over in the sewing bucket is usually efficiency. Over in fabric is usually utilisation or price."],
  },
  "finance:/aftercost/:id": {
    title: "After-costing of one job",
    summary: "Each cost bucket costed against actual with the reason, the price it was invoiced at, the margin, and snapshots you can freeze at a point in time.",
    tips: ["Units cut and units shipped are shown side by side: the gap is what was made but not sold."],
  },
  "finance:/export": {
    title: "Accounting export",
    summary: "Sales or purchases for a date range as a file for Sage or Xero. Marking a range exported stops the same documents going twice.",
    tips: ["Try one invoice first: the column headings follow the packages' templates but have not been tested on a live company."],
  },

  // ---------------------------------------------------------------- Reports
  "reports:*": { title: "Reports", summary: "Every report in the system in one place, with the same grid: filter, group, sort, save a view and download as a file." },
  "reports:/": {
    title: "All reports",
    summary: "Standard reports (lists you act on) and insight reports (analysis), grouped by area. Open one to filter, group and save a view.",
  },
  "reports:/paper": {
    title: "Paper register",
    summary: "Every printed form in the system, where it prints from and where its figures are typed back in. Print a blank one or one filled from a record.",
  },
  "reports:/:id": {
    title: "A report",
    summary: "The report as a grid. Use the filters at the top, group by a column, sort by clicking a heading, save the view for next time and download the rows.",
    tips: ["Order numbers open the job.", "A saved view can be shared with everyone."],
  },

  // ---------------------------------------------------------------- Maintenance
  "maintenance:*": { title: "Maintenance", summary: "Machines, breakdowns, the service schedule and how much production time is lost to repairs." },
  "maintenance:/": {
    title: "Maintenance overview",
    summary: "Machines down now, breakdowns this month, services due and the minutes lost.",
    insight: ["The same machine on the list again and again is a machine to replace or service differently."],
  },
  "maintenance:/machines/:id": {
    title: "A machine",
    summary: "One machine: asset number, type, line, status, its breakdowns, services and moves between lines.",
  },
  "maintenance:/breakdowns": {
    title: "Breakdowns",
    summary: "Faults reported from the line (the Machine broke down button) and closed by the mechanic with the cause and the minutes lost.",
    steps: ["A supervisor reports it from the line tablet.", "The mechanic opens it, fixes it and closes it with the reason and a signature.", "The minutes go into the line's lost time."],
  },
  "maintenance:/services": {
    title: "Service schedule",
    summary: "Services due by machine and date, so machines are looked after before they fail.",
  },
  "maintenance:/downtime": {
    title: "Downtime",
    summary: "Where the machine time went: minutes down by machine type and cause.",
    insight: ["A few causes usually account for most of the minutes."],
  },

  // ---------------------------------------------------------------- People
  "people:*": { title: "People", summary: "Who is at work, what they can do and how their time was used." },
  "people:/": {
    title: "Roll call",
    summary: "Who is present, absent or late today, and which line they are placed on.",
    steps: ["Mark absences (with a reason) and late arrivals.", "Place people on lines.", "The present minutes flow into every efficiency figure."],
    insight: ["Absence on Mondays and Fridays and after pay days shows up here first."],
  },
  "people:/skills": {
    title: "Skills matrix",
    summary: "Each operator's level on each operation. Line balancing uses it to put the right people on the right work.",
    insight: ["An operation only one person can do is a risk: train a second."],
  },
  "people:/clock": {
    title: "Import the clock file",
    summary: "Read the clocking system's file: who clocked in and out, late arrivals and absences are filled in for you.",
    steps: ["Choose the file.", "Check the columns are matched.", "Import: nothing is written if any row is wrong."],
  },
  "people:/minutes": {
    title: "Operator minutes",
    summary: "Each operator's minutes at work, on a line and lost, for a period.",
  },

  // ---------------------------------------------------------------- Order Management (pages that had no help)
  "om:/job-steps": {
    title: "Job steps",
    summary: "Every step of the critical path for each job with the target, projected and actual date and who owns it. A step is late when its target has passed and it is not done.",
    steps: ["Pick a job.", "Enter the actual date as each step is done.", "Add a late reason when a step is late."],
  },
  "om:/cp-reports": {
    title: "Overdue steps and late reasons",
    summary: "Overdue critical path steps by owner and the reasons given for lateness.",
    insight: ["The same reason again and again is a process problem to fix."],
  },
  "om:/cp-setup": {
    title: "Critical path setup",
    summary: "The list of steps, their lead times in working days, owners, calendars (including supplier-country holidays) and the templates used for each category of garment.",
    tips: ["Changing a lead time changes the target dates of open jobs."],
  },
  "om:/late-orders": {
    title: "Late jobs",
    summary: "Jobs past their delivery date, or predicted to be, with the reason and owner.",
  },
  "om:/jobs-at-risk": {
    title: "Jobs at risk",
    summary: "Open jobs predicted to miss delivery, worst first, with the cause and who should act, and how accurate the predictions have been.",
    insight: ["Compare the predicted date with what happened: the accuracy panel shows whether to trust it."],
  },
  "om:/production-plan": {
    title: "Production plan (job list)",
    summary: "Jobs in plan order with their start, end and delivery dates.",
  },
  "om:/orders/add": {
    title: "Add a job",
    summary: "Create a production job: customer, style, quantity, delivery date and the customer's PO number. Sizes and colours are added from the job's ruler button.",
  },

  // ---------------------------------------------------------------- Production robot (pages that had no help)
  "robot:/bundles": {
    title: "Bundles",
    summary: "The bundle tickets for a job and their journey: made, on a line, off the line, rejected. Scan a ticket with the camera or a scanner.",
    steps: ["Start a run from the order (it fills style, customer and quantity).", "Print the tickets.", "Scan on at the line and off when done, with rejects and the reason."],
  },
  "robot:/bundles/:id": {
    title: "A bundle run",
    summary: "One run: its bundles, their state and what came off each line each day.",
  },
  "robot:/quick": {
    title: "Capture from paper",
    summary: "Type in only the part of a paper sheet you have: the units for each hour, the rejects, or the lost time. Each block saves by itself and leaves the rest of the day as it was.",
    steps: ["Pick the day and the line.", "Fill the block the sheet has and save it.", "Blank boxes are left alone."],
    tips: ["End of shift is still the place for the whole record."],
  },
  "robot:/line-changes": {
    title: "Line changes",
    summary: "Each time a line changes style: when, how long it took and what was lost. The minutes flow into End of shift as a style changeover stoppage.",
    insight: ["Long changeovers on the same two styles suggest preparing the next style while the line is still running."],
  },
  "robot:/setup/quick": {
    title: "Quick line setup",
    summary: "Set up several lines for the day on one page.",
  },
  "robot:/settings": {
    title: "Production robot settings",
    summary: "Colour bands for the board, reasons for lost time and defects, non-working dates and the shift timetable.",
  },

  // ---------------------------------------------------------------- Fabric store (pages that had no help)
  "mms:/items": { title: "Items", summary: "The list of fabric and trim items with code, unit and standard cost." },
  "mms:/ledger": { title: "Stock ledger", summary: "Every stock movement in one list. Rolls and the ledger must agree; the reconciliation page shows any that do not." },
  "mms:/adjustments": { title: "Adjustments", summary: "Quantity, cost and stock take corrections. Each needs a reason and an approval." },
  "mms:/transfers": { title: "Transfers", summary: "Move stock between warehouses." },
  "mms:/rtv": { title: "Returns to supplier", summary: "Goods sent back to a supplier with the reason; the credit is tracked." },
  "mms:/sell": { title: "Sell material", summary: "Sell remnants or surplus material, with the price and customer." },
  "mms:/valuation": { title: "Valuation", summary: "Stock value by item and warehouse at cost, with the slow movers." },
  "mms:/reconciliation": { title: "Ledger reconciliation", summary: "Rolls whose balance does not equal the ledger, so the difference can be found and fixed." },

  // ---------------------------------------------------------------- one-record pages of the older modules
  "om:/qms/:id": { title: "Quality system", summary: "One tab of the quality system: inspections, the non-conformance register, the quality meeting or the scorecard. Pick the tab at the top." },
  "om:/quality/actions/:id": { title: "A quality action", summary: "One corrective action: what went wrong, the owner, the due date and the check that it worked. It cannot be closed until it has been verified.", steps: ["Describe the cause.", "Say what will be done and by whom.", "Close it only when the result has been checked."] },
  "om:/admin/restore": { title: "Restore", summary: "Administrators only: bring back data from a backup. Read the warning on the page before using it." },
  "robot:/a3/:id": { title: "An A3", summary: "One A3 problem solving sheet: the problem, the facts, the root cause, the countermeasures and the follow up. Keep it on one page.", steps: ["State the problem with numbers.", "Find the root cause (ask why five times).", "Agree countermeasures with owners and dates.", "Check the number moved."] },
  "robot:/s5/:id": { title: "A 5S audit", summary: "One 5S audit of an area: score each of the five S (sort, set in order, shine, standardise, sustain) and list what to fix.", tips: ["Findings become actions with an owner."] },
  "om:/jobs/:id": {
    title: "A job",
    summary: "Everything about one job in one place. Every order number in the system opens this page.",
    sections: [{ name: "How it is progressing", text: "A bar for each stage from cut to dispatched, filled as bundles are scanned on and off the line, examined, packed and shipped. Beside it: the delivery date, whether the job is on track, at risk or late, and the date it is expected to come off the line." }, { name: "Critical path", text: "Every step with its owner, target date, expected date and the date it was done. An overdue step shows in red with the days." }, { name: "Everything that belongs to this job", text: "The sales orders, purchase orders, trim requisitions, cut sheets, bundle runs, audits, shipments and invoices made for it. Click any to open it." }],
    steps: ["Check the bar and the expected date first.", "Look at the critical path for the step that is late and who owns it.", "Open the document behind a problem from the list at the bottom."],
    insight: ["A job whose expected date is later than its delivery date is the one to act on today.", "Bars that stop at one stage show where the job is waiting."],
  },
  "om:/handovers": {
    title: "Handover times",
    summary: "How long work waits between one department finishing and the next one starting: fabric waiting in stores, cut work waiting for a line, sewn to audit, audit to shipped, shipped to invoiced. Worked out from the records each department already makes, so nobody types anything in.",
    sections: [{ name: "Table", text: "For each handover: how many jobs have both ends recorded, the average wait in days, the longest wait and the job it was." }, { name: "Charts", text: "The average by week, so you can see whether a handover is getting better or worse." }],
    insight: ["A handover that is long every week is a process problem for the two departments to fix together.", "A long wait on one job only is that job's problem: open it from the table."],
  },
  "om:/jobs/no/:id": { title: "Opening a job", summary: "This page looks a job up by its order number and opens it. If the number is not found, a message says so." },
  // ---------------------------------------------------------------- Planning board
  "planning:*": { title: "Planning board", summary: "Every sewing line as a row and every planned job as a bar across the working days, so you can see what runs where and when." },
  "planning:/": {
    title: "Planning board",
    summary: "The plan for every line. A bar is a job on a line for the working days it needs (quantity divided by the line's daily goal). Drag a bar to move it, click it to edit it, or use Draft plan to place every job that is not on the board yet. The jobs behind a moved bar are pushed back so two jobs never overlap on a line.",
    sections: [
      { name: "Coloured markers on a bar", text: "Each kind of problem has its own colour so you can see what is wrong without opening anything. Red: late against the delivery date. Amber: tight against it. Purple: fabric short. Orange: trims short. Blue: an approval or sample is waiting. Dark red: quality hold (a failed audit blocks shipping). Hover a marker for the words." },
      { name: "Hover card", text: "Hold the pointer over a bar for the style photo, customer, delivery date, units, how far it has got, the date it is expected off the line, and every problem listed in words." },
      { name: "Running behind plan", text: "A red box at the top lists jobs that are running slower than planned, with a button to push the jobs behind them back." },
      { name: "Shaded days", text: "Days the factory does not work (weekends, holidays, days off in a rotation) are skipped: a bar never counts them." },
    ],
    steps: ["Pick the week you want to look at (Earlier, Today, Later).", "Look for bars with markers.", "Hover for the detail, click to edit, drag to move.", "Press Draft plan to place every job that is not planned yet; check it before you accept."],
    insight: ["A bar with a red marker is a job that will miss its date unless something changes.", "Several purple or orange bars in the same week mean a materials problem, not a planning problem: raise purchase orders.", "A line with overlapping orders shows an amber note: the plan asks for more than the line can do."],
  },
  // ---------------------------------------------------------------- Calls
  "calls:*": { title: "Calls", summary: "Where something that is wrong in one department is raised so another department can fix it, with the time it took measured automatically." },
  "calls:/": {
    title: "Calls",
    summary: "Every open call. Raise one where you see the problem; the right role sees it here, presses 'I'm on it', then 'Done' with what was done. A call nobody answers in time goes up a level and the count in the top bar turns red.",
    sections: [
      { name: "Who sees what", text: "Pick a role to see the calls for that role and the ones that have gone up to it. Everyone can raise a call; people with a role can answer and close the ones that are theirs." },
      { name: "Calls from the data", text: "Some calls are raised by the system, not a person: a job predicted late, a critical path step well overdue, a failed audit, stock below its minimum, a held bill, a machine with a third breakdown this month, a line two hours under target with no reason. They close themselves when the problem clears." },
      { name: "What closing does", text: "A machine breakdown closes when the mechanic closes the breakdown. A quality hold opens a non-conformance. Short of trims and materials not arrived show on the job's bar on the planning board." },
    ],
    steps: ["Press Raise a call, pick what is wrong, add a few words, Send.", "The role it is for presses I'm on it.", "When it is fixed they press Done and say what was done."],
    insight: ["A call that sits unanswered shows that department has too little cover at that time of day.", "The same type of call on the same line again and again is a process problem, not bad luck."],
  },
  "calls:/actions": { title: "Everything to do", summary: "Calls, meeting actions, quality actions and A3 problems in one list with the owner and due date of each. Late ones are first.", insight: ["Items with no owner are the ones that never get done: give each one a name."] },
  "calls:/report": { title: "Response times", summary: "How long each department takes to answer and to fix what others raise, by department and by type of call, over the last week, month or quarter.", insight: ["Compare the typical time with the limit in brackets: red means the department is usually over its limit.", "Look at the biggest number of calls first: that is where the most waiting happens."] },
  "calls:/types": { title: "Call types", summary: "What can be raised, who it is for, how long before it counts as late, and who it goes to when it is late. Calls marked 'from the data' are raised by the system.", steps: ["Change the limits to what is realistic for your factory.", "Switch off a type nobody should raise."] },
  "planning:/load": { title: "Load against capacity", summary: "For each line and each week, the standard minutes the plan asks for against the minutes the line can do (working minutes x crew x planning efficiency). Red means more work than the line can do.", steps: ["Look for red weeks: move a job to another line or week on the board, or add overtime.", "Check the list of work not on the board yet: that is demand with no line."], insight: ["A line that is red for several weeks in a row needs a plan change, not hope.", "If the whole factory is green but one line is red, balance the work across lines."] },
  "maintenance:/care": { title: "Asset care", summary: "Planned work against breakdowns, how long repairs take, the faults that cost most, what repeats, the spares and the maintenance budget.", sections: [{ name: "Faults ranked by risk", text: "How often a fault happens (from the breakdowns, not typed) x how long it stops the line x severity x how hard it is to see coming. The suggestion says whether to add a check, a preventive task or a spare." }, { name: "Repeat offenders", text: "The same machine, the same operator or the same fault on the same machine again and again." }], insight: ["A machine at the top of the repeat list probably needs replacing or a proper repair, not another patch.", "A fault that is hard to see and keeps coming back needs a planned replacement or a check.", "If services done are few for each breakdown, the factory is fixing, not preventing."] },
  "maintenance:/modes": { title: "Failure modes", summary: "What goes wrong on each kind of machine, with the cause, the fix, how bad it is and how hard to see coming. The mechanic picks one when closing a fault; the counts come from those faults.", steps: ["Add the faults you see most.", "Set severity and how hard it is to see, 1 to 5.", "Open Asset care to see them ranked."] },
  "robot:/flow": { title: "Work in progress", summary: "Units in each stage from the bundle scans: waiting for a line, on the line, sewn, examined and packed, for each line and job, with the days of cut work waiting in front of each line.", sections: [{ name: "Minimum and maximum", text: "Each line has a minimum and a maximum of cut work waiting. Below the minimum a call goes to cutting; above the maximum cutting should stop feeding that line. Until you set them they follow the line's pace: one day and three days." }], insight: ["A line with a lot waiting and little on the line is short of people or machines, not work.", "A line short of cut work while another has too much means cutting is feeding the wrong line.", "Units marked lost are bundles nobody can find: look for them before the end of the job."] },
  "robot:/changeover": { title: "Changeover readiness", summary: "For each line that changes style in the next three working days: are the machines, people, fabric, trims, cut work, approval and instructions ready? Green is ready, amber has a gap that will not stop the line, red means something stops it from starting.", insight: ["Fix red lights today, not on the morning of the change: each one raises a call for the planner.", "Amber on people means no one on the crew is skilled enough for an operation: move someone or train them."] },
  "daily:*": { title: "Daily management", summary: "The meeting boards built from yesterday's data, standard work for leaders, floor walks, the one improvement register, ideas and the cost of waste." },
  "daily:/": { title: "Meeting boards", summary: "Three boards, each on one screen, built from yesterday's data in the order quality, cost, delivery, safety, people. The line (supervisor, five minutes), the floor (manager, ten minutes, exceptions first) and the site (executive).", sections: [{ name: "The line", text: "Yesterday against target, the biggest lost-time reason, rejects, who is away, today's target, whether the next style change is ready, and open calls and actions." }, { name: "The floor", text: "Only what is wrong: lines behind plan, lines short of cut work, shortages raised from the floor, machines down, quality holds, late critical path steps by owner." }, { name: "The site", text: "On time and in full, jobs at risk, efficiency, quality, cash in stock, receivables late, and the three problems that matter most with an owner each." }], insight: ["If the same problem is on the board three days running it needs an A3, not another action.", "An action raised at the line that nobody can fix goes up a level from the improvement register."] },
  "daily:/standard": { title: "Standard work", summary: "What a leader does every day, week and month, as a checklist you tick. The page shows how often the daily list was completed over the last four weeks.", steps: ["Pick your role.", "Tick each item as you do it.", "Administrators change the list."], insight: ["A leader who completes the daily list most days sees problems sooner.", "A list that is always ticked at the end of the day, in one go, is not working: shorten it."] },
  "daily:/walk": { title: "Floor walk", summary: "Write down three things you saw and one thing to do. The action goes into the improvement register with an owner and a date.", insight: ["Look for what is different from the standard, not for who is at fault.", "If walks produce no actions, they are tours, not walks."] },
  "daily:/improve": { title: "Improvement register", summary: "Every action, A3, project and idea in one list with an owner, a due date, a measure and a saving. An A3 started from the data (a Pareto bar or a repeat breakdown) shows where the number started and where it is now.", steps: ["Add an action or project with an owner and a date.", "Press Start an A3 on a defect bar or a repeat breakdown to open one with the numbers filled in.", "Raise a level when it cannot be fixed where it is.", "Mark done only when the number has moved."], insight: ["Items past their date with no owner are never done.", "Savings claimed with no measure are wishes: put a measure on every A3."] },
  "daily:/ideas": { title: "Ideas", summary: "Anyone can send an idea. A supervisor answers it: trying it, using it or saying why not. The page measures how long answers take, not how many ideas there are.", insight: ["An idea that waits more than two days teaches people not to send any.", "Adopt the small ones fast: they build the habit."] },
  "daily:/waste": { title: "Waste in rand", summary: "Waiting, lost time, rejects and rework, finished goods made ahead of orders, inventory days and waiting between departments, in rand where the system can say, for the last 30 days.", insight: ["Start with the biggest rand figure, not the easiest fix.", "Waiting between departments has no rand figure, but it is lead time your customer pays for."] },
  "quality:/inline": { title: "In-line defects", summary: "Defects found at the line check against a limit, hour by hour for each line today. Green is under the amber limit, red raises a call for quality.", insight: ["Two red hours in a row means stop and look, not carry on and count.", "A line that is green all day but red at the end has a late-shift problem."] },
  "quality:/receiving": { title: "Receiving checks", summary: "The count against the delivery note, a quick inspection of a sample, who the delivery is for, and the time to book it in. A failed check opens a supplier non-conformance and a call to the buyer.", insight: ["A supplier whose counts are often wrong costs you time on every delivery.", "A long time to book in usually means nobody owns the gate."] },
  "quality:/suppliers": { title: "Supplier and contractor quality", summary: "A quality score out of 100 for each supplier from the receiving checks, the count against the delivery note, fabric inspection points per roll and the visits. Contractors get their weekly quality visit logged here.", insight: ["More than 28 points per 100 square yards on a roll is a reject by the four-point system.", "A visit with an agreed action goes into the improvement register with an owner."] },
  "quality:/loop": { title: "Closing the loop", summary: "Where non-conformances come from, how long each kind takes to correct and what has been open more than 30 days. System-raised ones cannot be closed without an owner and a check that the fix worked.", insight: ["Open over 30 days with no owner means no one is responsible.", "Closed with no check is how the same fault comes back."] },
  "planning:/sop": { title: "Sales and operations", summary: "Each month: demand (orders plus what customers forecast) against capacity in standard minutes, jobs short of materials, cash in stock, and the decisions taken. Over 100% load means more work than the lines can do.", steps: ["Look for months over 100% or with many jobs short of materials.", "Decide: overtime, outwork, move a job, order materials.", "Record the decision with an owner."], insight: ["Demand that is only forecast is the first to move: ask the customer to firm it up.", "A month with materials short and load over 100% is where lateness will happen."] },
  "planning:/projections": { title: "Customer projections", summary: "What each customer says they will order, by month. Orders draw it down. Purchases for no job are listed so someone can ask why they were made.", insight: ["A forecast that is never drawn down is wishful: reduce it.", "Buying without an order or a forecast is how stock gets stuck."] },
  "planning:/plan-actual": { title: "Plan against actual", summary: "Units each line was planned to make each week and what it made.", insight: ["A line that makes 70% of plan every week has a wrong plan, not bad luck: change its planning efficiency."] },
  "planning:/penalties": { title: "Customer penalties", summary: "What customers charged for being late, next to the late reason on the job, so the cost of each cause is known.", insight: ["A penalty with no late reason on the job cannot be learnt from: fill in the reason."] },
  "planning:/style-mix": { title: "Runners, repeaters and strangers", summary: "Styles ranked by volume over the last year. Runners are the first 80% of volume; three or more jobs is a repeater; one or two is a stranger. Shows the changeover minutes each costs.", insight: ["A long tail of strangers costs changeovers: price small orders higher or batch them."] },
  "finance:/cash": { title: "Cash cycle", summary: "Days to get paid, days of stock and days to pay, by month, and the cycle they make: days to get paid plus days of stock less days to pay.", insight: ["Every day taken off the cycle releases a day of sales in cash.", "Days of stock is the one the factory controls most."] },
  "finance:/sourcing": { title: "Sourcing comparison", summary: "Two or more options for a material side by side: price at the exchange rate, freight, duty and other costs, and what the lead time costs in cash tied up, at the cost of money in Settings. Shows the cheapest in total.", steps: ["Fill in each option.", "Press Compare.", "Save it to keep it."], insight: ["A longer lead time and shorter payment terms both cost cash: the finance cost column shows it.", "A cheaper price with a lower quality score may cost more in rejects: weigh the score."] },
};
