// Minimal .xlsx reader with no dependencies. Reads cell values (not formulas) from every sheet.
const td = new TextDecoder();

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const unxml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&");

async function readZip(buf: ArrayBuffer): Promise<Map<string, () => Promise<string>>> {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0; i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This is not a valid .xlsx file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, () => Promise<string>>();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true);
    const el = dv.getUint16(p + 30, true);
    const cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = td.decode(u8.slice(p + 46, p + 46 + nl));
    out.set(name, async () => {
      const lnl = dv.getUint16(off + 26, true);
      const lel = dv.getUint16(off + 28, true);
      const start = off + 30 + lnl + lel;
      const raw = u8.slice(start, start + csize);
      return td.decode(method === 0 ? raw : await inflate(raw));
    });
    p += 46 + nl + el + cl;
  }
  return out;
}

const texts = (x: string) => (x.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/^<t\b[^>]*>/, "").replace(/<\/t>$/, "")).join("");
const colIndex = (letters: string) => letters.split("").reduce((a, c) => a * 26 + (c.charCodeAt(0) - 64), 0) - 1;
const attr = (tag: string, name: string) => { const m = new RegExp("\\b" + name + '="([^"]*)"').exec(tag); return m ? m[1] : ""; };

export async function readXlsx(buf: ArrayBuffer): Promise<Record<string, any[][]>> {
  const zip = await readZip(buf);
  const get = async (n: string) => (zip.has(n) ? await zip.get(n)!() : "");
  const shared: string[] = [];
  const sst = await get("xl/sharedStrings.xml");
  for (const si of sst.match(/<si\b[\s\S]*?<\/si>/g) || []) {
    shared.push(unxml(texts(si)));
  }
  const rels: Record<string, string> = {};
  for (const r of (await get("xl/_rels/workbook.xml.rels")).match(/<Relationship\b[^>]*>/g) || []) {
    const t = attr(r, "Target").replace(/^\/?(xl\/)?/, "");
    rels[attr(r, "Id")] = "xl/" + t;
  }
  const sheets: Record<string, any[][]> = {};
  for (const s of (await get("xl/workbook.xml")).match(/<sheet\b[^>]*>/g) || []) {
    const name = unxml(attr(s, "name"));
    const rid = /r:id="([^"]*)"/.exec(s);
    const file = rid ? rels[rid[1]] : "";
    if (!file) continue;
    const xml = await get(file);
    const grid: any[][] = [];
    for (const row of xml.match(/<row\b[\s\S]*?<\/row>/g) || []) {
      const rowNum = Number(attr(row.slice(0, row.indexOf(">")), "r")) || grid.length + 1;
      const cells: any[] = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(row))) {
        const ref = attr(cm[1], "r");
        const t = attr(cm[1], "t");
        const inner = cm[2] || "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let val: any = null;
        if (t === "inlineStr") val = unxml(texts(inner));
        else if (v) {
          if (t === "s") val = shared[Number(v[1])] ?? "";
          else if (t === "str" || t === "e") val = unxml(v[1]);
          else if (t === "b") val = v[1] === "1";
          else val = v[1] === "" ? null : Number(v[1]);
        }
        const letters = /^[A-Z]+/.exec(ref);
        if (letters) cells[colIndex(letters[0])] = val;
      }
      grid[rowNum - 1] = cells;
    }
    sheets[name] = grid;
  }
  return sheets;
}
