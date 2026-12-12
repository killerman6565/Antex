// The one cast of fictional people, customers and products every section of the demo seed draws from,
// so the same names turn up in the stores, Order Management, the Production Robot and Costing.
// None of this is real client data.

export const COMPANY = "Demo Clothing Co"; // the fictional factory the demo is set in

export const CUSTOMERS = ["Karoo Outfitters", "Savanna Sportswear", "Harbour Workwear", "Pinnacle Retail"];

export const SUPPLIERS = ["Cape Knit Mills", "Natal Textiles", "Eastern Cape Fabrics", "Gauteng Dye Works"];

// Garment types. Names are chosen to match the Production Robot's benchmark list, so a time study can be
// loaded for each one. Sections must use these exact names.
export const GARMENTS = [
  { name: "Golfers", customer: "Savanna Sportswear" },
  { name: "Workwear pants", customer: "Harbour Workwear" },
  { name: "Workwear jacket", customer: "Harbour Workwear" },
  { name: "Workwear shirt", customer: "Karoo Outfitters" },
  { name: "Chino", customer: "Karoo Outfitters" },
  { name: "Dress", customer: "Pinnacle Retail" },
  { name: "Girls hot shorts", customer: "Pinnacle Retail" },
  { name: "Boxer", customer: "Savanna Sportswear" },
];

// Production lines (sewing rooms).
export const LINES = ["Line 1", "Line 2", "Line 3", "Line 4"];

// Thirty people for the Production Robot: a mix of machinists, a few supervisors and quality checkers.
export const PEOPLE = [
  "Thandi Mokoena", "Nomvula Dlamini", "Zanele Khumalo", "Precious Ndlovu", "Busisiwe Zulu", "Lindiwe Mthembu",
  "Sibongile Cele", "Nokuthula Ngcobo", "Ayanda Mkhize", "Thembi Shange", "Fikile Sithole", "Zodwa Mbatha",
  "Mbali Buthelezi", "Nandi Hadebe", "Samkelo Majola", "Palesa Radebe", "Refilwe Molefe", "Naledi Tau",
  "Ntombi Nxumalo", "Gugu Zondi", "Londiwe Gumede", "Sphiwe Mdletshe", "Khanyi Ntuli", "Dudu Mahlangu",
  "Ruth Naidoo", "Asha Pillay", "Priya Govender", "Fatima Patel", "Joyce Maseko", "Elizabeth Jacobs",
];

// Dummy people for Order Management and Costing: who owns an order, who raised a quality action.
export const STAFF = ["Sipho Ndebele", "Megan Fourie", "Kabelo Mokgadi", "Yusuf Essop"];
