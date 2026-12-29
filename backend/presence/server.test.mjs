import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createPresence } from "./server.mjs";

async function startPresence(context, options = {}) {
  const groupId = "group_" + randomUUID();
  const room = createHash("sha256").update("pressure-live:" + groupId).digest("hex");
  const origin = "http://localhost:5173";
  const server = createPresence({ groupId, origin, ...options });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const people = Array.from({ length: 8 }, () => randomUUID());
  const subscription = index => ({ endpoint: "https://fcm.googleapis.com/fcm/send/" + index,
    keys: { auth: "a".repeat(22), p256dh: "b".repeat(87) } });
  const post = async (index, status, extra = {}, from = origin) => {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/presence", {
      method: "POST", headers: { origin: from, "Content-Type": "application/json" },
      body: JSON.stringify({ device: people[index], room, status, day: "2026-12-16", name: "Lid " + index, ...extra }),
    });
    return { code: response.status, ...await response.json() };
  };
  return { post, people, subscription };
}

test("eight people, scoped status, push cooldown, exit, expiry and malformed input", async context => {
  let time = Date.now();
  const deliveries = [];
  const { post, people, subscription } = await startPresence(context, { now: () => time, send: async (target, payload) => {
    deliveries.push({ endpoint: target.endpoint, message: JSON.parse(payload) });
    if (target.endpoint.endsWith("/3")) throw Object.assign(new Error(), { statusCode: 410 });
  } });
  assert.equal((await post(0, "online", { room: "wrong" })).code, 403);
  assert.equal((await post(0, "online", {}, "https://example.org")).code, 403);
  assert.equal((await post(0, "online", { subscription: { ...subscription(0), endpoint: "http://localhost" } })).code, 400);
  for (let index = 0; index < people.length; index++) {
    const result = await post(index, "online", { subscription: subscription(index), finished: index === 7 });
    assert.equal(result.members.length, index + 1);
    assert.deepEqual(Object.keys(result.members[0]).sort(), ["me", "name", "start", "training"]);
  }
  for (const index of [2, 3, 4, 7]) await post(index, "away");
  await post(5, "leave");
  const live = await post(0, "training");
  assert.equal(live.members.length, 3);
  assert.equal(live.members[0].start, time);
  assert.deepEqual(deliveries.map(item => item.endpoint), [2, 3, 4].map(index => subscription(index).endpoint));
  assert.deepEqual(deliveries[0].message, { name: "Lid 0", started: time });
  await post(0, "training");
  await post(0, "online");
  await post(0, "training");
  assert.equal(deliveries.length, 3);
  time += 26000;
  assert.equal((await post(1, "online")).members.length, 1);
  assert.equal((await post(3, "online")).subscribed, false);
  await post(0, "training");
  assert.equal(deliveries.length, 3);
  time += 600000;
  await post(0, "training");
  assert.equal(deliveries.length, 7);
  const score = { id: "score_" + randomUUID(), checks: 4, finishedAt: time, durationMs: 120000 };
  await post(1, "online", { score });
  await post(1, "away");
  time += 601000;
  const view = await post(2, "online");
  assert.equal(view.members.length, 1);
  assert.deepEqual(view.scores, [{ userId: score.id, checksCompleted: 4, displayName: "Lid 1",
    finishedAt: score.finishedAt, durationMs: score.durationMs }]);
  assert.deepEqual((await post(2, "online", { day: "2026-12-17" })).scores, []);
  await post(1, "leave");
  assert.deepEqual((await post(2, "online")).scores, []);
});

test("five steps require five checks for a finish and for silencing alerts", async context => {
  const deliveries = [];
  const { post, subscription } = await startPresence(context, { send: async target => deliveries.push(target.endpoint) });
  const id = "score_" + randomUUID();
  const timing = { finishedAt: Date.now(), durationMs: 120000 };
  const score = { id, checks: 4, total: 5, ...timing };
  const progress = { userId: id, displayName: "Lid 0", checksCompleted: 4, checksTotal: 5 };
  assert.equal((await post(0, "online", { score, finished: true, subscription: subscription(0) })).code, 200);
  await post(0, "away");
  assert.deepEqual((await post(1, "training")).scores, [progress]);
  assert.deepEqual(deliveries, [subscription(0).endpoint]);

  assert.equal((await post(0, "online", { score: { ...score, checks: 5 } })).code, 200);
  await post(0, "online", { score });
  await post(0, "away");
  assert.deepEqual((await post(2, "training")).scores, [{ ...progress, checksCompleted: 5, ...timing }]);
  assert.equal(deliveries.length, 1);
});

test("one and twelve steps are valid, four keeps the legacy score shape", async context => {
  const { post } = await startPresence(context);
  const expected = [];
  for (const total of [1, 4, 12]) {
    const index = expected.length;
    const id = "score_" + randomUUID();
    const finishedAt = Date.now();
    assert.equal((await post(index, "online", { score: { id, checks: total, total, finishedAt } })).code, 200);
    const score = { userId: id, displayName: "Lid " + index, checksCompleted: total, finishedAt };
    if (total !== 4) score.checksTotal = total;
    expected.push(score);
  }
  assert.deepEqual((await post(3, "online")).scores, expected);
});

test("invalid totals and check counts are rejected without changing progress", async context => {
  const { post } = await startPresence(context);
  const id = "score_" + randomUUID();
  assert.equal((await post(0, "online", { score: { id, checks: 0, total: 5 } })).code, 200);
  for (const total of [0, -1, 13, 4.5, "5", null, true]) {
    const result = await post(0, "online", { day: "2026-12-17", score: { id, checks: 0, total } });
    assert.equal(result.code, 400, JSON.stringify({ total }));
  }
  for (const checks of [-1, 6, 2.5, "5", null, true]) {
    const result = await post(0, "online", { score: { id, checks, total: 5 } });
    assert.equal(result.code, 400, JSON.stringify({ checks }));
  }
  assert.equal((await post(0, "online", { score: { id, checks: 5 } })).code, 400);
  assert.deepEqual((await post(1, "online")).scores, [
    { userId: id, displayName: "Lid 0", checksCompleted: 0, checksTotal: 5 },
  ]);
});
