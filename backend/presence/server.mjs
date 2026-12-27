import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import webPush from "web-push";
import { createRoom, validGroup } from "./room.mjs";

const site = "https://laiointel-png.github.io/pressure-app/";

export function createPresence({ groupId, origin = new URL(site).origin, now = Date.now,
  keys = webPush.generateVAPIDKeys(), send = webPush.sendNotification.bind(webPush) }) {
  if (!validGroup(groupId)) throw new Error("Set PRESSURE_GROUP_ID to the private group UUID from the team invite.");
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

  const update = createRoom({ room, people, now, publicKey: keys.publicKey, notify });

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
