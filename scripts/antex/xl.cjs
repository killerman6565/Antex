// Minimal xlsx reader: first sheet to array of rows (arrays of strings).
const fs = require("fs");
module.exports = function readSheet(dir) {
  const ss = fs.existsSync(dir + "/xl/sharedStrings.xml") ? fs.readFileSync(dir + "/xl/sharedStrings.xml", "utf8") : "";
  const strings = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(""));
  const un = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  const xml = fs.readFileSync(dir + "/xl/worksheets/sheet1.xml", "utf8");
  const rows = [];
  for (const rm of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const cm of rm[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1]; const ref = /r="([A-Z]+)\d+"/.exec(attrs); const t = /t="(\w+)"/.exec(attrs);
      let col = 0; for (const ch of ref[1]) col = col * 26 + (ch.charCodeAt(0) - 64); col--;
      let v = ""; const body = cm[2] || "";
      const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
      if (t && t[1] === "s" && vm) v = strings[Number(vm[1])] || ""; else if (t && t[1] === "inlineStr") v = [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""); else if (vm) v = vm[1];
      row[col] = un(v);
    }
    rows.push(row);
  }
  return rows;
};
