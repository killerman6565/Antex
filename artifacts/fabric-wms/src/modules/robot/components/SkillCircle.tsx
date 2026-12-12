// A skill level drawn as a circle that fills by quarters: 0 empty outline, 1 quarter, 2 half, 3 three quarters, 4 full.
export const SKILL_COLORS: Record<number, string> = {
  0: "#d1d5db",
  1: "#b91c1c",
  2: "#c2410c",
  3: "#d97706",
  4: "#15803d",
};

function pie(cx: number, cy: number, r: number, level: number): string {
  const a = (Math.min(4, Math.max(1, level)) * Math.PI) / 2;
  const x = cx + r * Math.sin(a);
  const y = cy - r * Math.cos(a);
  return "M " + cx + " " + cy + " L " + cx + " " + (cy - r) + " A " + r + " " + r + " 0 " + (a > Math.PI ? 1 : 0) + " 1 " + x.toFixed(3) + " " + y.toFixed(3) + " Z";
}

export function SkillCircle(props: { level: number; size?: number; title?: string }) {
  const level = Math.min(4, Math.max(0, Math.round(props.level || 0)));
  const size = props.size || 20;
  const c = SKILL_COLORS[level];
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" role="img" aria-label={"Skill level " + level} style={{ display: "block", flexShrink: 0 }}>
      {props.title ? <title>{props.title}</title> : null}
      {level === 4 ? <circle cx="10" cy="10" r="8.5" fill={c} /> : level > 0 ? <path d={pie(10, 10, 8.5, level)} fill={c} /> : null}
      <circle cx="10" cy="10" r="8.5" fill="none" stroke={c} strokeWidth="1.5" />
    </svg>
  );
}
