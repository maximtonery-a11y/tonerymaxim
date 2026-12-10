import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { publishCompletedImport } from "../src/lib/catalog-import-worker.ts";

test("completion markers survive restart, retry failed snapshots and pick up a second import", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "tm-import-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "marker");
  const first = randomUUID(), second = randomUUID();
  let snapshots = 0;
  const sync = async () => { snapshots++; };
  assert.equal(await publishCompletedImport(null, file, sync), false);
  await assert.rejects(publishCompletedImport("bad", file, sync));
  assert.equal(await publishCompletedImport(first, file, sync), true);
  assert.equal(await publishCompletedImport(first, file, sync), false);
  await assert.rejects(publishCompletedImport(second, file, async () => { throw Error("Woo timeout"); }));
  assert.equal(await readFile(file, "utf8"), first);
  assert.equal(await publishCompletedImport(second, file, sync), true);
  assert.equal(await readFile(file, "utf8"), second);
  assert.equal(snapshots, 2);
});
