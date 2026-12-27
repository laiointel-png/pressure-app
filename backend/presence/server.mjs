import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import webPush from "web-push";

const site = "https://laiointel-png.github.io/pressure-app/";
const lifetime = 25_000;
const cooldown = 10 * 60_000;
const retention = 7 * 86400_000;
const pushHosts = new Set(["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"]);

function validSubscription(subscription) {
  try {
    const endpoint = new URL(subscription.endpoint);
    return endpoint.protocol === "https:" && pushHosts.has(endpoint.hostname) &&
      !endpoint.username && !endpoint.password && !endpoint.port &&
      /^[\w-]{87}$/.test(subscription.keys.p256dh) && /^[\w-]{22}$/.test(subscription.keys.auth);
  } catch {
    return false;
  }
}

export function createPresence({ groupId, origin = new URL(site).origin, now = Date.now,
  keys = webPush.generateVAPIDKeys(), send = webPush.sendNotification.bind(webPush) }) {
  if (!/^group_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(groupId)) {
    throw new Error("Set PRESSURE_GROUP_ID to the private group UUID from the team invite.");
  }
  const room = createHash("sha256").update("pressure-live:" + groupId).digest("hex");
  const people = new Map();
  const vapidDetails = { ...keys, subject: site };

  async function notify(person, message) {
    const subscription = person.subscription;
    try {
      await send(subscription, JSON.stringify(message), { vapidDetails, TTL: 45, timeout: 8000 });
    } catch (error) {
      if ([404, 410].includes(error.statusCode) && person.subscription === subscription) {
        delete person.subscription;
      }
    }
  }

  function update(data, respond) {
    if (data?.room !== room) return respond(403);
    const { device, status, subscription } = data;
    if (typeof device !== "string" || !/^[\da-f-]{36}$/.test(device) ||
        !["online", "training", "away", "leave"].includes(status) ||
        (subscription != null && !validSubscription(subscription))) return respond(400);
    const timestamp = now();
    for (const [id, person] of people) {
      if (person.score && timestamp - person.seen > 26 * 3600000) delete person.score;
      if (!person.score && timestamp - person.seen >= (person.subscription ? retention : cooldown)) people.delete(id);
    }
    const person = people.get(device) || { lastStart: -Infinity };
    if (status === "leave") {
      delete person.subscription;
      delete person.score;
      person.until = 0;
      return respond(200);
    }
    if (status === "away") {
      person.until = 0;
      return respond(200);
    }
    if (!people.has(device) && people.size >= 32) return respond(429);
    if (typeof data.name !== "string" || !data.name.trim() || data.name.length > 40 ||
        /[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(data.name)) return respond(400);
    if (!person.window || timestamp - person.window >= 10_000) {
      person.window = timestamp;
      person.requests = 0;
    }
    if (++person.requests > 20) return respond(429);
    if (typeof data.day !== "string" || !/^\d{4}-\d{1,2}-\d{1,2}$/.test(data.day)) return respond(400);
    if (data.day !== person.day) delete person.score;
    if (data.score) {
      const { id, checks, finishedAt, durationMs } = data.score;
      if (typeof id !== "string" || !/^score_[a-z0-9_-]{10,64}$/i.test(id) ||
          !Number.isInteger(checks) || checks < 0 || checks > 4) return respond(400);
      if (!person.score || person.score.checksCompleted < checks) {
        person.score = { userId: id, checksCompleted: checks };
        if (checks === 4 && Number.isSafeInteger(finishedAt) && finishedAt <= timestamp + 60000 &&
            finishedAt >= timestamp - 26 * 3600000) {
          person.score.finishedAt = finishedAt;
          if (Number.isSafeInteger(durationMs) && durationMs > 0 && durationMs <= 26 * 3600000) {
            person.score.durationMs = durationMs;
          }
        }
      }
    }
    const started = status === "training" && (person.status !== status || person.until <= timestamp);
    Object.assign(person, { status, name: data.name.trim(), until: timestamp + lifetime,
      seen: timestamp, finished: Boolean(data.finished), day: data.day });
    if (subscription !== undefined) {
      person.subscription = subscription && { endpoint: subscription.endpoint,
        keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } };
    }
    people.set(device, person);
    if (started && timestamp - person.lastStart >= cooldown) {
      person.lastStart = timestamp;
      for (const friend of people.values()) {
        if (friend === person || !friend.subscription || friend.until > timestamp ||
            (friend.finished && friend.day === data.day)) continue;
        void notify(friend, { name: person.name, started: timestamp });
      }
    }
    const members = [...people.values()].filter(member => member.until > timestamp)
      .map(member => ({ name: member.name, me: person === member, training: member.status === "training",
        start: member.status === "training" && timestamp - member.lastStart < 30_000 ? member.lastStart : 0 }));
    const scores = [...people.values()]
      .filter(member => member !== person && member.score && member.day === data.day)
      .map(member => ({ ...member.score, displayName: member.name }));
    respond(200, { members, scores, day: data.day, key: keys.publicKey, subscribed: Boolean(person.subscription) });
  }

  return createServer(async (request, response) => {
    const respond = (code, payload = {}) => {
      response.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      response.end(JSON.stringify(payload));
    };
    if (request.method === "GET" && request.url === "/health") return respond(200, { ok: true });
    if (request.headers.origin !== origin || request.url !== "/presence") return respond(403);
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Access-Control-Allow-Methods", "POST");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (request.method === "OPTIONS") return respond(204);
    if (request.method !== "POST" || request.headers["content-type"] !== "application/json") return respond(400);
    try {
      let body = "";
      request.setEncoding("utf8");
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 4096) return respond(413);
      }
      update(JSON.parse(body), respond);
    } catch {
      respond(400);
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const keys = process.env.VAPID_PRIVATE_KEY
    ? { privateKey: process.env.VAPID_PRIVATE_KEY, publicKey: process.env.VAPID_PUBLIC_KEY } : undefined;
  createPresence({ groupId: process.env.PRESSURE_GROUP_ID, origin: process.env.PRESSURE_ORIGIN, keys })
    .listen(Number(process.env.PORT || 18745), process.env.PRESSURE_BIND || "127.0.0.1");
}
