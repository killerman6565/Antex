// Reads a skills matrix pasted from Excel (tab separated, as copied from a sheet) or from a CSV file.
//
// Layout, matching the printed BMA matrix:
//   - an optional group row above the header (FLAT, OVERLOCK / SAFETY, ...). Merged cells copy as one filled
//     cell followed by empty ones, so an empty cell continues the group on its left.
//   - a header row with CLOCK NO, OPERATOR NAME, then one operation per column
//   - one row per operator: clock number, name, then a percentage (50, 75, 90) or a level (1 to 4) per operation.
//     An empty cell means the operator cannot do that operation.

export type ParsedMatrix = {
  ops: { name: string; group: string }[];
  operators: { employeeNo: string; name: string; levels: number[] }[];
  warnings: string[];
};

// Printed legend: 50% can do with poor quality, 75% average quality, 90% good quality.
// Levels: 1 learning, 2 can do below standard pace, 3 competent. 4 (expert) is never inferred from a percentage.
export function percentToLevel(p: number): number {
  if (!(p > 0)) return 0;
  if (p >= 85) return 3;
  if (p >= 70) return 2;
  return 1;
}

function cellToLevel(raw: string): number | null {
  const t = raw.trim();
  if (!t) return 0;
  const hasPct = t.indexOf("%") >= 0;
  const n = parseFloat(t.replace("%", "").replace(",", "."));
  if (!isFinite(n)) return null;
  if (!hasPct && Number.isInteger(n) && n >= 0 && n <= 4) return n;
  // Excel can hand over 90% as 0.9
  return percentToLevel(n > 0 && n < 1 ? n * 100 : n);
}

function splitRow(line: string, delim: string): string[] {
  if (delim === "\t") return line.split("\t");
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();

export function parseSkillsMatrix(text: string): ParsedMatrix {
  const warnings: string[] = [];
  const lines = text.replace(/\r/g, "").split("\n");
  const delim = lines.some((l) => l.indexOf("\t") >= 0) ? "\t" : ",";
  const rows = lines.map((l) => splitRow(l, delim));

  const h = rows.findIndex((r) => r.some((c) => /^\s*operator(\s+name)?\s*$/i.test(c)));
  if (h < 0) return { ops: [], operators: [], warnings: ["Could not find a header row with OPERATOR NAME. Copy the whole table, including the header."] };
  const header = rows[h];
  const nameCol = header.findIndex((c) => /^\s*operator(\s+name)?\s*$/i.test(c));
  const clockCol = nameCol > 0 && /clock|emp|no\b/i.test(header[nameCol - 1] || "") ? nameCol - 1 : -1;
  const first = nameCol + 1;

  const groupRow = h > 0 && rows[h - 1].slice(first).some((c) => c.trim()) ? rows[h - 1] : null;
  const ops: { name: string; group: string }[] = [];
  const colOp: number[] = []; // column index -> index in ops, or -1
  let group = "";
  const seen = new Map<string, number>();
  for (let c = first; c < header.length; c++) {
    if (groupRow && (groupRow[c] || "").trim()) group = tidy(groupRow[c]);
    const name = tidy(header[c] || "");
    if (!name) {
      colOp[c] = -1;
      continue;
    }
    const key = name.toLowerCase();
    let use = name;
    if (seen.has(key)) {
      // The printed sheet has two columns both called "Fit waste band". Keep both, numbered.
      const n = (seen.get(key) as number) + 1;
      seen.set(key, n);
      use = name + " (" + n + ")";
      warnings.push('Two columns are called "' + name + '". The later one is imported as "' + use + '".');
    } else seen.set(key, 1);
    colOp[c] = ops.length;
    ops.push({ name: use, group });
  }

  const operators: ParsedMatrix["operators"] = [];
  for (let r = h + 1; r < rows.length; r++) {
    const row = rows[r];
    const name = tidy(row[nameCol] || "");
    if (!name || /^can (do|you)/i.test(name)) continue;
    const levels = ops.map(() => 0);
    let bad = 0;
    for (let c = first; c < row.length; c++) {
      const oi = colOp[c];
      if (oi === undefined || oi < 0) continue;
      const lv = cellToLevel(row[c] || "");
      if (lv === null) bad++;
      else levels[oi] = lv;
    }
    if (bad) warnings.push(name + ": " + bad + " cell(s) could not be read as a percentage or level and were left empty.");
    operators.push({ employeeNo: clockCol >= 0 ? (row[clockCol] || "").trim() : "", name, levels });
  }
  if (operators.length === 0) warnings.push("No operator rows found under the header.");
  return { ops, operators, warnings };
}

// Best guess of the machine type for an operation, from its group heading and its name. Returns a library name.
export function guessMachineType(opName: string, group: string): string {
  const n = opName.toLowerCase();
  if (/elasticator/.test(n)) return "Elasticator";
  if (/bartack/.test(n)) return "Bartacker";
  if (/buttonhole|button hole/.test(n)) return "Button hole";
  if (/button sew/.test(n)) return "Button sew";
  if (/needle/.test(n)) return "Twin needle";
  const g = group.toLowerCase();
  if (/flat/.test(g)) return "Plain (lockstitch)";
  if (/overlock|safety/.test(g)) return "Overlocker 4-thread";
  if (/cover/.test(g)) return "Cover seam";
  return "";
}
