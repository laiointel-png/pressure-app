(() => {
  const ui = id => document.getElementById("pulse-" + id);
  const preference = "pressure.live.v1";
  let connection = null;
  let members = [];
  let scores = [];
  let scoresDay = "";
  let movingUntil = 0;
  let nextPoll = 0;
  let noticeUntil = 0;
  let lastStart = 0;
  let publicKey = "";
  let subscribed = false;
  let pending = false;
  let status = "";
  let signature = "";

  function save() {
    if (connection) localStorage.setItem(preference, JSON.stringify(connection));
    else localStorage.removeItem(preference);
  }

  function serverOrigin(value) {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1"];
    const local = loopback.includes(location.hostname) && loopback.includes(url.hostname);
    if ((!local && url.protocol !== "https:") || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) throw new Error();
    return url.origin;
  }

  function validChecks(checks, total) {
    return Number.isInteger(total) && total >= 1 && total <= 12 &&
      Number.isInteger(checks) && checks >= 0 && checks <= total;
  }

  function readScores(items) {
    if (!Array.isArray(items)) return [];
    const result = [];
    for (const item of items) {
      const { userId, displayName, checksCompleted, checksTotal = 4, finishedAt, durationMs } = item || {};
      if (typeof userId !== "string" || !/^score_[a-z0-9_-]{10,64}$/i.test(userId) ||
          typeof displayName !== "string" || displayName.length > 40 ||
          !validChecks(checksCompleted, checksTotal)) continue;
      const score = { userId, displayName, checksCompleted };
      if (checksTotal !== 4) score.checksTotal = checksTotal;
      if (checksCompleted === checksTotal && Number.isSafeInteger(finishedAt)) {
        score.finishedAt = finishedAt;
        if (Number.isSafeInteger(durationMs) && durationMs > 0) score.durationMs = durationMs;
      }
      result.push(score);
    }
    return result;
  }

  function send(session, activity, extra = {}) {
    const leaving = activity === "leave" || activity === "away";
    const data = { room: session.room, device: session.device, status: activity };
    if (!leaving) {
      const checks = state.todayChecks;
      const total = exercises.length;
      const valid = validChecks(checks, total);
      Object.assign(data, {
        name: state.user.name.trim().split(/\s+/)[0].slice(0, 40),
        day: localDay(), finished: valid && checks === total, ...extra,
      });
      if (valid && session.shareScores && !state.apiBase && workout.day === data.day) {
        data.score = { id: dailyScoreId(), checks };
        if (total !== 4) data.score.total = total;
        if (data.finished) Object.assign(data.score, myFinish());
      }
    }
    return fetch(session.host + "/presence", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      referrerPolicy: "no-referrer", credentials: "omit", redirect: "error", keepalive: leaving,
      signal: AbortSignal.timeout(7000),
    });
  }

  function disconnect() {
    if (!connection) return;
    void send(connection, "leave").catch(() => {});
    if (connection.push) void unsubscribe();
    connection = null;
    save();
    status = "";
    publicKey = "";
    subscribed = false;
    pending = false;
    members = [];
    scores = [];
    lastStart = noticeUntil = nextPoll = 0;
    ui("url").value = "";
    ui("error").textContent = "";
    refresh();
  }

  function render() {
    const friends = members.filter(member => !member.me);
    const training = friends.filter(member => member.training);
    const lead = training[0];
    const label = !connection ? "Niet verbonden" : members.length ? members.length + " online"
      : status === "failed" ? "Offline" : "Verbinden…";
    const ready = Boolean(connection && publicKey);
    const done = !remainingChecks();
    const snapshot = JSON.stringify([state.group.id, state.group.joined, label, friends, done, ready, subscribed, connection?.alerts, scoresDay, scores]);
    if (signature === snapshot) return;
    signature = snapshot;
    ui("stat").textContent = label;
    ui("stat").classList.toggle("online", !!members.length);
    ui("home").textContent = !connection ? "Wie is online? · Verbind je groep"
      : lead ? lead.name + (training.length > 1 ? " en " + (training.length - 1) + " anderen trainen nu" : " traint nu")
      : friends.length ? friends.slice(0, 2).map(member => member.name).join(" en ") +
        (friends.length > 2 ? " +" + (friends.length - 2) : "") + " online"
      : label + " · Bekijk je groep";
    ui("home").classList.toggle("online", !!members.length);
    ui("members").replaceChildren(...friends.sort((first, second) => second.training - first.training).map(member => {
      const row = document.createElement("li");
      const badge = document.createElement("span");
      badge.textContent = member.training ? "Traint nu" : "Online";
      badge.className = member.training ? "training" : "online";
      row.append(member.name, badge);
      return row;
    }));
    ui("note").textContent = !connection ? "Verbind je groep om te zien wie online is. Zonder server kun je via Stand finishtijden delen."
      : !members.length ? "Nog geen livegegevens. Controleer je verbinding."
      : !friends.length ? "Alleen jij bent online. Deel de liveverbinding met je groep."
      : done ? "Je bent klaar voor vandaag. Hoe staat de rest ervoor?"
      : lead ? "Ben jij de volgende?" : "Wie traint er mee?";
    ui("go").textContent = done ? "Dagstand" : lead ? "Train mee" : "Start training";
    ui("setup").hidden = !!connection;
    ui("admin").hidden = Boolean(state.group.joined);
    ui("connected").hidden = !connection;
    if (state.onboardingComplete) refreshScoreViews();
    if (!connection) return;
    ui("host").textContent = connection.host;
    ui("alerts").checked = connection.alerts;
    ui("push").hidden = !connection.alerts || !ready || !("PushManager" in window) ||
      !("Notification" in window) || !("serviceWorker" in navigator);
    ui("push").textContent = subscribed ? "Pushmeldingen uitzetten" : "Ook bij gesloten app";
    ui("info").textContent = !connection.shareScores ? "Ook finishtijden delen? Stop met delen en verbind opnieuw."
      : !connection.alerts ? "Je status blijft zichtbaar, meldingen staan uit."
      : subscribed ? "Pushmeldingen staan aan. Maximaal één per vriend per tien minuten."
      : members.length && !publicKey ? "Je krijgt meldingen zolang Pressure open is. Deze server ondersteunt geen push bij een gesloten app."
      : "Meldingen in de app staan aan." + (ui("push").hidden && ready
        ? " Voor push op iPhone: zet Pressure op je beginscherm en open de app daar." : "");
  }

  function canAlert() {
    return connection?.alerts && remainingChecks() && !document.hidden && !isSheetOpen() &&
      ["home", "group", "rank"].some(screen => screens[screen].classList.contains("active"));
  }

  function alerts() {
    const latest = members.filter(member => !member.me && member.start > lastStart)
      .sort((first, second) => second.start - first.start)[0];
    if (latest) {
      lastStart = latest.start;
      if (canAlert()) {
        ui("toast").hidden = false;
        ui("message").textContent = latest.name + " traint nu. Ben jij de volgende?";
        noticeUntil = Date.now() + 12000;
      }
    }
    if (!canAlert() || noticeUntil <= Date.now() || !members.some(member => member.start === lastStart && !member.me)) {
      ui("toast").hidden = true;
    }
  }

  async function poll(activity) {
    const session = connection;
    pending = true;
    status = activity;
    nextPoll = Date.now() + 5000;
    try {
      const response = await send(session, activity, session.push ? {} : { subscription: null });
      if (session !== connection || document.hidden) return;
      if (response.status === 403 || response.status === 503) {
        disconnect();
        ui("url").value = session.host;
        ui("error").textContent = response.status === 403
          ? "Controleer je actieve groep en de link. De server weigert deze verbinding."
          : "De liveserver is nog niet klaar. Vraag je groepsmaker de verbinding te controleren.";
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (session !== connection || document.hidden) return;
      if (!Array.isArray(result.members) || !result.members.every(member => member &&
          typeof member.name === "string" && member.name.length <= 40) ||
          typeof result.key !== "string") throw new Error();
      members = result.members;
      scoresDay = result.day;
      scores = readScores(result.scores);
      publicKey = result.key;
      subscribed = result.subscribed && session.push;
      alerts();
    } catch {
      if (session !== connection) return;
      members = [];
      publicKey = "";
      status = "failed";
      nextPoll = Date.now() + 8000;
    } finally {
      if (session === connection) {
        pending = false;
        render();
      }
    }
  }

  function refresh() {
    if (connection && (!state.onboardingComplete || connection.group !== state.group.id ||
        connection.user !== state.user.id)) return disconnect();
    if (!canTrack()) movingUntil = 0;
    if (!connection || document.hidden) {
      ui("toast").hidden = true;
      render();
      return;
    }
    const activity = movingUntil > Date.now() && remainingChecks() ? "training" : "online";
    if (!pending && (Date.now() >= nextPoll || (status !== "failed" && status !== activity))) void poll(activity);
    alerts();
    render();
  }

  function openSettings() {
    showScreen("group");
    ui("settings").open = true;
    ui("settings").querySelector("summary").focus();
    ui("settings").scrollIntoView({ block: "nearest" });
  }

  function readLiveLink() {
    const { screen, params } = parseHashRoute();
    if (screen !== "group" || !params.has("live") || !state.onboardingComplete) return;
    history.replaceState(null, "", location.pathname + "#group");
    openSettings();
    if (!connection) ui("url").value = params.get("live");
    else if (params.get("live") !== connection.host) {
      ui("error").textContent = "Andere server? Stop eerst met delen en open de nieuwe link opnieuw.";
    }
  }

  ui("admin").ontoggle = () => { ui("copy-status").textContent = ""; };
  ui("copy-id").onclick = async () => {
    if (state.group.joined) return;
    ui("copy-status").textContent = await copyToClipboard(state.group.id)
      ? "Privé-ID gekopieerd. Plak het alleen in je serverinstellingen."
      : "Kopiëren lukt niet. Controleer je klembordrechten.";
  };

  ui("enable").onclick = async () => {
    ui("error").textContent = "";
    if (!window.isSecureContext || !crypto.randomUUID) {
      ui("error").textContent = "Open Pressure via https om je status te delen.";
      return;
    }
    let host;
    try {
      host = serverOrigin(ui("url").value);
    } catch {
      ui("error").textContent = "Vraag je beheerder om de volledige https://-serverlink.";
      ui("url").focus();
      return;
    }
    const group = state.group.id;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pressure-live:" + group));
    if (group !== state.group.id || connection) return;
    const room = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    connection = { host, room, group, device: crypto.randomUUID(), user: state.user.id, alerts: true, push: false, shareScores: true };
    save();
    refresh();
    ui("alerts").focus();
  };

  async function unsubscribe() {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      await subscription?.unsubscribe();
    } catch {
      ui("error").textContent = "Controleer je meldingsrechten in de browser.";
    }
  }

  async function disablePush() {
    connection.push = subscribed = false;
    save();
    nextPoll = 0;
    refresh();
    await unsubscribe();
  }

  ui("alerts").onchange = () => {
    connection.alerts = ui("alerts").checked;
    if (!connection.alerts && connection.push) void disablePush();
    else save();
    refresh();
  };

  ui("push").onclick = async () => {
    if (subscribed) return disablePush();
    const session = connection;
    ui("push").disabled = true;
    ui("error").textContent = "";
    try {
      if (await Notification.requestPermission() !== "granted") throw new Error();
      await navigator.serviceWorker.register("./sw.js");
      const registration = await navigator.serviceWorker.ready;
      await unsubscribe();
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
      if (session !== connection || !session.alerts) return subscription.unsubscribe();
      const response = await send(session, status === "training" ? "training" : "online", { subscription });
      if (!response.ok || !(await response.json()).subscribed) throw new Error();
      if (session !== connection || !session.alerts) return subscription.unsubscribe();
      session.push = subscribed = true;
      save();
      render();
    } catch {
      ui("error").textContent = "Push is niet gelukt. Controleer je browserrechten. Meldingen in de app blijven werken.";
    } finally {
      ui("push").disabled = false;
    }
  };

  async function share(text) {
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    const copied = await copyToClipboard(text);
    showSheet({ label: "Groepschat", title: copied ? "Bericht gekopieerd" : "Kopieer dit bericht", message: text });
  }

  ui("link").onclick = () => share("Open deze link in je Pressure-groep en tik op ‘Deel mijn status’: " +
    location.origin + location.pathname + "#group?live=" + encodeURIComponent(connection.host));
  ui("share").onclick = () => share((remainingChecks() ? "Ik ga trainen" : "Ik ben klaar") +
    " voor " + state.group.name + ". Wie doet mee vóór " + state.group.deadline + "? " + location.origin + location.pathname);
  ui("home").onclick = () => showScreen("group");
  ui("go").onclick = () => remainingChecks() ? openCamera() : showScreen("rank");
  ui("off").onclick = () => { disconnect(); ui("url").focus(); };
  ui("join").onclick = () => { if (canAlert()) openCamera(); };
  ui("dismiss").onclick = () => { noticeUntil = 0; refresh(); };
  document.querySelector("#notifications-button").onclick = openSettings;
  window.pressurePulse = {
    refresh, disconnect,
    completed() {
      movingUntil = nextPoll = 0;
      refresh();
    },
    connected: () => Boolean(connection?.group === state.group.id && members.length && scoresDay === localDay()),
    scores: () => connection?.group === state.group.id && scoresDay === localDay() ? scores : [],
    moving() {
      if (!connection || !canTrack()) return;
      movingUntil = Date.now() + 15000;
      if (status === "online") refresh();
    },
  };
  document.addEventListener("visibilitychange", () => {
    if (connection && document.hidden) {
      void send(connection, "away").catch(() => {});
      members = [];
      nextPoll = noticeUntil = 0;
    }
    refresh();
  });
  window.addEventListener("storage", event => {
    if (event.key !== preference && event.key !== null) return;
    if (connection && !event.newValue) {
      connection = null;
      members = [];
      scores = [];
      publicKey = "";
      subscribed = pending = false;
      refresh();
    } else if (connection && event.newValue) {
      const updated = JSON.parse(event.newValue);
      if (updated?.device === connection.device) {
        connection.alerts = updated.alerts;
        connection.push = updated.push;
        refresh();
      }
    }
  });
  window.addEventListener("hashchange", readLiveLink);
  try {
    connection = JSON.parse(localStorage.getItem(preference));
    if (connection) serverOrigin(connection.host);
  } catch {
    connection = null;
  }
  refresh();
  readLiveLink();
  setInterval(() => { if (connection && !document.hidden) refresh(); }, 1000);
})();
