import type { ComponentType, ReactNode } from "react";
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUpFromLine, Ban, Briefcase, Brush, Calculator, Camera, Check, ChevronLeft, ChevronRight, CircleCheck, Circle, CircleDot, CircleHelp, CircleX,
  ClipboardList, Cog, Diamond, Droplet, FileText, Flag, Gift, Globe, Hand, HardHat, House, Hourglass, Inbox, Keyboard, Lightbulb, Lock, MapPin, OctagonAlert, Package, Palette, PenLine, Phone,
  Pin, Play, Presentation, RefreshCw, Ruler, Scale, ScanLine, Scissors, Search, Shirt, SlidersHorizontal, Spool, Star, Tag, ThumbsDown, ThumbsUp, Timer, TriangleAlert, Truck,
  Turtle, Tv, Undo2, User, Users, Utensils, Wrench, X, Zap, Printer, CalendarDays, Layers, Repeat,
} from "lucide-react";

// The tablet screens were drawn with emoji, which look different on every make of tablet. They are shown as line icons from one set instead,
// all the same stroke, in the colour of the text around them. The screens still pass the emoji, so nothing that calls them has to change.
type Icon = ComponentType<{ className?: string; strokeWidth?: number; "aria-hidden"?: boolean }>;
const ICONS: Record<string, Icon> = {
  "📥": Inbox, "📤": ArrowUpFromLine, "🔀": ArrowLeftRight, "🧮": Calculator, "🔎": Search, "🔍": Search, "🧵": Spool, "🧾": FileText, "📍": MapPin,
  "👤": User, "🧑": User, "⚠": TriangleAlert, "✅": CircleCheck, "❌": CircleX, "➡": ArrowRight, "⬅": ArrowLeft, "📷": Camera, "🔫": ScanLine,
  "⌨": Keyboard, "🎨": Palette, "📏": Ruler, "📦": Package, "🚚": Truck, "✍": PenLine, "✂": Scissors, "🔧": Wrench, "💼": Briefcase, "🏠": House,
  "⚡": Zap, "🔘": CircleDot, "🔄": RefreshCw, "🧑‍🏫": Presentation, "🧑‍🏭": Users, "🧹": Brush, "🍽": Utensils, "⛑": HardHat, "🐢": Turtle,
  "⏳": Hourglass, "🛢": Droplet, "🪡": Pin, "🔩": Cog, "🎛": SlidersHorizontal, "❓": CircleHelp, "🔸": Diamond,
  "↩": Undo2, "🧑‍💼": Briefcase,
  // Added for the BMA tablets.
  "🎁": Gift, "⛔": Ban, "📞": Phone, "📺": Tv, "📋": ClipboardList, "🤔": CircleHelp, "▶": Play, "◀": ChevronLeft, "✓": Check, "✖": X, "🏷": Tag,
  "👎": ThumbsDown, "👍": ThumbsUp, "🏁": Flag, "👕": Shirt, "⏱": Timer, "✋": Hand, "⚖": Scale, "🌐": Globe, "🟡": Circle, "🟠": CircleDot, "🔴": OctagonAlert, "💡": Lightbulb, "🔒": Lock, "★": Star, "🖨": Printer, "📅": CalendarDays, "📚": Layers, "🔁": Repeat,
};
// An emoji may carry an invisible "show as a picture" mark after it: it is dropped before the lookup.
const key = (e: string) => e.split(String.fromCharCode(0xfe0f)).join("");

/** One picture. An emoji that has no icon in the list is shown as it is, so a new one never leaves a gap. */
export function Pic({ e, className = "h-6 w-6" }: { e?: string; className?: string }) {
  if (!e) return null;
  const I = ICONS[key(e)];
  return I ? <I className={"shrink-0 " + className} strokeWidth={1.75} aria-hidden /> : <span aria-hidden>{e}</span>;
}

/** The two page arrows, drawn as icons. */
export const PrevIcon = ({ className = "mx-auto h-9 w-9" }: { className?: string }) => <ChevronLeft className={className} strokeWidth={1.75} aria-hidden />;
export const NextIcon = ({ className = "mx-auto h-9 w-9" }: { className?: string }) => <ChevronRight className={className} strokeWidth={1.75} aria-hidden />;

/** A label that starts with an emoji ("📷 Camera") shown as an icon and the words. */
export function Lead({ children, className = "h-6 w-6" }: { children: string; className?: string }): ReactNode {
  const sp = children.indexOf(" "); const head = sp < 0 ? children : children.slice(0, sp);
  if (sp < 0 || !ICONS[key(head)]) return children;
  return <span className="inline-flex items-center gap-2"><Pic e={head} className={className} />{children.slice(sp + 1)}</span>;
}
