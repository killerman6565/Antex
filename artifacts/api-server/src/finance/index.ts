import { Router, type IRouter } from "express";
import { registerInvoices } from "./invoices";
import { registerCmt } from "./cmt";
import { registerAfterCost } from "./aftercost";
import { registerJobMoney } from "./jobMoney";

// Invoicing, payments and CMT operations. Mounted at /api/finance.
//   Invoices out: from a shipment (VAT by the customer's treatment), manual, credit notes, void, payments, statements, ageing.
//   Bills in: supplier and contractor bills matched against received quantities and order prices (or CMT returns and agreed rates); out of tolerance is disputed with a reason.
//   CMT: operations with issue and return notes; stock at the contractor is on the ledger; a contractor is paid for perfects returned at the agreed rate.
const router: IRouter = Router();
registerInvoices(router);
registerCmt(router);
registerAfterCost(router);
registerJobMoney(router);
export default router;
