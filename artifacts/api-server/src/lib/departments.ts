// The departments that share a floor tablet, and which roles (lib/permissionMap.ts, kept per person in user_roles) put a person in each.
// A person is in a department when their user_roles row holds one of its roles. An administrator is not listed unless they also hold a role below.
// The mapping is a proposal: change a line here and the Switch department screen follows. "operator" (the tablet's own shared account) is in none.
export type Department = { key: string; label: string; kinds: string[]; roles: string[] };

export const DEPARTMENTS: Department[] = [
  { key: "cutting", label: "Cutting", kinds: ["cutting"], roles: ["cutting"] },
  { key: "trims", label: "Trims store", kinds: ["trims"], roles: ["trims"] },
  { key: "store", label: "Fabric store", kinds: ["store"], roles: ["stores"] },
  { key: "quality", label: "Quality", kinds: ["quality", "examining"], roles: ["quality"] },
  { key: "line", label: "Production line", kinds: ["line"], roles: ["supervisor"] },
  { key: "workshop", label: "Workshop", kinds: ["workshop"], roles: ["mechanic"] },
  { key: "packing", label: "Packing", kinds: ["packing"], roles: ["warehouse"] },
  { key: "gate", label: "Gate", kinds: ["gate"], roles: ["warehouse"] },
];
export const departmentByKey = (key: string) => DEPARTMENTS.find((d) => d.key === key);

// DEMO ONLY. In the demo (DEMO_MODE on) there are no real accounts, so these fictional people (names from scripts/demo/cast.mjs) stand in,
// and the PIN 1234 is accepted for them. Neither is ever used when real sign-in is on.
export const DEMO_PIN = "1234";
export const DEMO_PEOPLE: Record<string, string[]> = {
  cutting: ["Sipho Ndebele", "Kabelo Mokgadi"],
  trims: ["Yusuf Essop", "Gugu Zondi"],
  store: ["Megan Fourie", "Ntombi Nxumalo"],
  quality: ["Ruth Naidoo", "Asha Pillay"],
  line: ["Nomvula Dlamini", "Thandi Mokoena", "Zanele Khumalo"],
  workshop: ["Joyce Maseko", "Elizabeth Jacobs"],
  packing: ["Fatima Patel", "Priya Govender"],
  gate: ["Londiwe Gumede", "Khanyi Ntuli"],
};
export const demoPeople = (key: string) => (DEMO_PEOPLE[key] || []).map((name, i) => ({ userId: "demo-" + key + "-" + (i + 1), name, hasPin: true }));
