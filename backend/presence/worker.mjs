import { DurableObject } from "cloudflare:workers";
import { createRoom, prune, validGroup } from "./room.mjs";

const origin = "https://laiointel-png.github.io";
const noCache = { "Cache-Control": "no-store" };

export class PressureRoom extends DurableObject {
  async publish(data) {
    const storage = this.ctx.storage;
    return this.ctx.blockConcurrencyWhile(async () => {
      const people = await storage.get("people") ?? new Map();
      const update = createRoom({ room: data.room, people });
      const result = update(data, (status, payload = {}) => ({ status, payload }));
      if (result.status === 200) {
        if (await storage.getAlarm() === null) await storage.setAlarm(Date.now() + 3600000);
        await storage.put("people", people);
      }
      return result;
    });
  }

  async alarm() {
    const storage = this.ctx.storage;
    await this.ctx.blockConcurrencyWhile(async () => {
      const people = await storage.get("people") ?? new Map();
      prune(people, Date.now());
      if (!people.size) return storage.deleteAll();
      await storage.setAlarm(Date.now() + 3600000);
      await storage.put("people", people);
    });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const configured = validGroup(env.PRESSURE_GROUP_ID);
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({ ok: configured }, { status: configured ? 200 : 503, headers: noCache });
    }
    const allowed = env.PRESSURE_ORIGIN || origin;
    if (url.pathname !== "/presence" || request.headers.get("Origin") !== allowed) {
      return new Response(null, { status: 403, headers: noCache });
    }
    const headers = {
      ...noCache,
      "Access-Control-Allow-Origin": allowed,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "600",
    };
    const reject = status => new Response(null, { status, headers });
    if (request.method === "OPTIONS") return reject(204);
    if (!configured) return reject(503);
    if (request.method !== "POST" || request.headers.get("Content-Type") !== "application/json" ||
        !request.body) return reject(400);
    const bytes = new Uint8Array(4096);
    let length = 0;
    let data;
    try {
      for await (const chunk of request.body) {
        if (length + chunk.length > bytes.length) return reject(413);
        bytes.set(chunk, length);
        length += chunk.length;
      }
      data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
    } catch {
      return reject(400);
    }
    const input = new TextEncoder().encode("pressure-live:" + env.PRESSURE_GROUP_ID);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
    const room = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    if (data?.room !== room) return reject(403);
    const { status, payload } = await env.ROOM.getByName(room).publish(data);
    return Response.json(payload, { status, headers });
  },
};
