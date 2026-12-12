import type { Pool } from "pg";
import { getRef, newId, setRef } from "./store";

// Demo only (part of the BMA demo layer, not of the shared app): a birthday calendar of made-up first names, one a week through the year,
// so the cake in the top bar always has someone to show in the next seven days. Made once, the first time the demo asks for birthdays on
// an empty calendar. If the list is emptied afterwards it stays empty.

const NAMES = [
  "Alex", "Blessing", "Carla", "Dumisani", "Elize", "Farai", "Grace", "Hennie", "Imogen", "Jabu", "Kyle", "Lerato", "Marius", "Naledi",
  "Owen", "Palesa", "Quinn", "Riaan", "Sarah", "Thabo", "Uzma", "Vusi", "Wendy", "Xolani", "Yolanda", "Zack", "Anele", "Brandon", "Chantal",
  "Devan", "Esihle", "Faizel", "Gugu", "Heidi", "Irfan", "Jenna", "Kabelo", "Lindiwe", "Mpho", "Nadia", "Obed", "Priya", "Refilwe", "Shaun",
  "Tamsin", "Unathi", "Vanessa", "Waleed", "Ximena", "Yusuf", "Zinhle", "Aubrey",
];

export async function seedDemoBirthdays(pool: Pool): Promise<void> {
  if (await getRef<any>(pool, "demoBirthdaysSeeded", null)) return;
  const have = await getRef<any[]>(pool, "birthdays", []);
  if (have.length === 0) {
    const list = NAMES.map((name, i) => {
      // One every seven days from 3 January, in a year that is not a leap year (so no 29 February)
      const d = new Date(Date.UTC(2025, 0, 3 + i * 7));
      return { id: newId(), name, month: d.getUTCMonth() + 1, day: d.getUTCDate() };
    });
    await setRef(pool, "birthdays", list);
  }
  await setRef(pool, "demoBirthdaysSeeded", { at: new Date().toISOString() });
}
