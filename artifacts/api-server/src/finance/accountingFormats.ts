// The layout of the accounting export for the packages the clients use. Each format turns the exported documents (and, for the two packages,
// their lines) into column headings and rows. The headings follow the packages' own invoice import templates as far as they are known; they have
// not been tried against a live Sage or Xero company, so import a single invoice first and adjust here if the package asks for something else.
export const FORMATS = [
  { value: "generic", label: "Plain CSV (one row per document)" },
  { value: "sage", label: "Sage (one row per invoice line)" },
  { value: "xero", label: "Xero (one row per invoice line)" },
];

export type Doc = { id: number; date: string; docNo: string; type: string; kind?: string; accountCode: string; name: string; reference: string; net: number; vat: number; gross: number; vatCode: string; currency: string; dueDate: string };
export type DocLine = { invoiceId: number; description: string; qty: number; unitPrice: number; amount: number; vatCode: string };
export type Accounts = { sales: string; purchases: string };

const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const RATE: Record<string, number> = { S15: 0.15, Z0: 0, EX: 0 };
const XERO_TAX: Record<string, string> = { S15: "Standard Rate", Z0: "Zero Rated", EX: "Exempt" };
const SAGE_TAX: Record<string, string> = { S15: "T1", Z0: "T0", EX: "T9" };

export function accountingExport(pkg: string, direction: "out" | "in", docs: Doc[], lines: DocLine[], acc: Accounts): { columns: string[]; rows: string[][] } {
  const isCredit = (d: Doc) => /credit/i.test(d.type);
  const linesOf = (d: Doc) => {
    const ls = lines.filter((l) => l.invoiceId === d.id);
    // A document with no lines is one line for its whole net amount, so nothing is dropped.
    return ls.length ? ls : [{ invoiceId: d.id, description: d.reference || d.type, qty: 1, unitPrice: Math.abs(d.net), amount: Math.abs(d.net), vatCode: d.vatCode }];
  };
  const account = direction === "out" ? acc.sales : acc.purchases;
  if (pkg === "xero") {
    const columns = ["*ContactName", "*InvoiceNumber", "Reference", "*InvoiceDate", "*DueDate", "*Description", "*Quantity", "*UnitAmount", "*AccountCode", "*TaxType", "Currency"];
    const rows: string[][] = [];
    for (const d of docs) for (const l of linesOf(d)) rows.push([d.name, d.docNo, d.reference, d.date, d.dueDate || d.date, l.description, String(isCredit(d) ? -Math.abs(l.qty) : l.qty), money(l.unitPrice), account, XERO_TAX[l.vatCode] || "Standard Rate", d.currency]);
    return { columns, rows };
  }
  if (pkg === "sage") {
    const columns = ["Type", "Account Reference", "Nominal A/C Ref", "Department", "Date", "Reference", "Details", "Net Amount", "Tax Code", "Tax Amount"];
    const type = (d: Doc) => (direction === "out" ? (isCredit(d) ? "SC" : "SI") : isCredit(d) ? "PC" : "PI");
    const rows: string[][] = [];
    for (const d of docs) for (const l of linesOf(d)) rows.push([type(d), d.accountCode, account, "0", d.date, d.docNo, l.description, money(Math.abs(l.amount)), SAGE_TAX[l.vatCode] || "T1", money(Math.abs(l.amount) * (RATE[l.vatCode] ?? 0))]);
    return { columns, rows };
  }
  const columns = ["Date", "DocumentNo", "Type", "AccountCode", "Name", "Reference", "Net", "VAT", "Gross", "VATCode", "Currency", "DueDate"];
  return { columns, rows: docs.map((r) => [r.date, r.docNo, r.type, r.accountCode, r.name, r.reference, r.net.toFixed(2), r.vat.toFixed(2), r.gross.toFixed(2), r.vatCode, r.currency, r.dueDate]) };
}
