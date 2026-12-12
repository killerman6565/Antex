import { ClipboardCheck, Grid3x3, Gauge, Clock, ShieldAlert, GraduationCap, UserPlus, PieChart, Award } from "lucide-react";
import type { OmHub } from "@/modules/om/hubs";

// Paths are relative to /people (the module is mounted as a nested route). The roll call and the skills matrix are the Production Robot's pages,
// shown here as well; they read and write the same records.
export const PEOPLE_HUBS: OmHub[] = [
  { key: "rollcall", label: "Roll call", icon: ClipboardCheck, href: "/" },
  {
    key: "time", label: "Attendance", icon: Clock,
    items: [
      { href: "/clock", label: "Clock file", icon: Clock },
      { href: "/minutes", label: "Operator minutes", icon: Gauge },
      { href: "/where", label: "Where the minutes went", icon: PieChart },
    ],
  },
  {
    key: "skills", label: "Skills", icon: Grid3x3,
    items: [
      { href: "/skills", label: "Skills matrix", icon: Grid3x3 },
      { href: "/critical", label: "Critical skills", icon: ShieldAlert },
      { href: "/training", label: "Training plan", icon: GraduationCap },
      { href: "/induction", label: "Induction", icon: UserPlus },
    ],
  },
  { key: "bonus", label: "Team bonus", icon: Award, href: "/bonus" },
];
