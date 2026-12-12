import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { mockupPreviewPlugin } from "./mockupPreviewPlugin.ts";

test("preview discovery supports nested TSX files, exclusions, additions and removals", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "mockup-preview-"));
  try {
    const plugin = mockupPreviewPlugin();
    assert.equal(typeof plugin.configResolved, "function");
    assert.equal(typeof plugin.buildStart, "function");
    const configure = plugin.configResolved as Function;
    const refresh = plugin.buildStart as Function;
    configure({ root });
    const generated = path.join(root, "src/.generated/mockup-components.ts");
    const mockups = path.join(root, "src/components/mockups");

    // A new sandbox may not have any mockups yet.
    await refresh();
    assert.match(await readFile(generated, "utf8"), /export const modules/);

    for (const file of [
      "Visible.tsx",
      "nested/Card.tsx",
      "_private/Secret.tsx",
      "nested/_Hidden.tsx",
      ".hidden/Dot.tsx",
      ".Dot.tsx",
      "nested/helper.ts",
    ]) {
      const target = path.join(mockups, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, "export default function Component() { return null; }");
    }
    await refresh();
    const source = await readFile(generated, "utf8");
    assert.match(source, /"\.\/components\/mockups\/Visible\.tsx"/);
    assert.match(source, /import\("\.\.\/components\/mockups\/nested\/Card\.tsx"\)/);
    assert.doesNotMatch(source, /Secret|Hidden|Dot|helper/);
    assert.equal((source.match(/\(\) => import/g) ?? []).length, 2);

    await rm(path.join(mockups, "Visible.tsx"));
    await writeFile(path.join(mockups, "Added.tsx"), "export default () => null;");
    await refresh();
    const updated = await readFile(generated, "utf8");
    assert.doesNotMatch(updated, /Visible/);
    assert.match(updated, /Added\.tsx/);
    assert.match(updated, /nested\/Card\.tsx/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
