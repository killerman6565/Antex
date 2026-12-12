import { test } from "node:test";
import assert from "node:assert/strict";
import { withRoleLock, closeRoleLock } from "./role-lock.js";

test("shared PostgreSQL advisory lock rejects simultaneous changes and releases after failure", async () => {
  let release!: () => void;
  let acquired!: () => void;
  const entered = new Promise<void>(resolve => { acquired = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  try {
    const first = withRoleLock(async () => { acquired(); await held; });
    await entered;
    try {
      await assert.rejects(withRoleLock(async () => "should not run"), /Another administrator change/);
    } finally { release(); await first; }
    await assert.rejects(withRoleLock(async () => { throw new Error("test failure"); }), /test failure/);
    assert.equal(await withRoleLock(async () => "released"), "released");
  } finally { await closeRoleLock(); }
});
