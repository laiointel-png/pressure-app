import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";

test("local Worker isolates the group, separates scores from presence and erases on leave", async () => {
  const host = "http://127.0.0.1:8793";
  const origin = "http://127.0.0.1:5366";
  const group = "group_00000000-0000-4000-8000-000000000001";
  const room = createHash("sha256").update("pressure-live:" + group).digest("hex");
  const first = randomUUID();
  const second = randomUUID();
  const headers = { origin, "Content-Type": "application/json" };
  const post = (device, status, extra = {}) => fetch(host + "/presence", {
    method: "POST", headers, body: JSON.stringify({ device, room, status, name: "Test", day: "2026-12-27", ...extra }),
  });
  assert.equal((await fetch(host + "/health")).status, 200);
  assert.equal((await fetch(host + "/presence", { method: "OPTIONS", headers })).status, 204);
  assert.equal((await fetch(host + "/presence", { method: "OPTIONS" })).status, 403);
  assert.equal((await post(first, "online", { room: "wrong" })).status, 403);
  assert.equal((await post(first, "online", { name: "x".repeat(4097) })).status, 413);
  assert.equal((await post(first, "online", { subscription: {} })).status, 400);
  try {
    await post(first, "training");
    const active = await (await post(second, "online")).json();
    assert.equal(active.members.filter(member => member.training && !member.me).length, 1);
    assert.equal(active.key, "");
    const score = { id: "score_" + randomUUID(), checks: 4, finishedAt: Date.now(), durationMs: 129000 };
    await post(first, "online", { score });
    await post(first, "away");
    const result = await (await post(second, "online")).json();
    assert.equal(result.members.some(member => member.training), false);
    assert.equal(result.scores.find(item => item.userId === score.id).durationMs, 129000);
    assert.ok(!JSON.stringify(result).includes(first));
    await post(first, "leave");
    const erased = await (await post(second, "online")).json();
    assert.equal(erased.scores.some(item => item.userId === score.id), false);
  } finally {
    await post(first, "leave");
    await post(second, "leave");
  }
});
