# Textile process research for the Antex production system

Date: 12 December 2026. Purpose: check how narrow-fabric and braid mills really run, and decide which features the Antex app should have in a basic mode and an advanced mode.

## How to read this, and how far to trust it

Every web search used only generic terms (elastic, narrow fabric, loom, warping and so on). No company, client or product name and no local file content went into a search.

The evidence is thinner than the question deserves. Be careful with three things:

1. **Narrow-fabric material is scarce.** Most published detail is for wide cotton weaving. Where I use it for narrow fabrics, I say so.
2. **Most benchmark numbers come from software vendors** selling to textile mills (iFactory, Sikich and similar). They do not name their data. I treat them as indicative at best.
3. **The best evidence for Antex is Antex's own paperwork** (the site visit, the Fusion exports, the set-up sheets). Where the web and the site visit disagree, the site visit wins.

Labels used: **Sourced** (a page I read), **Vendor** (a seller's own claim), **General knowledge** (standard textile practice that I did not pull from a page; check it), **Inferred** (my reasoning).

Local inputs read: `SITE_VISIT_FINDINGS.md`, `ANTEX_SYSTEM_SCOPE.md`, `NARROW_FABRIC_RESEARCH.md`, the headings of `FUSION_OPERATIONS_RESEARCH.md`, `ANTEX_APP.md`, and the code under `artifacts/api-server/src/ax` and `artifacts/fabric-wms/src/modules/ax`. I did not re-read `ANTEX_SCOPING.md` in full. I did not read every line of the web app code; the "has it" column below rests on the app document, the route files and keyword searches of the code.

---

## 1. The end-to-end process

The flow below is what the sources and the Antex site visit agree on. The nine Antex routes in `ANTEX_SYSTEM_SCOPE.md` section 3 are consistent with it.

### 1.1 Order intake and specification

An order names a product (construction, width, colour, stretch, packaging), a quantity in metres or pieces and a due date. Each product carries a technical sheet: yarn types and counts, number of ends, picks or stitches per cm, reed or needle set-up, finished width, weight per metre, stretch range and packing rule. The Müller digitalisation portal calls this an "article" and stores pattern, machine settings, draw-in plan and thresholds in one file so settings are not copied around by hand (Sourced: [Jakob Müller's digitalization portal spans all operation levels globally, TEXtalks](https://textalks.com/jakob-muller-digitalization-portal-spans-all-operation-levels-globally-2/), a promotional piece, 2021).

Antex already works this way on paper: the knitting set-up sheet is the product's technical sheet (`SITE_VISIT_FINDINGS.md` item 1).

### 1.2 Yarn and raw material purchasing and receiving

- Purchase against a minimum stock level and lead time, receive by lot, check, label, store.
- Incoming inspection for yarn normally covers count, strength, elongation, twist and evenness (Sourced: [Warp beam genealogy and traceability software, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/warp-beam-genealogy-traceability-software), which lists strength, elongation and twist and says lots should be registered with a certificate of analysis; Vendor). Evenness is usually reported as a coefficient of variation (CV%); the external yarn reference is the Uster Statistics percentile system (Sourced: [Textile OEE benchmarking, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/textile-oee-benchmarking-spinning-weaving-knitting), Vendor, describing Uster).
- **Dye lot**: yarn dyed in the same vat at the same time. The practical rule is to record the dye lot at receiving and keep it with every roll made from it, because shade problems show up late (Sourced: [Dye lot, Wikipedia](https://en.wikipedia.org/wiki/Dye_lot); [Textile batch and lot traceability, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/textile-batch-lot-traceability-fiber-to-finished-roll), Vendor).
- For elastic, the raw materials are elastane (spandex) or rubber thread, plus covering yarn (nylon, polyester, cotton) and weft or warp yarn. Count is stated in tex (grams per 1,000 m), dtex (grams per 10,000 m) or denier (grams per 9,000 m) (General knowledge).

### 1.3 Covering and winding of elastic yarn

Bare elastane is often wrapped before use, so the elastic stays in position and the tape feels softer. Conventional covering wraps one or two cover threads around the core (single or double covering). One patent gives about 300 to 800 turns per metre for a first sheath. Air covering is 30 to 50 times faster but gives a looser cover, and can run up to eight plies. Evidence on quality differences is weak (Sourced: [Covering yarn: faster elastic yarn production with air covering, Rieter](https://www.rieter.com/company/news-and-success-stories/details/high-efficiency-of-elastic-yarn-production), Vendor; [Stable double covered elastic yarn, US patent 6240716](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/6240716)). Narrow-elastic patents say covered threads keep their position in the fabric, while bare elastic needs more picks per cm to hold (Sourced: [Method for forming a narrow weave from bare elastomeric threads, US patent 4321735](https://patents.google.com/patent/US4321735)).

Winding (cones to bobbins or spools) feeds both looms and braiders. For Antex, braiding and weaving routes begin with a winding step.

### 1.4 Warping and beam preparation

- **Direct (high-speed) warping**: yarn goes from a creel to a beam in one pass. Fast (one source says over 600 m/min), best for long single-colour runs.
- **Sectional warping**: yarn goes onto a drum in sections, then onto the beam. Slower (about 300 m/min in the same source), suits short runs and striped or multicolour warps.

(Sourced: [Direct and sectional warping, slides](https://www.slideshare.net/MDSASOHAN/direct-and-sectional-warping-by-sohan); student material, treat speeds as indicative. Sources disagree about tension and cost.)

Beam yield is the metres of finished tape one beam set produces. It is the number that links beams to machine run time. The Antex documents say it is not recorded anywhere, and the app uses a 20,000 m placeholder (`beamYieldM` in `engine.ts`). I found no published figure for elastic tape; it depends on tape width, yarn count and beam size. **Antex must supply it.**

A beam change (empty beam out, new beam in, tie-in) is a planned stop on every warp-fed machine and a major driver of changeover loss.

### 1.5 Machine set-up

**Needle looms** (narrow woven tape and elastic). Six steps: warp let-off under tension, shed formation, weft insertion by a needle, selvedge formation by a knitting needle, beat-up by the reed, take-up and winding. Inconsistent let-off tension is described as the most common root cause of banding. One head makes one tape, so a 16-head loom makes 16 tapes together (Sourced: [Narrow fabric production, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/narrow-fabric-webbing-ribbon-elastic-tape-manufacturing), Vendor; the head definition is also in the local `NARROW_FABRIC_RESEARCH.md`, from a loom maker's brochure). Set-up parameters: reed (dents per cm), ends, picks per cm, tension, finished width, take-up gear, draw (stretch) on elastic.

**Crochet or warp-knitting machines** (knitted elastic). Needles, ends, weft bars, stitch density (courses per cm), stretch percentage, beam counts and tension. Covered in `NARROW_FABRIC_RESEARCH.md` section 1 (from a maker's brochure).

**Braiders.** Yarn goes on bobbins, bobbins on carriers, carriers on the machine. Set-up is the number of carriers and bobbins, yarn per colour, gear ratios (which set the pitch: the length of braid per carrier cycle) and take-up speed. A patent gives helix pitch as take-off speed divided by carrier rotation rate (Sourced: [Rotational braiding machine, US patent 12129581](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/12129581)). I found no standard production-rate formula. Output in metres per hour looks like take-up speed times 60 (Inferred). Antex's job card already holds gears A, B and C.

### 1.6 Finishing: in-house or outsourced

| Step | What it does | Typical position | Confidence |
|---|---|---|---|
| Heat setting | Fixes width and stretch. One patent gives 120 to 180 °C for 30 to 90 seconds | Often in-house for elastic; outsourced where there is no machine | Settings sourced ([Elastic fabric and process, US patent 7503941](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/7503941)); the in-house question is General knowledge |
| Relaxing | Lets elastic contract before it is measured | On the floor or in finishing | General knowledge |
| Dyeing, washing | Colour | Usually outsourced to a specialist dye house, or yarn is bought pre-dyed. One UK firm sells continuous dyeing capacity to competitors, so the model exists | Weak: one marketing page ([M Wright](https://www.mwright.co.uk/?p=474)); no cost or volume threshold found |
| Calendering, coating, tipping | Surface, edges, lace ends | Tipping is in-house at Antex (it is a department) | Local documents; for tipping see [Shoelace manufacturing](https://www.shoelacesexpress.com/shoelacesmanufacturing.asp), old and thin |

For Antex: the Fusion routes show no finishing or dyeing step, so I assume dyed yarn is bought in and finishing is minimal. **Confirm on site.**

### 1.7 In-process inspection

Standard measures for narrow elastic and tape:

| Measure | What it is | How it is checked |
|---|---|---|
| Width | Finished width in mm, with tolerance | Ruler or gauge at several points |
| Weight per metre | Grams per metre (Antex: piece weight) | Weigh a measured length |
| Elongation, stretch % | Extension under a set load. ASTM D5278 is the static-load method for narrow elastic fabrics; the load is agreed between parties and results are not comparable with tensile-machine tests (D4964, D1775) | Sourced: [ASTM D5278/D5278M-26a](https://store.astm.org/d5278_d5278m-26a.html) |
| Recovery | How far the tape returns to length after stretching | Method details not found in my search; General knowledge |
| Picks, ends, stitches per cm | Construction count | Counting glass |
| Tex, dtex, denier | Yarn count | Supplier certificate, or weigh a known length |
| Colour | Match to approved sample or colour chart code | Visual, standard light |

Defects named in the sources: tension banding, missing or broken pick, selvedge distortion, width drift, pattern misregistration, core yarn breakage in elastic tape (Sourced: iFactory narrow fabric page, Vendor). Others from general practice: broken ends, skips, slubs, wavy edge, uneven tension.

### 1.8 Final inspection, rolling, spooling, packing, dispatch

Final inspection for fabric uses a defect point system. The four-point system gives 1 to 4 points per defect and reports points per 100 square yards; 40 points per 100 sq yd is a common pass mark, and buyers set their own limits. Typical sampling is about 10% of rolls (Sourced: [Fabric inspection, Wikipedia](https://en.wikipedia.org/wiki/Fabric_inspection); [Defect classifications, Cotton Inc.](https://www.cottoninc.com/wp-content/uploads/2017/11/defect-classifications.pdf)). I think narrow tape is usually graded by defects per length or full-length inspection, not square yards (Inferred). Then: roll or spool to a length or weight, label, box, carton, delivery note. Antex already packs by weight with a unique label per unit.

---

## 2. Production planning

### 2.1 How mills plan

- **Load by beam availability.** A warp-fed machine cannot start until its beams are ready. Plan beam preparation first, then the machine. The Antex plan already puts prep jobs ahead of the machine job.
- **Minimise changeovers.** Group jobs with the same yarn, reed and pick setting. Changeover is lost capacity, and style changeovers are one reason mills aim below the textbook efficiency (Sourced: [Textile OEE, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/textile-oee-benchmarking-spinning-weaving-knitting), Vendor).
- **Campaign planning.** Run all jobs for one yarn family in one block: fewer yarn and beam changes, steadier shade. General knowledge; I found no source using the word "campaign" for narrow fabrics.
- **Capacity in metres per hour per head.** Output per tape = machine speed divided by picks (or stitches) per unit length, times efficiency. A weaving reference gives linear output = picks per minute / picks per unit length x 60 x efficiency (Sourced: [Weaving calculation, slides](https://www.slideshare.net/slideshow/weaving-calculation/42462923)). The local research already works this for knitting: metres per minute per tape = rpm / (stitches per cm x 100).

### 2.2 Efficiency and OEE, and what to believe

- Loom efficiency is usually actual picks divided by theoretical picks. It folds availability and performance together and ignores quality, so it cannot be compared with a full OEE figure (Sourced: iFactory OEE page, Vendor).
- A 2013 textbook chapter gives 3 to 5 stops per 100,000 picks as achievable on modern shuttleless machines in cotton weaving (Sourced: [Process control in weaving, Woodhead 2013, via slides](https://www.slideshare.net/slideshow/process-control-in-weaving/86356692)).
- Quoted "typical" efficiencies are 82 to 92% for air-jet and rapier looms, and 55 to 75% for textile OEE. Both come from vendor blogs with no data behind them (Sourced: [Loom efficiency calculation, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/loom-efficiency-calculation-picks-per-minute-benchmark), Vendor).
- The 85% "world class OEE" figure comes from general discrete manufacturing, not textiles (Sourced: iFactory OEE page).

My view: **do not import a benchmark.** Antex already plans at 85% of productive minutes and reports uptime against 85%. Measure their real efficiency for eight weeks and use that as the baseline. An invented benchmark would be wrong and would make the planner distrust the report.

### 2.3 Stop reasons

For weaving, the textbook split is roughly 20% weft stops and 80% warp stops, with warp stops split into yarn defects (20 to 30%), preparation (30 to 40%) and the weaving process (30 to 40%) (Sourced: Woodhead chapter above, which draws on sources from 1983 to 2003, cotton). A vendor quotes 58% warp and 34% weft for air-jet looms (unverified). Narrow elastic differs (many ends, covered elastic, high speed), so use these only as a sanity check.

A typical stop list for the Antex departments, built from the sources and the reasons already in the app:

| Group | Reasons |
|---|---|
| Unplanned, yarn | Warp break, weft break, elastic thread break, yarn out, spandex beam out, yarn shortage |
| Unplanned, machine | Breakdown, needle or heddle change, controller fault |
| Planned | Beam change, set-up and changeover, cleaning, scheduled maintenance, sampling |
| Management | Quality hold, no order, no operator, management stop |

The app already has: break down, yarn beam run out, spandex beam run out, yarn shortage, cord shortage, balance, cleaning, management stop. I did not confirm a planned or unplanned flag, warp break versus weft break, or a quality hold reason.

### 2.4 What managers actually watch

Efficiency or uptime, downtime by cause (Pareto), reject % and waste kg, yarn consumption per metre against standard, on-time delivery, first-pass quality. Antex already hand-produces most of these weekly (`SITE_VISIT_FINDINGS.md` item 11). The vendor KPI pages add nothing the factory does not already track; their value is producing it without typing.

---

## 3. Quality systems

- **Inspection plan** per product: which measure, how often, which tolerance, who checks. In weaving, checks happen at start-up (first-off), at set times and at roll end. Antex already has timed checklists (9am, 12pm and 3pm braiding; stretch four times a day in knitting). They record yes or no and text, not measured values with limits (I saw `stretch` only as a text field and a timed checklist).
- **Sampling.** Fabric inspection typically samples about 10% of rolls (Cotton Inc., above). Antex weighs every packed unit, so weight per metre is checked on 100% of units.
- **Defect classification.** Minor, major, critical, or points per length. One source says safety webbing treats any load-path defect as a full reject, while elastic tape focuses on recovery consistency (Vendor).
- **Hold and release.** A suspect lot or roll is quarantined until checked. The narrow-fabric case on the iFactory page lifted holds after 30 consecutive days of in-specification data (Vendor, anecdotal). Antex raw material lots already have a quarantine status (`ax_mat_lots.status`).
- **Customer complaints and returns.** Log complaint, link it to the delivery and the roll or box, investigate, record cause and corrective action, close. I found no published narrow-fabric procedure; this is General knowledge (a simple five-step form or an 8D report).
- **Traceability.** Each roll or box has a unique ID linking back to the yarn lots, with a reverse lookup: given a faulty lot, list every affected unit (Sourced: iFactory lot traceability page, Vendor; that page never mentions beams, so treat beams as a gap). One vendor ties roll traceability to band position and metre mark so only the affected section is removed.

Antex position: finished labels carry the run (so unit to machine and operator is possible), and raw material issues record the job and the lot, so the data chain exists. **I found no screen or endpoint that walks it** (no trace route in `ax`).

---

## 4. Maintenance

- Schedules run daily, weekly, monthly and by running hours. One guide suggests a full service every 500 to 1,000 operating hours or quarterly. Daily: clean reed and healds, check warp tension, inspect guides. Weekly: lubricate drive mechanisms. The vendor guides disagree on lubrication intervals for the same part, so the **loom maker's manual must decide** (Sourced: [Loom PM schedule, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/loom-preventive-maintenance-schedule-rapier-air-jet); [Weaving loom preventive maintenance checklist, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/preventive-maintenance-weaving-loom-best-practices); [Reed and heddle maintenance tracking, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/reed-heddle-maintenance-tracking-weaving). All vendor, and about wide rapier or air-jet looms, not needle looms.)
- For needle looms, knitting machines and braiders the wear parts are needles (weft, latch and knitting needles), heddles, reeds, carriers, bobbin springs, belts and gears. I found no narrow-specific schedules. Ask the supervisors what they change and how often.
- Breakdown log: machine, time, fault, part used, repair time, who. Machine history is the list of those over time. The garment system in the same repo already has asset care, breakdown reports and a service schedule (`docs/NEXT_ROUND.md` in the other repo, and `artifacts/api-server/src/maintenance`); `ANTEX_SYSTEM_SCOPE.md` section 6 deliberately left preventive maintenance until the rest is live.

---

## 5. Costing and quoting

- Cost per metre = yarn (waste-adjusted) + conversion (labour, energy, depreciation, overheads) + packing. A vendor benchmark puts yarn at 45 to 55% and conversion at 20 to 25% for cotton shirting in India. That does not transfer to elastic, and I would not quote it to Antex (Sourced: [Textile cost per metre, iFactory](https://ifactoryapp.com/industries/textile-manufacturing/textile-cost-per-meter-calculation-2026-benchmarks), Vendor, no data sources).
- Waste-adjusted yarn cost = good-yarn cost / (1 minus waste rate) (Inferred; the vendor's own numbers do not reproduce this exactly, a sign the page is not careful).
- The best waste evidence is a method that weighs leftovers on warping cones; one worked example assumes 3% (Sourced: [Production cost calculation of weaving and knitting, Textile Learner](https://textilelearner.net/calculate-weaving-and-knitting-cost)). So: measure it.
- Minute rate = factory cost excluding materials / productive minutes. **Antex already has this**: R3.342 a minute (`ANTEX_APP.md`).
- A quote needs yarn kg per metre (the bill of materials already holds `kg_per_100m`), waste %, machine minutes per metre (from run speed and heads), packing and margin. Fusion holds no cost data (every cost is blank), so quote accuracy depends on the first weeks of measured data.

---

## 6. Stock

- **Yarn**: by lot, cone and kg, with dye lot, supplier, location and status (in stock, quarantine, empty). Issue oldest first within a lot family. Part-used cones go back with their weight. Reorder when available stock (on hand minus needed by planned jobs) falls below the minimum.
- **Finished goods**: by spool, roll or box, metres and location, with order allocation; slow-moving flagged by days since last movement.
- Reorder logic and slow-moving flags are standard and already in the Antex app (60 days default).

---

## 7. What textile production software offers

Sources on narrow-fabric and weaving MES, all vendor or vendor-adjacent:

| Offer | Features | Source |
|---|---|---|
| Müller mymuenet (loom maker's portal for narrow fabrics) | Machine dashboard with thresholds and alarms; order management with remaining run time per machine; "article" file (pattern, settings, draw-in, thresholds); changes sent to the machine | [TEXtalks, 2021](https://textalks.com/jakob-muller-digitalization-portal-spans-all-operation-levels-globally-2/) (promotional, no figures) |
| BMS WeaveMaster (weaving MES) | Yarn stock to shipment; planning that adjusts order times from live speed, efficiency and stop data | Search summary of the [brochure](https://www.ategroup.com/wp-content/uploads/brochures/WeaveMaster.pdf); I could not open the PDF (certificate error) |
| AxisWEAVE 4.0 (loom analytics) | Mending time for weft and warp breaks; warp, weft and selvedge downtime; energy | [Slides](https://www.slideshare.net/ateindia/axisweave40-weaving-loom-monitoring-and-analytics-solution) (vendor) |
| Sikich JUST MES | Traceability raw to customer, automated quality data, scheduling and machine use; a "stops trace" report of the weave room's last 24 hours | [Sikich](https://www.sikich.com/insight/top-benefits-of-a-mes-solution-in-woven-and-non-woven-textile-manufacturing/) (no measured results) |
| iFactory (general textile MES) | Per-band sensing, vision defect detection, roll traceability tied to metre mark, defect trends per loom and shift, searchable history for claims | [iFactory narrow fabric page](https://ifactoryapp.com/industries/textile-manufacturing/narrow-fabric-webbing-ribbon-elastic-tape-manufacturing) (marketing) |

Observations:

- The big vendors lead with machine-connected monitoring. Antex has no machine data link and chose tablet capture, which suits a mill this size. Some machine controllers record production, stops and run time (local `NARROW_FABRIC_RESEARCH.md`, from a maker's brochure), so a later import is possible, but I would not build it now.
- I found no academic source on MES for narrow fabrics. A Redalyc paper on textile OEE reports small losses by category, but I could not see its baseline.
- **Features that give most value to a mill with 15 to 50 users** (my judgement, based on how often the sources stress them and what Antex does by hand today):
  1. Order to job card to machine with set-up parameters (removes paper and copying errors).
  2. Stops by reason, captured at the machine, with a Pareto (the loss list drives improvement).
  3. Yarn lot to finished unit traceability (customer claims, shade problems).
  4. Measured run rates feeding the plan and the quote.
  5. Reject and waste capture with reasons, reported weekly without typing.
  6. A simple maintenance log per machine.

  Lower value for now: vision defect detection, energy monitoring, vendor-style real-time sensors, digital pattern editors.

---

## 8. Findings mapped to Antex features

Status key: **Has** (built, per `ANTEX_APP.md` and the `ax` code), **Partial**, **Lacks**. "Basic" is the smallest useful version with minimal typing. "Advanced" is the fuller version.

| # | Feature | Status in Antex | Basic mode | Advanced mode |
|---|---|---|---|---|
| 1 | Product technical sheet and set-up parameters | **Has**: set-up parameters per product, printed job card and set-up sheet (`defaults.ts` holds the knitting fields) | Keep as is | Numeric limits per parameter (stretch min and max, width tolerance) so the tablet can show pass or fail |
| 2 | Order intake, inbox | **Has** (inbox, fast entry, repeat order) | Keep | Mailbox forwarding, once Antex consents |
| 3 | Yarn receiving with lot and label | **Has**: lot, supplier, PO, label, location, quarantine status, oldest-first issue | Material, kg, supplier lot, print label (already so) | A separate dye lot field (the code has no "dye" field), cone count, received-checks form |
| 4 | Incoming inspection | **Lacks** | One "OK or hold" button at receiving; hold puts the lot in quarantine (status exists) | Per-material checklist: count, strength, shade against approved sample, with limits and a photo |
| 5 | Dye-lot control on a job | **Lacks** | Warn at issue if two dye lots of one colour are mixed | Reserve one dye lot for a whole order and block issue from another |
| 6 | Warping and beam prep as jobs | **Has**: prep jobs, beam yield and prep minutes as settings (estimates) | Keep the global beam yield | Beam yield per product; record actual metres per beam so the estimate is replaced by measured data |
| 7 | Covering and winding | **Partial**: winding is a route step and prep job; covering is not distinct | Treat covering as a winding step (as now) | Cover turns per metre and elastic draw as set-up parameters |
| 8 | Loom, knitting and braider set-up with sign-off | **Has** (set-up on tablet with measured run speed, checklists) | Keep | Compare set-up actuals against product limits and flag deviations |
| 9 | Changeover time | **Partial**: one department-level changeover value, used by the plan | Keep the department default | Changeover matrix by product family (same yarn and reed means short), and measured changeover times from the tablet |
| 10 | Campaign planning of same-yarn runs | **Partial**: the draft plan groups same-product jobs on a machine; no "same yarn" or "same dye lot" grouping found | Keep | Group by yarn family and colour in the draft plan, with the saving shown |
| 11 | Capacity per head and plan efficiency | **Has**: metres / (run speed x heads) / 85%, measured speeds after three runs | Keep | Plan efficiency per machine from measured data, and a warning when 85% is far from actual |
| 12 | Stop reasons, planned versus unplanned | **Partial**: reasons exist; the split and warp or weft detail are not confirmed | Add a planned or unplanned tag to each existing reason | Add warp break, weft break, elastic break, needle change; report planned and unplanned separately |
| 13 | KPIs: uptime, lost time, rejects, output | **Has** (Reports, Today) | Keep | Yarn consumption per metre against standard; on-time delivery and first-pass quality (not seen in the report list) |
| 14 | Rejects and waste with reasons | **Has** (tablet and packing) | Keep drop-downs | Grade A, B, C with weight to metres; link to defect type |
| 15 | In-process measurement (width, weight per metre, stretch, recovery) | **Partial**: weight per metre at packing; stretch is text plus a timed checklist | Timed check shows the spec and takes one number; red if outside | Record every reading, chart drift over a run, block packing if the last check failed |
| 16 | Inspection plan and sampling | **Lacks** | A default plan per department (checks and times) copied onto each job | Plan per product family with sampling rules |
| 17 | Defect classes, quality hold and release | **Lacks** (only quarantine on raw lots) | A hold button on a run or box with a reason; release needs a supervisor | Hold passes to boxes and blocks dispatch; defect type list by department |
| 18 | Customer complaints and corrective action | **Lacks** | One form: customer, product, box label, fault, date; list of open complaints | Link to the trace, root cause, action owner, due date, close-out |
| 19 | Traceability, finished unit to yarn lot | **Partial**: the data exists (label has run; issues record job and lot); no screen | Scan a label, see run, machine, operator and the yarn lots issued to that job | Reverse lookup: pick a yarn lot, list every box made from it and where each is (stock or customer) |
| 20 | Preventive maintenance and breakdown log | **Lacks** in the Antex module. The garment system in the same repo has maintenance code, not wired to `ax` | Log a breakdown (fault, part, minutes) from the tablet; list per machine | Scheduled tasks by running hours or days, spare parts stock, repeat-fault view |
| 21 | Yarn cost per metre | **Partial**: minute rate and kg per 100 m in the bill of materials exist; no cost per metre screen, no yarn price field found | Yarn price per kg on each material; show cost per metre on the product | Add measured waste %, machine minutes at the minute rate, packing and margin |
| 22 | Quoting | **Partial**: quote gives machine time and earliest finish | Keep, and add yarn cost per metre when available | Price quote from cost per metre plus margin |
| 23 | Raw stock by lot and kg, reorder | **Has** | Keep | Cone count and part-cone weight; supplier lead times; purchase suggestions (scoped at about 5 days) |
| 24 | Finished goods by unit, slow-moving | **Has** | Keep | Min and max for make-to-stock lines |
| 25 | Machine data link (controller export) | **Lacks** | None | Import production and stop data from machine controllers, later |

### What I would build first, in order, and why

1. **Trace screen** (item 19, basic). The data exists, so this is a read-only view. High value when a customer complains about shade or stretch.
2. **Quality hold and complaint form** (items 17 and 18, basic). Small forms, and the quarantine pattern is already in the code. They give the mill a record it does not have today.
3. **Numeric checks with limits on the tablet** (items 1 and 15). Turns existing timed checklists into pass or fail readings, which is what staff already do by hand four times a day.
4. **Planned or unplanned tag on stop reasons** (item 12, basic). A one-column change that makes the downtime report honest.
5. **Breakdown log** (item 20, basic). Needed before any preventive maintenance can be scheduled.
6. **Dye lot field and mixed dye lot warning** (items 3 and 5, basic). Only if Antex buys yarn by dye lot. I do not know that yet, and the Fusion exports show no dye step, so ask first.

### What I would leave out

- Vision-based defect detection and machine sensors (vendor features; Antex has tablets and a smaller budget).
- Imported benchmarks for efficiency or cost (sections 2.2 and 5).
- A full preventive maintenance scheduler before breakdowns are being logged.

---

## 9. Open questions for Antex

1. Is yarn bought dyed, and is the dye lot printed on the supplier's cone label? Does Antex dye or finish anything in-house?
2. What is a typical beam yield in metres for the top five knitted and woven products?
3. What do operators measure now for stretch and recovery, with what tool, and what limit do customers set?
4. Which wear parts (needles, heddles, reeds, carriers) are changed, how often, and who keeps the spares?
5. Do looms and braiders stop per head or as a whole machine (already on the open list)?
6. How are complaints handled today, and by whom?
7. Do customers ask for certificates or test reports (for example stretch and recovery by lot)?

## 10. Sources not opened or not trusted

- The WeaveMaster brochure PDF failed a certificate check, so its feature list comes from a search summary.
- Searches for the recovery test method, braider production rate and tex and denier conversions gave nothing I could verify; where I state them they are marked General knowledge or Inferred.
- Slide decks (SlideShare, Scribd) are student material. I used them only for formulas and marked them so.
