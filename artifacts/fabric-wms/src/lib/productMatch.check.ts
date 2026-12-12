import { productsForCustomerName, matchProductForOrder } from "./productMatch";

let bad = 0;
const t = (name: string, ok: boolean) => { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) bad++; };

const ps = [
  { customer: "Karoo Outfitters", garmentType: "Golfer / polo" },
  { customer: "Karoo Outfitters ", garmentType: "Workwear pants" },
  { customer: "Delta Trucks", garmentType: "Shirt" },
];
t("exact name", productsForCustomerName(ps, "Karoo Outfitters").length === 2);
t("case and spacing ignored", productsForCustomerName(ps, "  KAROO OUTFITTERS").length === 2);
t("inner double space ignored", productsForCustomerName([{ customer: "Mr  Price" }], "mr price").length === 1);
t("other customer excluded", productsForCustomerName(ps, "Delta Trucks").length === 1);
t("blank customer lists nothing", productsForCustomerName(ps, "").length === 0);
t("order: exact garment", matchProductForOrder(ps, "karoo outfitters", "workwear pants")?.garmentType === "Workwear pants");
t("order: partial garment", matchProductForOrder(ps, "Karoo Outfitters", "Golfer")?.garmentType === "Golfer / polo");
t("order: no garment, no match", matchProductForOrder(ps, "Karoo Outfitters", "") === undefined);
process.exit(bad ? 1 : 0);
