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

export function validGroup(groupId) {
  return typeof groupId === "string" && /^group_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(groupId);
}

export function prune(people, timestamp) {
  for (const [id, person] of people) {
    if (person.score && timestamp - person.seen > 26 * 3600000) delete person.score;
    if (!person.score && timestamp - person.seen >= (person.subscription ? retention : cooldown)) people.delete(id);
  }
}

export function createRoom({ room, people, now = Date.now, publicKey = "", notify }) {
  function update(data, respond) {
    if (data?.room !== room) return respond(403);
    const { device, status, subscription } = data;
    if (typeof device !== "string" || !/^[\da-f-]{36}$/.test(device) ||
        !["online", "training", "away", "leave"].includes(status) ||
        (subscription != null && (!publicKey || !validSubscription(subscription)))) return respond(400);
    const timestamp = now();
    prune(people, timestamp);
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
    if (data.score) {
      const { id, checks, total = 4, finishedAt, durationMs } = data.score;
      if (typeof id !== "string" || !/^score_[a-z0-9_-]{10,64}$/i.test(id) ||
          !Number.isInteger(total) || total < 1 || total > 12 ||
          !Number.isInteger(checks) || checks < 0 || checks > total) return respond(400);
      const previous = data.day === person.day && person.score;
      if (!previous || (!previous.finishedAt && checks >= previous.checksCompleted)) {
        person.score = { userId: id, checksCompleted: checks };
        if (total !== 4) person.score.checksTotal = total;
        if (checks === total && Number.isSafeInteger(finishedAt) && finishedAt <= timestamp + 60000 &&
            finishedAt >= timestamp - 26 * 3600000) {
          person.score.finishedAt = finishedAt;
          if (Number.isSafeInteger(durationMs) && durationMs > 0 && durationMs <= 26 * 3600000) {
            person.score.durationMs = durationMs;
          }
        }
      }
    } else if (data.day !== person.day) {
      delete person.score;
    }
    const finished = person.score
      ? person.score.checksCompleted === (person.score.checksTotal ?? 4)
      : Boolean(data.finished);
    const started = status === "training" && (person.status !== status || person.until <= timestamp);
    Object.assign(person, { status, name: data.name.trim(), until: timestamp + lifetime,
      seen: timestamp, finished, day: data.day });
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
    return respond(200, { members, scores, day: data.day, key: publicKey, subscribed: Boolean(person.subscription) });
  }

  return update;
}
