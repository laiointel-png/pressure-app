const screens = {
  splash: document.querySelector("#screen-splash"),
  onboard: document.querySelector("#screen-onboard"),
  home: document.querySelector("#screen-home"),
  builder: document.querySelector("#screen-builder"),
  group: document.querySelector("#screen-group"),
  camera: document.querySelector("#screen-camera"),
  rank: document.querySelector("#screen-rank"),
  profile: document.querySelector("#screen-profile"),
  billing: document.querySelector("#screen-billing"),
  create: document.querySelector("#screen-create"),
  success: document.querySelector("#screen-success"),
};

const state = {
  user: {
    id: "user_local",
    name: "Jij",
    email: "",
    initial: "Y",
  },
  supabase: {
    url: "",
    anonKey: "",
    userId: "",
    email: "",
    sessionActive: false,
    ready: false,
  },
  groups: {},
  membersByGroup: {},
  activeGroupId: "",
  group: {
    id: "group_local",
    name: "Jouw Pressure Team",
    deadline: "22:00",
    feeLabel: "EUR 10",
    destinationLabel: "Platform fee, geen cash-out",
    membersCount: 1,
  },
  apiBase: "",
  streak: 0,
  verifiedCount: 0,
  todayChecks: 0,
  activeExerciseIndex: 0,
  visionMode: "local",
  cameraPaused: false,
  cameraUiHidden: true,
  sheetAction: null,
  sheetLastFocus: null,
  paymentSetup: false,
  feeDestination: "platform",
  onboardingMode: "setup",
  onboardingReturnTo: "home",
  onboardingGroupMode: "create",
  sheetSecondaryAction: null,
  lastBackendSyncAt: 0,
  lastBackendGroupSaveAt: 0,
  lastBackendCheckinAt: 0,
  onboardingComplete: false,
  successKind: "workout",
  lastCheckoutSessionId: "",
  stripeCustomerId: "",
  stripeSubscriptionId: "",
  stripePaymentMethodId: "",
  stripeSetupIntentId: "",
  stripeReady: false,
  lastSetupSessionId: "",
  paymentMandateSetup: false,
  createDraftGroupId: "",
  createDraftJoinCode: "",
  createDraftHydrated: false,
  inviteGroupPayload: null,
  apiStatusKind: "bad",
};

const STORAGE_KEY = "pressure.mvp.v1";
const API_BASE_KEY = "pressureApiBase";
const SUPABASE_URL_KEY = "pressureSupabaseUrl";
const SUPABASE_ANON_KEY = "pressureSupabaseAnonKey";
const ONBOARD_DRAFT_KEY = "pressureOnboardingDraftV1";
const CREATE_DRAFT_KEY = "pressureCreateDraftV1";
const LEDGER_STORAGE_KEY = "pressure.ledger.v1";

function loadCreateDraft() {
  try {
    const raw = localStorage.getItem(CREATE_DRAFT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      name: String(parsed.name || "").trim(),
      theme: parsed.theme,
      routine: parsed.routine,
      deadline: String(parsed.deadline || "").trim(),
      feeLabel: String(parsed.feeLabel || "").trim(),
      destinationLabel: String(parsed.destinationLabel || "").trim(),
    };
  } catch {
    return null;
  }
}

function clearCreateDraft() {
  window.clearTimeout(createDraftTimer);
  try {
    localStorage.removeItem(CREATE_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function saveCreateDraft(payload) {
  try {
    localStorage.setItem(CREATE_DRAFT_KEY, JSON.stringify(payload));
  } catch {
    // ignore quota
  }
}

function loadLedgerStore() {
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}

function saveLedgerStore(next) {
  const store = loadLedgerStore();
  const merged = { ...store, ...next };
  try {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore quota
  }
  return merged;
}

function normalizeLedgerEntry(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || raw.entry_id || "").trim() || newId("led");
  const groupId = String(raw.groupId || raw.group_id || "").trim();
  if (!groupId) return null;
  const createdAt = String(raw.createdAt || raw.created_at || "").trim() || new Date().toISOString();
  const kind = String(raw.kind || "note").trim();
  const userId = String(raw.userId || raw.user_id || "").trim();
  const displayName = String(raw.displayName || raw.display_name || "").trim();
  const amountCents = Number(raw.amountCents ?? raw.amount_cents ?? 0) || 0;
  const currency = String(raw.currency || "eur").trim().toLowerCase();
  const description = String(raw.description || "").trim();
  const status = String(raw.status || "ok").trim();
  const paymentIntentId = String(raw.paymentIntentId || raw.payment_intent_id || "").trim();
  return {
    id,
    groupId,
    createdAt,
    kind,
    userId,
    displayName,
    amountCents,
    currency,
    description,
    status,
    paymentIntentId,
  };
}

function ledgerEntriesForGroup(groupId) {
  const store = loadLedgerStore();
  const entries = store?.[groupId];
  return Array.isArray(entries) ? entries.map(normalizeLedgerEntry).filter(Boolean) : [];
}

function upsertLedgerEntryLocal(entry) {
  const normalized = normalizeLedgerEntry(entry);
  if (!normalized) return null;
  const existing = ledgerEntriesForGroup(normalized.groupId);
  const next = [normalized, ...existing.filter((item) => item && item.id !== normalized.id)];
  next.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  saveLedgerStore({ [normalized.groupId]: next.slice(0, 250) });
  return normalized;
}

function loadModel() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveModel(next) {
  const current = loadModel() || {};
  const merged = { ...current, ...next };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors in constrained browser contexts
  }
  return merged;
}

function ensureIds() {
  const previousUserId = String(state.user.id || "");
  const previousGroupId = String(state.group.id || "");
  if (!state.user.id || isLocalSeedUserId(state.user.id)) state.user.id = newId("user");
  if (!state.group.id || isLocalSeedGroupId(state.group.id)) state.group.id = newId("group");

  if (previousUserId && previousUserId !== state.user.id) {
    Object.values(state.membersByGroup || {}).forEach((members) => {
      if (!Array.isArray(members)) return;
      members.forEach((member) => {
        if (member?.userId === previousUserId) member.userId = state.user.id;
      });
    });
  }

  if (previousGroupId && previousGroupId !== state.group.id) {
    const legacyGroup = state.groups?.[previousGroupId];
    if (legacyGroup) {
      state.groups[state.group.id] = { ...legacyGroup, id: state.group.id };
      delete state.groups[previousGroupId];
    }
    const legacyMembers = state.membersByGroup?.[previousGroupId];
    if (legacyMembers) {
      state.membersByGroup[state.group.id] = legacyMembers;
      delete state.membersByGroup[previousGroupId];
    }
  }

  if (!state.activeGroupId || state.activeGroupId === previousGroupId || isLocalSeedGroupId(state.activeGroupId)) {
    state.activeGroupId = state.group.id;
  }
}

function newId(prefix) {
  const uuid =
    globalThis.crypto?.randomUUID?.bind(globalThis.crypto) ||
    (() => `${Date.now().toString(16)}_${Math.random().toString(16).slice(2)}`);
  return `${prefix}_${uuid()}`;
}

function isLocalSeedUserId(id) {
  return ["user_local", "user_demo"].includes(String(id || ""));
}

function isLocalSeedGroupId(id) {
  return ["group_local", "group_demo"].includes(String(id || ""));
}

function normalizeSupabaseUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

function normalizeSupabaseAnonKey(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.length < 20) return "";
  return value;
}

function supabaseConfigured() {
  return Boolean(state.supabase?.url && state.supabase?.anonKey);
}

let supabaseClientPromise = null;
async function getSupabaseClient() {
  if (!supabaseConfigured()) return null;
  if (supabaseClientPromise) return supabaseClientPromise;
  supabaseClientPromise = (async () => {
    const mod = await import("https://esm.sh/@supabase/supabase-js@2");
    return mod.createClient(state.supabase.url, state.supabase.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  })();
  return supabaseClientPromise;
}

async function ensurePoseLandmarker() {
  if (vision.poseLandmarker) return vision.poseLandmarker;
  if (vision.poseLoadPromise) return vision.poseLoadPromise;

  vision.poseLoadPromise = (async () => {
    const visionBase = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32";
    const { FilesetResolver, PoseLandmarker } = await import(`${visionBase}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${visionBase}/wasm`);
    const landmarker = await PoseLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: poseModelUrl,
      },
      runningMode: "VIDEO",
      numPoses: 1,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45,
      outputSegmentationMasks: false,
    });
    vision.poseLandmarker = landmarker;
    return landmarker;
  })();

  try {
    return await vision.poseLoadPromise;
  } catch (error) {
    console.warn("pose_landmarker_init_failed", error);
    vision.poseLandmarker = null;
    return null;
  } finally {
    vision.poseLoadPromise = null;
  }
}

async function refreshSupabaseSession({ silent = true } = {}) {
  const client = await getSupabaseClient();
  if (!client) {
    state.supabase.sessionActive = false;
    state.supabase.ready = false;
    persistCoreState();
    syncSupabaseStatusPill();
    return null;
  }
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    const session = data?.session || null;
    state.supabase.sessionActive = Boolean(session?.access_token);
    state.supabase.userId = String(session?.user?.id || "");
    state.supabase.email = String(session?.user?.email || "");
    state.supabase.ready = true;
    persistCoreState();
    syncSupabaseStatusPill();
    if (!silent && !state.supabase.sessionActive) {
      showSheet({
        label: "Supabase",
        title: "Log in om te syncen",
        message: "Supabase is ingesteld, maar je bent niet ingelogd. Gebruik magic link login in onboarding.",
      });
    }
    return session;
  } catch (error) {
    console.warn("supabase_session_failed", error);
    state.supabase.sessionActive = false;
    state.supabase.ready = false;
    persistCoreState();
    syncSupabaseStatusPill();
    if (!silent) {
      showSheet({
        label: "Supabase",
        title: "Supabase niet bereikbaar",
        message: "Controleer Supabase URL/anon key en probeer opnieuw.",
      });
    }
    return null;
  }
}

function syncSupabaseStatusPill() {
  const pill = document.querySelector("#onboard-supabase-pill");
  if (!(pill instanceof HTMLElement)) return;
  if (!supabaseConfigured()) {
    pill.textContent = "Uit";
    pill.className = "small-pill neutral";
    return;
  }
  if (state.supabase.sessionActive) {
    pill.textContent = "Ingelogd";
    pill.className = "small-pill ok";
    return;
  }
  if (state.supabase.ready) {
    pill.textContent = "Klaar";
    pill.className = "small-pill neutral";
    return;
  }
  pill.textContent = "Ongetest";
  pill.className = "small-pill neutral";
}

function localJoinCodeFromGroupId(groupId) {
  const raw = String(groupId || "").trim();
  if (!raw) return "";
  const normalized = raw.replace(/[^a-z0-9]/gi, "").toLowerCase();
  const tail = normalized.slice(-6) || Math.random().toString(16).slice(2, 8);
  return `code_local_${tail.padStart(6, "0")}`;
}

function ensureLocalJoinCodeForGroupId(groupId) {
  const id = String(groupId || "").trim();
  if (!id) return "";
  const existing = String(state.groups?.[id]?.joinCode || state.groups?.[id]?.join_code || "").trim();
  if (existing && existing !== id) return existing;
  const joinCode = localJoinCodeFromGroupId(id);
  if (!joinCode) return "";
  state.groups[id] = { ...(state.groups[id] || {}), joinCode };
  if (state.group?.id === id) state.group = { ...state.group, joinCode };
  persistCoreState();
  return joinCode;
}

function findLocalGroupByCode(rawCode) {
  const code = String(rawCode || "").trim();
  if (!code) return null;
  if (Object.hasOwn(state.groups, code)) return state.groups[code];
  const groups = Object.values(state.groups || {});
  return groups.find((group) => String(group?.joinCode || group?.join_code || "").trim() === code) || null;
}

function normalizeStoredGroups(value) {
  if (!value) return {};
  if (Array.isArray(value)) {
    return value.reduce((acc, group) => {
      if (group?.id) acc[group.id] = group;
      return acc;
    }, {});
  }
  if (typeof value === "object") return { ...value };
  return {};
}

function normalizeBackendGroup(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = raw.id || raw.group_id || raw.groupId;
  if (!id) return null;
  const joinCode = String(raw.joinCode || raw.join_code || "").trim();
  return {
    id,
    name: raw.name || "Nieuwe groep",
    routine: normalizeRoutine(raw.routine ?? state.groups[id]?.routine),
    deadline: raw.deadline || "22:00",
    feeLabel: raw.feeLabel || raw.fee_label || "EUR 10",
    destinationLabel: raw.destinationLabel || raw.destination_label || "Platform fee, geen cash-out",
    membersCount: Number(raw.membersCount ?? raw.members_count ?? 1) || 1,
    joinCode,
  };
}

function normalizeBackendProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  const userId = String(raw.user_id || raw.userId || raw.id || "").trim();
  if (!userId) return null;
  const name = String(raw.name || "").trim();
  const email = String(raw.email || "").trim();
  const stripeCustomerId = String(raw.stripe_customer_id || raw.stripeCustomerId || "").trim();
  const stripeSubscriptionId = String(raw.stripe_subscription_id || raw.stripeSubscriptionId || "").trim();
  const stripePaymentMethodId = String(raw.stripe_payment_method_id || raw.stripePaymentMethodId || "").trim();
  return { userId, name, email, stripeCustomerId, stripeSubscriptionId, stripePaymentMethodId };
}

function upsertGroup(group) {
  if (!group?.id) return;
  const previous = state.groups[group.id];
  const theme = validTheme(group.theme) ? group.theme : previous?.theme ?? nextTheme();
  state.groups[group.id] = { ...previous, ...group, theme };
  if (state.group.id === group.id) state.group.theme = theme;
}

function normalizeStoredMembers(value) {
  if (!value || typeof value !== "object") return {};
  const next = {};
  Object.entries(value).forEach(([groupId, members]) => {
    if (!groupId) return;
    if (!members || typeof members !== "object") return;
    next[groupId] = { ...members };
  });
  return next;
}

function normalizeMember(raw) {
  if (!raw || typeof raw !== "object") return null;
  const userId = String(raw.userId || raw.user_id || "").trim();
  const groupId = String(raw.groupId || raw.group_id || "").trim();
  if (!userId || !groupId) return null;
  const displayName = String(raw.displayName || raw.display_name || "Lid").trim() || "Lid";
  const initial = String(raw.initial || initialFromName(displayName) || "Y").trim() || "Y";
  return { groupId, userId, displayName, initial };
}

function upsertMemberLocal(member) {
  const normalized = normalizeMember(member);
  if (!normalized) return;
  const bucket = (state.membersByGroup[normalized.groupId] ||= {});
  bucket[normalized.userId] = { ...(bucket[normalized.userId] || {}), ...normalized };
}

function currentGroupMembers() {
  const bucket = state.membersByGroup?.[state.group.id];
  if (!bucket || typeof bucket !== "object") return [];
  return Object.values(bucket).filter((member) => member?.userId);
}

function ensureSelfMemberLocal() {
  upsertMemberLocal({
    groupId: state.group.id,
    userId: state.user.id,
    displayName: state.user.name || "Jij",
    initial: state.user.initial || initialFromName(state.user.name) || "Y",
  });
  const roster = currentGroupMembers();
  if (roster.length) {
    state.group.membersCount = roster.length;
    upsertGroup(state.group);
  }
}

function setActiveGroup(groupId) {
  const next = state.groups[groupId];
  if (!next) return;
  state.group = { ...next, id: groupId };
  state.activeGroupId = groupId;
  ensureSelfMemberLocal();
  persistCoreState();
  syncGroupUI();
  syncLedgerUI();
  syncLedgerFromBackend({ silent: true });
  if (state.apiBase) {
    syncMembersFromBackend({ silent: true });
    syncCheckinsFromBackend({ silent: true });
    const joinCode = String(state.group.joinCode || state.group.join_code || "").trim();
    if (!joinCode) ensureInviteCodeFromBackend(state.group.id, { silent: true });
  }
  updateInvitePreview();
  updateHome();
  updateCamera();
  refreshScoreViews();
}

function sortedGroups() {
  return Object.values(state.groups)
    .filter((group) => group?.id)
    .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "nl"));
}

function initialFromName(name) {
  const trimmed = String(name || "").trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : "Y";
}

function normalizeApiBase(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  return trimmed.replace(/\/+$/, "");
}

function encodeInvitePayload(payload) {
  try {
    const json = JSON.stringify(payload || {});
    const bytes = new TextEncoder().encode(json);
    let binary = "";
    bytes.forEach((byte) => {
      binary += String.fromCharCode(byte);
    });
    const b64 = btoa(binary);
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  } catch {
    return "";
  }
}

function decodeInvitePayload(raw, limit = 2048) {
  try {
    const value = String(raw || "").trim();
    if (!value) return null;
    if (value.length > limit) return null;
    const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.v !== 1) return null;
    return parsed;
  } catch {
    return null;
  }
}

function currentInviteGroupSnapshot({ groupId } = {}) {
  const fallback = state.group || {};
  const id = String(groupId || fallback.id || "").trim();
  if (!id) return null;

  const fromForm = screens.create.classList.contains("active") ? {
    name: document.querySelector("#group-name-input")?.value,
    deadline: document.querySelector("#deadline-input")?.value,
    feeLabel: document.querySelector("#fee-input")?.value,
    destinationLabel: document.querySelector("#destination-input")?.value,
  } : {};

  const name = String(fromForm.name || fallback.name || "Nieuwe groep").trim();
  const deadline = String(fromForm.deadline || fallback.deadline || "22:00").trim();
  const feeLabel = String(fromForm.feeLabel || fallback.feeLabel || "EUR 10").trim();
  const destinationLabel = String(fromForm.destinationLabel || fallback.destinationLabel || "Platform fee, geen cash-out").trim();

  const theme = screens.create.classList.contains("active") ? selectedTheme("create-theme") : fallback.theme;
  const routine = screens.create.classList.contains("active") ? selectedRoutine("create") : normalizeRoutine(fallback.routine);
  return { v: 1, id, theme, routine, name, deadline, feeLabel, destinationLabel };
}

function buildJoinInviteLink({ groupId, joinCode, apiBase = "" } = {}) {
  const code = String(joinCode || groupId || "").trim();
  if (!code) return "";

  const url = new URL(window.location.href);
  url.searchParams.set("join", code);

  const payload = currentInviteGroupSnapshot({ groupId });
  const encoded = encodeInvitePayload(payload);
  if (encoded) url.searchParams.set("g", encoded);
  else url.searchParams.delete("g");

  const normalizedApiBase = normalizeApiBase(apiBase);
  const includeApiBase = normalizedApiBase && !/localhost|127\.0\.0\.1/i.test(normalizedApiBase);
  if (includeApiBase) {
    url.searchParams.set("apiBase", normalizedApiBase);
  } else {
    url.searchParams.delete("apiBase");
  }

  url.hash = "#onboard";
  return url.toString();
}

async function copyToClipboard(text) {
  const value = String(text || "");
  if (!value) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "true");
      textarea.style.position = "fixed";
      textarea.style.top = "-1000px";
      textarea.style.left = "-1000px";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      textarea.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function currentInviteGroupId() {
  const createNew = Boolean(document.querySelector("#create-new-toggle")?.checked);
  if (screens.create.classList.contains("active") && createNew && state.createDraftGroupId) return state.createDraftGroupId;
  return state.group?.id || "";
}

function currentInviteJoinCode() {
  const groupId = currentInviteGroupId();
  if (!groupId) return "";
  const creatingNew = Boolean(document.querySelector("#create-new-toggle")?.checked);
  if (creatingNew && state.createDraftGroupId === groupId) {
    return state.createDraftJoinCode || localJoinCodeFromGroupId(groupId) || groupId;
  }
  const joinCode = String(state.groups?.[groupId]?.joinCode || state.groups?.[groupId]?.join_code || "").trim();
  if (joinCode) return joinCode;
  if (!state.apiBase) return ensureLocalJoinCodeForGroupId(groupId) || groupId;
  return groupId;
}

function syncInviteLinkUI() {
  const groupId = currentInviteGroupId();
  const joinCode = currentInviteJoinCode();
  const link = groupId ? buildJoinInviteLink({ groupId, joinCode, apiBase: state.apiBase }) : "";

  const createInput = document.querySelector("#invite-link-input");
  if (createInput instanceof HTMLInputElement) createInput.value = link;
  const groupInput = document.querySelector("#group-invite-link-input");
  if (groupInput instanceof HTMLInputElement) groupInput.value = link;

  setText("#invite-code", joinCode || "code_...");
  setText("#group-code-pill", joinCode || "code_...");
}

async function copyCurrentInviteLink() {
  const groupId = currentInviteGroupId();
  let joinCode = currentInviteJoinCode();
  if (state.apiBase && groupId && joinCode === groupId) {
    const created = await ensureInviteCodeFromBackend(groupId, { silent: true });
    if (created) joinCode = created;
  }
  if (!state.apiBase && groupId && joinCode === groupId) {
    joinCode = ensureLocalJoinCodeForGroupId(groupId) || joinCode;
  }
  const link = groupId ? buildJoinInviteLink({ groupId, joinCode, apiBase: state.apiBase }) : "";
  if (!link) return;
  const ok = await copyToClipboard(link);
  showSheet({
    label: "Uitnodiging",
    title: ok ? "Link gekopieerd" : "Kopieer de link handmatig",
    message: ok ? `Groepscode: ${joinCode}. Deel de volledige link met je team.` : link,
  });
}

function consumeJoinInviteFromUrl() {
  const url = new URL(window.location.href);
  let join = url.searchParams.get("join")?.trim() || "";
  let apiBase = normalizeApiBase(url.searchParams.get("apiBase") || url.searchParams.get("api") || "");
  let groupPayload = decodeInvitePayload(url.searchParams.get("g") || "");

  if (!join && url.hash) {
    const { params } = parseHashRoute(url.hash);
    join = String(params.get("join") || "").trim();
    apiBase = apiBase || normalizeApiBase(params.get("apiBase") || params.get("api") || "");
    groupPayload = groupPayload || decodeInvitePayload(params.get("g") || "");
  }
  if (!join) return null;

  url.searchParams.delete("join");
  url.searchParams.delete("apiBase");
  url.searchParams.delete("api");
  url.searchParams.delete("g");
  history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);

  return { join, apiBase, groupPayload };
}

function extractJoinInviteFromText(raw) {
  const text = String(raw || "").trim();
  if (!text) return null;

  const maybeUrl = text.startsWith("http://") || text.startsWith("https://") ? text : `https://${text}`;
  if (!/(\?|#).*(^|[?&#])join=/.test(maybeUrl) && !text.includes("/?join=") && !text.includes("&join=")) return null;

  try {
    const url = new URL(maybeUrl);
    const searchJoin = url.searchParams.get("join")?.trim() || "";
    const searchApi = url.searchParams.get("apiBase") || url.searchParams.get("api") || "";
    const searchPayload = decodeInvitePayload(url.searchParams.get("g") || "");

    let hashJoin = "";
    let hashApi = "";
    let hashPayload = null;
    if (!searchJoin && url.hash) {
      const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
      const [, hashQuery = ""] = hash.split("?");
      if (hashQuery) {
        const params = new URLSearchParams(hashQuery);
        hashJoin = params.get("join")?.trim() || "";
        hashApi = params.get("apiBase") || params.get("api") || "";
        hashPayload = decodeInvitePayload(params.get("g") || "");
      }
    }

    const join = searchJoin || hashJoin;
    if (!join) return null;
    const apiBase = normalizeApiBase(searchApi || hashApi || "");
    const groupPayload = searchPayload || hashPayload;
    return { join, apiBase, groupPayload };
  } catch {
    return null;
  }
}

function hydrateOnboardingFromInviteText(rawText) {
  const invite = extractJoinInviteFromText(rawText);
  if (!invite?.join) return null;

  const codeField = document.querySelector("#onboard-group-code");
  if (codeField) codeField.value = invite.join;

  if (invite.apiBase && !state.onboardingComplete) {
    document.querySelector("#onboard-api-base").value = invite.apiBase;
    document.querySelector("#onboard-connections").open = true;
  }

  state.inviteGroupPayload = invite.groupPayload || null;
  return invite;
}

function parseHashRoute(hashValue = window.location.hash) {
  const raw = String(hashValue || "");
  if (!raw || raw === "#") return { screen: "home", params: new URLSearchParams() };
  const trimmed = raw.startsWith("#") ? raw.slice(1) : raw;
  const [screenRaw, queryRaw] = trimmed.split("?");
  const screen = screenRaw || "home";
  const params = new URLSearchParams(queryRaw || "");
  return { screen, params };
}

const api = {
  get base() {
    return state.apiBase;
  },
  async request(path, init) {
    if (!this.base) throw new Error("no_api_base");
    const url = `${this.base}${path}`;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6500);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (!response.ok) {
        let detail = "";
        try {
          const payload = await response.json();
          detail = String(payload?.detail || payload?.error || "").trim();
        } catch {
          detail = "";
        }
        const suffix = detail ? `:${detail}` : "";
        throw new Error(`${response.status}:${path}${suffix}`);
      }
      return response.json();
    } catch (error) {
      if (String(error?.name || "") === "AbortError") throw new Error(`timeout:${path}`);
      throw error;
    } finally {
      window.clearTimeout(timeoutId);
    }
  },
  post(path, body) {
    return this.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  },
  delete(path) {
    return this.request(path, { method: "DELETE" });
  },
  get(path) {
    return this.request(path, { method: "GET" });
  },
};

function setApiStatus(kind, label) {
  const pill = document.querySelector("#api-status-pill");
  if (!pill) return;
  pill.classList.remove("ok", "bad", "neutral");
  pill.classList.add(kind);
  pill.textContent = label;
  state.apiStatusKind = kind;
  syncOnboardingBackendActions();
  syncOnboardingBillingActions();
}

function setProfileApiStatus(kind, label) {
  const pill = document.querySelector("#profile-api-pill");
  if (!pill) return;
  pill.classList.remove("ok", "bad", "neutral");
  pill.classList.add(kind);
  pill.textContent = label;
}

function syncProfileBackendCard() {
  const field = document.querySelector("#profile-api-base");
  if (field instanceof HTMLInputElement) field.value = state.apiBase || "";

  if (!state.apiBase) {
    setProfileApiStatus("neutral", "Local");
    return;
  }

  const last = Math.max(state.lastBackendSyncAt || 0, state.lastBackendGroupSaveAt || 0, state.lastBackendCheckinAt || 0);
  if (last) {
    setProfileApiStatus("ok", `Synced ${formatShortTime(last)}`);
    return;
  }
  setProfileApiStatus("neutral", "Ongetest");
}

function syncOnboardingBackendActions() {
  const container = document.querySelector("#onboard-backend-actions");
  if (!container) return;
  const baseField = document.querySelector("#onboard-api-base");
  const base = normalizeApiBase(baseField?.value || state.apiBase || "");
  const enabled = Boolean(base) && (state.apiStatusKind === "ok" || state.apiStatusKind === "neutral");
  container.classList.toggle("hidden", !enabled);

  const syncButton = document.querySelector("#onboard-sync-groups");
  if (syncButton instanceof HTMLButtonElement) {
    syncButton.disabled = !enabled;
    syncButton.setAttribute("aria-disabled", syncButton.disabled ? "true" : "false");
  }
  const uploadButton = document.querySelector("#onboard-upload-groups");
  if (uploadButton instanceof HTMLButtonElement) {
    uploadButton.disabled = !enabled;
    uploadButton.setAttribute("aria-disabled", uploadButton.disabled ? "true" : "false");
  }

  const syncMembersButton = document.querySelector("#onboard-sync-members");
  if (syncMembersButton instanceof HTMLButtonElement) {
    syncMembersButton.disabled = !enabled;
    syncMembersButton.setAttribute("aria-disabled", syncMembersButton.disabled ? "true" : "false");
  }

  const uploadMembersButton = document.querySelector("#onboard-upload-members");
  if (uploadMembersButton instanceof HTMLButtonElement) {
    uploadMembersButton.disabled = !enabled;
    uploadMembersButton.setAttribute("aria-disabled", uploadMembersButton.disabled ? "true" : "false");
  }
}

function syncOnboardingBillingActions() {
  const container = document.querySelector("#onboard-billing-actions");
  if (!container) return;

  const hint = document.querySelector("#onboard-billing-hint");
  const baseField = document.querySelector("#onboard-api-base");
  const base = normalizeApiBase(baseField?.value || state.apiBase || "");
  const hasBackend = Boolean(base) && (state.apiStatusKind === "ok" || state.apiStatusKind === "neutral");

  const mandateReady = Boolean(state.paymentMandateSetup || state.stripePaymentMethodId);
  const passReady = Boolean(state.stripeSubscriptionId);
  const statusLabel = mandateReady ? "Mandate" : passReady ? "Pass" : "Lokaal";

  const pill = document.querySelector("#onboard-billing-pill");
  if (pill) {
    pill.classList.remove("ok", "bad", "neutral");
    pill.classList.add(hasBackend ? "ok" : "neutral");
    pill.textContent = statusLabel;
  }

  const enabled = Boolean(hasBackend && state.stripeReady);
  container.classList.toggle("hidden", !enabled);
  if (hint) hint.classList.toggle("hidden", !enabled);

  const button = document.querySelector("#onboard-open-billing");
  if (button instanceof HTMLButtonElement) {
    button.disabled = !enabled;
    button.setAttribute("aria-disabled", button.disabled ? "true" : "false");
  }
}

function setStripeStatus(kind, label) {
  const pill = document.querySelector("#stripe-health-pill");
  if (!pill) return;
  pill.classList.remove("ok", "bad", "neutral");
  pill.classList.add(kind);
  pill.textContent = label;
}

function setGroupSyncStatus(kind, label) {
  const pill = document.querySelector("#group-sync-pill");
  if (!pill) return;
  pill.classList.remove("ok", "bad", "neutral");
  pill.classList.add(kind);
  pill.textContent = label;
}

function formatShortTime(value) {
  const timestamp = Number(value || 0);
  if (!timestamp) return "";
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function syncGroupSyncPill() {
  if (!state.apiBase) {
    setGroupSyncStatus("neutral", "Lokaal");
    return;
  }
  if (remoteScores?.scope === scoreScope()) {
    setGroupSyncStatus(remoteScores.failed ? "bad" : "ok", remoteScores.failed ? "Offline" : "Stand " + formatShortTime(remoteScores.at));
    return;
  }
  const last = Math.max(state.lastBackendSyncAt || 0, state.lastBackendGroupSaveAt || 0, state.lastBackendCheckinAt || 0);
  if (last) {
    const label =
      state.lastBackendSyncAt >= state.lastBackendGroupSaveAt && state.lastBackendSyncAt >= state.lastBackendCheckinAt
        ? "Synced"
        : state.lastBackendGroupSaveAt >= state.lastBackendCheckinAt
          ? "Saved"
          : "Check-in";
    setGroupSyncStatus("ok", `${label} ${formatShortTime(last)}`);
    return;
  }
  setGroupSyncStatus("neutral", "Ongetest");
}

async function testApiConnection(rawBase, { silent = false } = {}) {
  const base = normalizeApiBase(rawBase);
  if (!base) {
    setApiStatus("bad", "Offline");
    if (!silent) {
      showSheet({
        label: "API",
        title: "Geen API base ingevuld",
        message: "Zet een URL zoals http://localhost:8001 in om group sync + Stripe endpoints te testen.",
      });
    }
    return;
  }

  setApiStatus("neutral", "Test...");
  try {
    const healthResponse = await fetch(`${base}/api/health`, { method: "GET" });
    if (!healthResponse.ok) throw new Error(`health:${healthResponse.status}`);
    const health = await healthResponse.json();

    let payments = null;
    try {
      const paymentsResponse = await fetch(`${base}/api/payments/health`, { method: "GET" });
      if (paymentsResponse.ok) payments = await paymentsResponse.json();
    } catch {
      payments = null;
    }

    const groupsReady = Boolean(health?.features?.groups);
    const paymentsReady = Boolean(health?.features?.payments);
    const stripeReady = Boolean(payments?.stripe_ready);
    state.stripeReady = stripeReady;
    persistCoreState();
    syncOnboardingBillingActions();

    if (groupsReady && paymentsReady) {
      setApiStatus("ok", stripeReady ? "Stripe OK" : "API OK");
    } else if (groupsReady) {
      setApiStatus("neutral", "Groups OK");
    } else {
      setApiStatus("bad", "Partial");
    }

    if (!silent) {
      showSheet({
        label: "API check",
        title: "Backend bereikbaar",
        message: `Groups: ${groupsReady ? "ok" : "uit"}. Payments: ${paymentsReady ? "ok" : "uit"}. Stripe: ${
          stripeReady ? "ready" : "niet gekoppeld"
        }.`,
      });
    }
  } catch {
    setApiStatus("bad", "Offline");
    state.stripeReady = false;
    persistCoreState();
    syncOnboardingBillingActions();
    if (!silent) {
      showSheet({
        label: "API",
        title: "Backend niet bereikbaar",
        message: "Check of de server draait en CORS toestaat. De app blijft lokaal werken.",
      });
    }
  }
}

const vision = {
  endpoint: window.PRESSURE_VISION_ENDPOINT || localStorage.getItem("pressureVisionEndpoint"),
  stream: null,
  timer: null,
  counter: new RepCounter(),
  error: "",
  pendingFrame: false,
  requesting: false,
  session: 0,
  raf: null,
  lastDetections: [],
  lastPoseLandmarks: [],
  poseLandmarker: null,
  poseLoadPromise: null,
  poseLastVideoTime: -1,
  overlayChanged: false,
  uiKey: "",
  lastRemoteFrame: -Infinity,
};

const poseModelUrl =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

const exerciseLibrary = [
  {
    title: "Goblet squat",
    movement: "squat",
    descend: "Zak rustig door je knieën.",
    short: "Geaccepteerd",
    datasetId: "1760",
    datasetName: "dumbbell goblet squat",
    equipment: "dumbbell",
    target: "quads",
    muscleGroup: "glutes",
    secondaryMuscles: ["hamstrings", "calves"],
    instruction: "Houd de dumbbell bij je borst. Zak door je knieën en kom weer helemaal rechtop.",
    cues: ["Borst blijft hoog", "Heupen zakken naar achteren", "Knieën volgen de tenen"],
  },
  {
    title: "Romanian deadlift",
    movement: "hinge",
    descend: "Schuif je heupen naar achteren.",
    short: "Geaccepteerd",
    datasetId: "1459",
    datasetName: "dumbbell romanian deadlift",
    equipment: "dumbbell",
    target: "glutes",
    muscleGroup: "hamstrings",
    secondaryMuscles: ["lower back"],
    instruction: "Duw je heupen naar achteren met licht gebogen knieën. Houd de gewichten dicht bij je benen en kom weer rechtop.",
    cues: ["Heupen schuiven naar achteren", "Rug blijft lang", "Gewicht blijft dicht bij het lichaam"],
  },
  {
    title: "Push-up",
    movement: "pushup",
    descend: "Buig je ellebogen en zak rustig.",
    short: "Volledige push-ups",
    datasetId: "0662",
    datasetName: "push-up",
    equipment: "body weight",
    target: "pectorals",
    muscleGroup: "triceps",
    secondaryMuscles: ["shoulders", "core"],
    instruction: "Houd je lichaam in één lijn. Buig je ellebogen, laat je borst zakken en druk jezelf weer omhoog.",
    cues: ["Handen onder schouders", "Heupen blijven hoog", "Schouders, heupen en enkels op één lijn"],
  },
  {
    title: "Walking lunge",
    movement: "lunge",
    descend: "Stap uit en buig beide knieën.",
    short: "Vrij na oefening 3",
    datasetId: "1460",
    datasetName: "walking lunge",
    equipment: "body weight",
    target: "glutes",
    muscleGroup: "quadriceps",
    secondaryMuscles: ["hamstrings", "calves"],
    instruction: "Stap uit, buig beide knieën en kom weer rechtop. Wissel van been. Elke stap telt één keer.",
    cues: ["Romp blijft rechtop", "Voorste knie boven de enkel", "Stap gecontroleerd door"],
  },
];

const repChoices = [5, 8, 10, 12, 15, 20, 25, 30];
const maxWorkoutSteps = 12;
const routineTemplates = [
  { id: "full", icon: "💪", name: "Full body", gear: "Met dumbbells", order: ["squat", "hinge", "pushup", "lunge"] },
  { id: "home", icon: "🏠", name: "Thuis", gear: "Zonder gewichten", order: ["air", "pushup", "morning", "lunge"] },
  { id: "legs", icon: "🦵", name: "Benen", gear: "Met dumbbells", order: ["air", "hinge", "lunge", "squat"] },
  { id: "duo", icon: "⚡", name: "Dubbele ronde", gear: "Zonder gewichten", order: ["air", "pushup", "air", "pushup"] },
];
exerciseLibrary.push(
  {
    ...exerciseLibrary[0], id: "air", title: "Air squat", equipment: "body weight", datasetId: null,
    instruction: "Sta met je voeten op schouderbreedte. Zak door je knieën en kom weer helemaal rechtop.",
  },
  {
    ...exerciseLibrary[1], id: "morning", title: "Good morning", equipment: "body weight", datasetId: null,
    instruction: "Houd je knieën licht gebogen, schuif je heupen naar achteren en buig voorover. Kom weer rechtop.",
  },
);
exerciseLibrary.push(...trackedExercises);
const exerciseById = new Map(exerciseLibrary.map(item => [item.id || item.movement, item]));

function templateRoutine(template, reps = 10) {
  return { preset: template.id, steps: template.order.map(id => ({ id, reps })) };
}

function validSteps(steps) {
  return Array.isArray(steps) && steps.length >= 1 && steps.length <= maxWorkoutSteps &&
    steps.every(step => exerciseById.has(step?.id) && repChoices.includes(step.reps));
}

function normalizeRoutine(raw) {
  const steps = raw?.steps;
  if (!validSteps(steps)) return templateRoutine(routineTemplates[0]);
  const template = routineTemplates.find(item => item.id === raw.preset && steps.length === item.order.length &&
    steps.every((step, index) => step.id === item.order[index] && step.reps === steps[0].reps));
  const routine = { preset: template?.id || "custom", steps: steps.map(({ id, reps }) => ({ id, reps })) };
  if (!template && typeof raw.name === "string" && raw.name.trim()) routine.name = raw.name.trim().slice(0, 40);
  return routine;
}

function routineName(routine) {
  return routine.name || routineTemplates.find(item => item.id === routine.preset)?.name || "Eigen routine";
}

function routineLabel(routine) {
  const first = routine.steps[0].reps;
  const amount = routine.steps.every(step => step.reps === first)
    ? routine.steps.length + " × " + first
    : routine.steps.reduce((sum, step) => sum + step.reps, 0) + " reps";
  return routineName(routine) + " · " + amount;
}

function trainingSteps(routine) {
  return routine.steps.map(step => ({ ...exerciseById.get(step.id), reps: step.reps }));
}

let exercises = trainingSteps(normalizeRoutine());

function selectedRoutine(form) {
  return normalizeRoutine(document.getElementById(form + "-routine").routine);
}

function routineGear(routine) {
  return trainingSteps(routine).some(step => step.equipment === "dumbbell") ? "Met dumbbells" : "Zonder gewichten";
}

function showRoutinePicker(form, source, editing) {
  const panel = document.getElementById(form + "-routine");
  const readOnly = editing && state.group.joined;
  const locked = editing && checksFor(state.group) > 0;
  document.getElementById("build-" + form).hidden = Boolean(readOnly);
  if (form === "onboard") document.querySelector("#coach-setup").hidden = Boolean(readOnly);
  panel.open = false;
  panel.routine = normalizeRoutine(source);
  let presetPlan = panel.routine.preset === "custom" ? templateRoutine(routineTemplates[0]) : panel.routine;
  let customPlan = panel.routine.preset === "custom" ? panel.routine : null;
  const option = (value, label) => `<option value="${value}">${label}</option>`;
  const exerciseOptions = Array.from(exerciseById, ([id, item]) => option(id, item.title)).join("");
  const repOptions = repChoices.map(amount => option(amount, amount + "×")).join("");
  panel.innerHTML = `
    <summary><strong>Workout <b></b></strong><small></small></summary>
    <div class="routine-body">
      ${readOnly ? "" : `
        <fieldset class="routine-kind">
          <legend class="sr-only">Hoe wil je je workout maken?</legend>
          <label><input type="radio" name="${form}-kind" value="preset">Kant-en-klaar</label>
          <label class="custom-plan"><input type="radio" name="${form}-kind" value="custom">Zelf maken</label>
        </fieldset>
        <fieldset class="routine-options">
          <legend class="sr-only">Kies je training</legend>
          ${routineTemplates.map(item => `
            <label>
              <input type="radio" name="${form}-plan" value="${item.id}">
              <i aria-hidden="true">${item.icon}</i><strong>${item.name}</strong><small>${item.gear}</small>
            </label>`).join("")}
        </fieldset>
        <fieldset class="routine-amounts">
          <legend>Herhalingen per oefening</legend>
          ${repChoices.map(amount => `<label><input type="radio" name="${form}-amount" value="${amount}">${amount}</label>`).join("")}
        </fieldset>
        <div class="routine-custom">
          <button type="button" class="build-button">＋ Toevoegen en volgorde wijzigen</button>
          <div class="routine-fields"></div>
        </div>`}
      <ol class="routine-order"></ol>
      <div role="status" class="routine-total"></div>
      ${readOnly ? "<p>De groepsmaker kiest de routine.</p>" : ""}
      ${locked ? "<p>Je bent al begonnen. Voor jou gaat een nieuwe routine morgen in.</p>" : ""}
      ${editing && !readOnly && !state.apiBase ? "<p>Deel na het opslaan een nieuwe groepslink met je vrienden.</p>" : ""}
    </div>`;
  function refresh() {
    const routine = panel.routine;
    const custom = routine.preset === "custom" && !readOnly;
    const steps = trainingSteps(routine);
    if (form === "onboard" && !state.onboardingComplete) {
      setText("#skip-onboarding small", custom ? "Met je gekozen workout" : "Zonder account of gewichten");
    }
    panel.querySelector("summary b").textContent = routineLabel(routine);
    const gear = routineGear(routine);
    panel.querySelector("summary small").textContent = readOnly || panel.open ? gear : gear + " · Wijzig workout";
    if (!readOnly) {
      panel.querySelector(`input[value="${custom ? "custom" : "preset"}"]`).checked = true;
      panel.querySelector(`input[value="${presetPlan.preset}"]`).checked = true;
      panel.querySelector(".routine-options").hidden = custom;
      panel.querySelector(".routine-custom").hidden = !custom;
      panel.querySelector(".routine-amounts").hidden = custom;
      panel.querySelector(`input[value="${routine.steps[0].reps}"]`).checked = true;
      if (custom) {
        const fields = panel.querySelector(".routine-fields");
        if (fields.childElementCount !== routine.steps.length) {
          fields.innerHTML = routine.steps.map((step, index) => `
            <div class="routine-step">
              <b>${index + 1}</b>
              <select aria-label="Oefening ${index + 1}" data-index="${index}" data-field="id">${exerciseOptions}</select>
              <select aria-label="Herhalingen oefening ${index + 1}" data-index="${index}" data-field="reps">${repOptions}</select>
            </div>`).join("");
        }
        fields.querySelectorAll("select").forEach(select => {
          select.value = routine.steps[select.dataset.index][select.dataset.field];
        });
      }
    }
    const order = panel.querySelector(".routine-order");
    order.hidden = custom;
    order.innerHTML = steps.map(item => `<li>${item.title}<b>${item.reps}×</b></li>`).join("");
    const total = steps.reduce((sum, item) => sum + item.reps, 0);
    panel.querySelector(".routine-total").textContent = total + " herhalingen · " + (gear === "Met dumbbells" ? "Dumbbells" : "Eigen gewicht");
  }
  panel.querySelector(".build-button")?.addEventListener("click", event => {
    workoutBuilder.open(form, panel.routine, event.currentTarget);
  });
  panel.ontoggle = () => {
    refresh();
    if (panel.open && !panel.closest(".routine-only")) panel.scrollIntoView({ block: "nearest" });
  };
  panel.onchange = event => {
    if (readOnly) return;
    const input = event.target;
    const routine = panel.routine;
    if (input instanceof HTMLSelectElement) {
      const step = routine.steps[input.dataset.index];
      if (input.dataset.field === "reps") step.reps = Number(input.value);
      else step.id = input.value;
    } else if (input.name === form + "-kind") {
      if (input.value === "custom") {
        customPlan ??= normalizeRoutine({ ...presetPlan, preset: "custom" });
        panel.routine = customPlan;
      } else {
        panel.routine = presetPlan;
      }
    } else {
      const template = routineTemplates.find(item => item.id === input.value);
      if (template) {
        presetPlan = templateRoutine(template, routine.steps[0].reps);
        panel.routine = presetPlan;
      } else routine.steps.forEach(step => { step.reps = Number(input.value); });
    }
    refresh();
    if (form === "onboard") scheduleOnboardingDraftSave();
    else {
      scheduleCreateDraftSave();
      updateInvitePreview();
    }
  };
  refresh();
}

function setLiveStatus(message) {
  const liveStatus = document.querySelector("#live-status");
  if (liveStatus) liveStatus.textContent = message;
}

function setText(selector, text) {
  const element = document.querySelector(selector);
  if (element) element.textContent = text;
}

function isSheetOpen() {
  const sheet = document.querySelector("#action-sheet");
  return Boolean(sheet?.classList.contains("open"));
}

function setSheetBackdropState(open) {
  document.querySelectorAll(".screen, .bottom-nav, #pulse-toast").forEach((node) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.id === "action-sheet") return;
    if (open) {
      node.setAttribute("inert", "");
      node.setAttribute("aria-hidden", "true");
    } else {
      node.removeAttribute("inert");
      node.removeAttribute("aria-hidden");
    }
  });
}

function sheetFocusableElements(sheet) {
  if (!(sheet instanceof HTMLElement)) return [];
  const nodes = Array.from(
    sheet.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'),
  );
  return nodes.filter((node) => {
    if (!(node instanceof HTMLElement)) return false;
    if (node.closest("[hidden], [aria-hidden='true']")) return false;
    if (node instanceof HTMLButtonElement) return !node.disabled;
    if (node instanceof HTMLInputElement) return !node.disabled;
    return !node.hasAttribute("disabled");
  });
}

function showSheet({
  label = "Update",
  title,
  message,
  primary = "Ok",
  secondary = "Sluiten",
  onPrimary = null,
  onSecondary = null,
}) {
  const sheet = document.querySelector("#action-sheet");
  if (!sheet) return;

  state.sheetLastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  state.sheetAction = onPrimary;
  state.sheetSecondaryAction = onSecondary;
  setText("#sheet-label", label);
  setText("#sheet-title", title);
  setText("#sheet-message", message);
  setText("#sheet-primary", primary);
  setText("#sheet-secondary", secondary);
  sheet.classList.add("open");
  if (activeCameraScreen()) voiceCoach.stop();
  sheet.setAttribute("aria-hidden", "false");
  setSheetBackdropState(true);
  setLiveStatus(title);

  const primaryButton = document.querySelector("#sheet-primary");
  if (primaryButton instanceof HTMLElement) primaryButton.focus();
}

function closeSheet() {
  const sheet = document.querySelector("#action-sheet");
  if (!sheet) return;
  closeIntelligence();
  const example = document.querySelector("#movement-example");
  releaseExample?.();
  releaseExample = null;
  example.hidden = true;
  example.replaceChildren();
  document.querySelector("#score-copy").hidden = true;
  document.querySelector("#score-copy").value = "";
  document.querySelector("#sheet-secondary").hidden = false;
  sheet.classList.remove("open");
  sheet.setAttribute("aria-hidden", "true");
  setSheetBackdropState(false);
  state.sheetAction = null;
  state.sheetSecondaryAction = null;
  if (state.sheetLastFocus instanceof HTMLElement) state.sheetLastFocus.focus();
  state.sheetLastFocus = null;
  if (activeCameraScreen()) updateTraceGateUI();
}

function resetToLocalSetup(trial = false) {
  window.pressurePulse?.disconnect();
  saveModel({ scoreBook: null });
  state.user = { ...state.user, name: "Jij", email: "", initial: "Y" };
  state.group = { ...state.group, name: "Jouw Pressure Team", deadline: "22:00", feeLabel: "EUR 10", membersCount: 1 };
  state.group.routine = trial ? templateRoutine(routineTemplates.find(item => item.id === "home")) : normalizeRoutine();
  if (trial) state.group.name = "Mijn training";
  state.group.joined = false;
  state.groups = {};
  state.activeGroupId = state.group.id;
  upsertGroup(state.group);
  state.apiBase = "";
  localStorage.removeItem(API_BASE_KEY);
  localStorage.removeItem(ONBOARD_DRAFT_KEY);
  state.paymentSetup = false;
  state.feeDestination = "platform";
  state.onboardingMode = "setup";
  state.onboardingReturnTo = "home";
  state.onboardingComplete = false;
  persistCoreState();
  syncGroupUI();
  syncUserUI();
  syncPaymentModel();
  updateHome();
  updateCamera();
}

function loadOnboardingDraft() {
  try {
    const raw = localStorage.getItem(ONBOARD_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

let onboardingDraftTimer = null;
function scheduleOnboardingDraftSave() {
  if (state.onboardingComplete) return;
  if (onboardingDraftTimer) window.clearTimeout(onboardingDraftTimer);
  onboardingDraftTimer = window.setTimeout(() => {
    onboardingDraftTimer = null;
    const nameField = document.querySelector("#onboard-name");
    const emailField = document.querySelector("#onboard-email");
    const groupField = document.querySelector("#onboard-group-name");
    const groupCodeField = document.querySelector("#onboard-group-code");
    const deadlineField = document.querySelector("#onboard-deadline");
    const feeField = document.querySelector("#onboard-fee");
    const apiBaseField = document.querySelector("#onboard-api-base");
    const supabaseUrlField = document.querySelector("#onboard-supabase-url");
    const supabaseAnonField = document.querySelector("#onboard-supabase-anon");
    const mode = document.querySelector('input[name="onboardGroupMode"]:checked')?.value || "create";

    const payload = {
      version: 1,
      savedAt: Date.now(),
      mode,
      name: String(nameField?.value || "").trim(),
      email: String(emailField?.value || "").trim(),
      groupName: String(groupField?.value || "").trim(),
      theme: selectedTheme("onboard-theme"),
      routine: selectedRoutine("onboard"),
      groupCode: String(groupCodeField?.value || "").trim(),
      deadline: String(deadlineField?.value || "").trim(),
      fee: String(feeField?.value || "").trim(),
      apiBase: normalizeApiBase(String(apiBaseField?.value || "")),
      supabaseUrl: normalizeSupabaseUrl(String(supabaseUrlField?.value || "")),
      supabaseAnonKey: normalizeSupabaseAnonKey(String(supabaseAnonField?.value || "")),
    };

    try {
      localStorage.setItem(ONBOARD_DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // localStorage is best-effort in some preview contexts.
    }
  }, 250);
}

function clearOnboardingDraft() {
  window.clearTimeout(onboardingDraftTimer);
  try {
    localStorage.removeItem(ONBOARD_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function suggestedTeamName() {
  const firstName = document.querySelector("#onboard-name").value.trim().split(/\s+/)[0];
  return firstName && firstName !== "Jij" ? "Team " + firstName : "Mijn team";
}

function updateTeamSuggestion() {
  document.querySelector("#onboard-group-name").placeholder = suggestedTeamName();
}

document.querySelector("#onboard-name").addEventListener("input", updateTeamSuggestion);

function inviteSummary(team) {
  const plan = normalizeRoutine(team.routine);
  return `${routineLabel(plan)} · ${routineGear(plan)}\nDeadline: ${team.deadline} · Afspraak: ${team.feeLabel}`;
}

function previewPastedTeam() {
  const invitation = extractJoinInviteFromText(document.querySelector("#onboard-group-code").value);
  const team = invitation?.groupPayload;
  const local = !invitation?.apiBase && !document.querySelector("#onboard-api-base").value.trim();
  const ready = Boolean(local && team?.name && team?.id);
  setText("#pasted-team", ready ? team.name + "\n" + inviteSummary(team) : "");
  document.querySelector("#pasted-team").classList.toggle("hidden", !ready);
  document.querySelector("#onboard-preview-group").classList.toggle("hidden", ready || local);
}

function enterOnboarding({ mode = "setup", returnTo = "home" } = {}) {
  state.onboardingMode = mode;
  state.onboardingReturnTo = returnTo;
  const invite = state.pendingInvite;
  state.inviteGroupPayload = invite?.groupPayload || null;
  const team = state.inviteGroupPayload;
  const quickJoin = Boolean(invite?.join && team?.name && team?.id && !invite.apiBase && !state.apiBase);
  document.querySelector("#invite-confirm").classList.toggle("hidden", !quickJoin);
  document.querySelector("#onboard-group-mode").classList.toggle("hidden", quickJoin);
  if (quickJoin) {
    setText("#invite-team-name", team.name);
    setText("#invite-team-rules", inviteSummary(team));
  }

  const backButton = document.querySelector("#onboard-back");
  const adding = state.onboardingComplete && mode !== "edit";
  screens.onboard.classList.toggle("adding-team", adding);
  const trial = document.querySelector("#skip-onboarding");
  trial.hidden = adding || quickJoin;
  trial.classList.toggle("reset-settings", mode === "edit");
  if (mode === "edit") document.querySelector("#onboard-form").append(trial);
  else document.querySelector("#onboard-form").prepend(trial);
  if (backButton) backButton.classList.toggle("hidden", !state.onboardingComplete);

  setText("#setup-title", quickJoin ? "Je bent uitgenodigd" : mode === "edit" ? "Profiel en groep" : adding ? "Groep toevoegen" : "Train met vrienden");
  setText("#skip-onboarding strong", mode === "edit" ? "Lokale instellingen wissen" : "Direct proberen");

  const nameField = document.querySelector("#onboard-name");
  const emailField = document.querySelector("#onboard-email");
  const groupField = document.querySelector("#onboard-group-name");
  const groupCodeField = document.querySelector("#onboard-group-code");
  const deadlineField = document.querySelector("#onboard-deadline");
  const feeField = document.querySelector("#onboard-fee");
  const apiBaseField = document.querySelector("#onboard-api-base");
  const supabaseUrlField = document.querySelector("#onboard-supabase-url");
  const supabaseAnonField = document.querySelector("#onboard-supabase-anon");

  const draft = mode === "setup" && !invite?.join ? loadOnboardingDraft() : null;

  const fresh = mode === "setup" && !state.onboardingComplete;
  if (nameField) nameField.value = draft?.name ?? (state.user.name === "Jij" ? "" : state.user.name);
  nameField.closest("label").hidden = adding && Boolean(nameField.value);
  updateTeamSuggestion();
  if (emailField) emailField.value = draft?.email || state.user.email || "";
  if (groupField) groupField.value = draft?.groupName ?? (fresh && state.group.name === "Jouw Pressure Team" ? "" : state.group.name);
  if (groupCodeField) groupCodeField.value = invite?.join || draft?.groupCode || "";
  deadlineField.value = draft?.deadline || state.group.deadline || "22:00";
  if (!deadlineField.value) deadlineField.value = "22:00";
  if (feeField) feeField.value = invite?.groupPayload?.feeLabel || draft?.fee || state.group.feeLabel || "EUR 10";
  if (apiBaseField) apiBaseField.value = adding ? state.apiBase : invite?.apiBase || draft?.apiBase || state.apiBase || "";
  if (supabaseUrlField) supabaseUrlField.value = draft?.supabaseUrl || state.supabase.url || "";
  if (supabaseAnonField) supabaseAnonField.value = state.supabase.anonKey || draft?.supabaseAnonKey || "";

  const chosen = adding ? nextTheme() : draft?.theme ?? state.group.theme;
  showPicker("onboard-theme", validTheme(chosen) ? chosen : 0);
  showRoutinePicker("onboard", mode === "edit" ? state.group.routine : draft?.routine, mode === "edit");
  document.querySelector("#team-rules").open = false;
  updateRulePreview();
  if (adding) groupField.value = "";
  if (invite?.join || mode === "join") state.onboardingGroupMode = "join";
  else if (mode === "edit" || mode === "create") state.onboardingGroupMode = "create";
  else if (draft?.mode === "join" || draft?.mode === "create") state.onboardingGroupMode = draft.mode;
  const prefilledApiBase = normalizeApiBase(invite?.apiBase || draft?.apiBase || state.apiBase || "");
  document.querySelector("#onboard-connections").open = Boolean(invite?.apiBase || (fresh && (prefilledApiBase || supabaseUrlField?.value)));
  refreshStorageNote();
  setOnboardingGroupMode(state.onboardingGroupMode || "create");
  setApiStatus(prefilledApiBase ? "neutral" : "bad", prefilledApiBase ? "Ongetest" : "Offline");
  syncOnboardingBackendActions();
  showScreen("onboard");
  state.pendingInvite = null;
  document.querySelector("#onboard-form").scrollTop = 0;
}

document.querySelector("#invite-change").addEventListener("click", () => {
  state.inviteGroupPayload = null;
  document.querySelector("#invite-confirm").classList.add("hidden");
  document.querySelector("#onboard-group-mode").classList.remove("hidden");
  document.querySelector("#onboard-group-code").value = "";
  document.querySelector("#skip-onboarding").hidden = state.onboardingComplete;
  setText("#setup-title", "Train met vrienden");
  setOnboardingGroupMode("join");
  document.querySelector("#onboard-group-code").focus();
});

document.querySelector("#team-rules").addEventListener("change", updateRulePreview);
document.querySelector("#onboard-group-code").addEventListener("input", () => {
  state.inviteGroupPayload = null;
  previewPastedTeam();
});
document.querySelector("#onboard-api-base").addEventListener("input", previewPastedTeam);

function refreshStorageNote() {
  const connected = document.querySelector("#onboard-api-base").value.trim() ||
    document.querySelector("#onboard-supabase-url").value.trim();
  document.querySelector("#storage-note").classList.toggle("hidden", Boolean(connected));
}

document.querySelector("#onboard-connections").addEventListener("input", refreshStorageNote);

function setOnboardingGroupMode(mode) {
  const next = mode === "join" ? "join" : "create";
  state.onboardingGroupMode = next;
  applyTheme(next === "create" ? selectedTheme("onboard-theme") : state.inviteGroupPayload?.theme);

  const createRadio = document.querySelector("#onboard-group-mode-create");
  const joinRadio = document.querySelector("#onboard-group-mode-join");
  if (createRadio) createRadio.checked = next === "create";
  if (joinRadio) joinRadio.checked = next === "join";

  const createFields = document.querySelector("#onboard-create-fields");
  const joinFields = document.querySelector("#onboard-join-fields");
  if (createFields) createFields.classList.toggle("hidden", next !== "create");
  if (joinFields) joinFields.classList.toggle("hidden", next !== "join" ||
    !document.querySelector("#invite-confirm").classList.contains("hidden"));

  const groupName = document.querySelector("#onboard-group-name");
  const deadline = document.querySelector("#onboard-deadline");
  const fee = document.querySelector("#onboard-fee");
  const groupCode = document.querySelector("#onboard-group-code");

  const creating = next === "create";
  if (!creating) previewPastedTeam();
  const editing = state.onboardingMode === "edit";
  document.querySelector("#team-name-field").hidden = !creating;
  groupName.disabled = !creating;
  groupName.required = creating && editing;
  document.querySelector("#team-name-field small").hidden = editing;
  deadline.disabled = !creating || (editing && Boolean(state.group.joined));
  groupCode.disabled = creating;
  if (deadline) deadline.toggleAttribute("required", next === "create");
  if (fee) fee.toggleAttribute("required", next === "create");
  if (groupCode) groupCode.toggleAttribute("required", next === "join");

  setText("#onboard-submit", next === "join" ? "Meedoen" :
    editing ? "Wijzigingen opslaan" : "Groep maken en starten");
}

function syncNav(activeName) {
  document.querySelectorAll(".bottom-nav button").forEach((button) => {
    const target = button.dataset.screenTarget;
    const active = target === activeName || (button.id === "nav-verify" && activeName === "camera");
    button.classList.toggle("active", active && button.id !== "nav-verify");
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function showScreen(name, preserveForm = false) {
  if (coachSession) closeSheet();
  if (name !== "camera") soloSession = null;
  const screen = screens[name] || screens.home;
  const screenList = Object.values(screens).filter((item) => item && item.classList);
  screenList.forEach((item) => item.classList.remove("active"));
  if (screen && screen.classList) screen.classList.add("active");
  screenList.forEach((item) => {
    try {
      item.scrollTop = 0;
    } catch {
      // ignore
    }
  });

  const hash = name === "home" ? location.pathname : `#${name}`;
  if (name === "home") {
    history.replaceState(null, "", hash);
  } else if (!location.hash.startsWith(`#${name}`)) {
    history.replaceState(null, "", hash);
  }

  toggleAddTeam(false);
  if (name !== "create" && name !== "onboard" && name !== "builder") applyTheme(state.group.theme);
  syncNav(name);
  setLiveStatus(`${name} geopend`);

  if (name === "home" || name === "profile") updateHome();
  if (name === "camera") {
    loadWorkout();
    if (!soloSession && state.todayChecks === exercises.length) {
      state.successKind = "workout";
      showScreen("success");
      return;
    }
    updateCamera();
    startVision();
  } else if (vision.timer) {
    stopVision();
  }
  if (name === "profile") syncUserUI();
  if (name === "profile") syncProfileBackendCard();
  if (name === "billing") {
    setText("#payment-setup-title", state.apiBase ? "Betaalmethode instellen" : "Geen betaling actief");
    document.querySelector("#payment-options").hidden = !state.apiBase;
    document.querySelector("#billing-check-stripe").hidden = !state.apiBase;
    setText("#stripe-health-hint", state.apiBase
      ? "Controleer je betaalverbinding voordat je een betaalmethode instelt."
      : "Betalen staat uit. Je kunt gewoon trainen zonder dat er iets wordt afgeschreven.");
    checkStripeHealth({ silent: true });
    bootstrapBillingScreen();
    syncLedgerFromBackend({ silent: true });
  }
  if (name === "create" && !preserveForm) syncCreateScreenUI();
  if (name === "rank") {
    rankPeriod = "day";
    loadWorkout();
    renderLeaderboard();
    void syncCheckinsFromBackend();
  }
  if (name === "group") {
    loadWorkout();
    syncInviteLinkUI();
    renderMemberList();
    syncGroupSyncPill();
    syncCheckinsFromBackend({ silent: true });
  }
  if (name === "success") syncSuccessScreen();
  if (name === "billing") maybeNotifyBillingCancel();
  if (name === "billing") maybeNotifyBillingSetupCancel();
  if (name === "billing") handleBillingSetupReturnFromHash();

  if (screen instanceof HTMLElement) screen.focus();

  const frame = document.querySelector(".device-frame");
  if (frame) frame.classList.toggle("onboarding", ["onboard", "splash", "builder"].includes(name));
  if (frame) frame.classList.toggle("camera-full", name === "camera");
  if (name === "camera") {
    state.cameraUiHidden = false;
    syncCameraUiVisibility();
  } else if (frame) {
    frame.classList.remove("camera-ui-hidden");
  }
  window.pressurePulse?.refresh();
}

function syncCameraUiVisibility() {
  const frame = document.querySelector(".device-frame");
  if (!frame) return;
  frame.classList.toggle("camera-ui-hidden", Boolean(state.cameraUiHidden));
  document.querySelector("#camera-ui-toggle").setAttribute("aria-expanded", String(!state.cameraUiHidden));
}

let billingBootstrapTimer = null;
let lastBillingBootstrapAt = 0;
function bootstrapBillingScreen({ force = false } = {}) {
  if (!state.apiBase) return;
  if (!state.user?.email) return;
  const now = Date.now();
  if (!force && now - lastBillingBootstrapAt < 60_000) return;
  lastBillingBootstrapAt = now;

  if (billingBootstrapTimer) window.clearTimeout(billingBootstrapTimer);
  billingBootstrapTimer = window.setTimeout(async () => {
    billingBootstrapTimer = null;
    try {
      const needsStripeRehydrate = !(state.stripeCustomerId || state.stripeSubscriptionId || state.stripePaymentMethodId);
      await syncProfileFromBackend({ silent: true });
      if (needsStripeRehydrate) {
        await syncStripeIdsFromEmail({ silent: true });
        await syncProfileFromBackend({ silent: true });
      }
      syncPaymentModel();
    } catch {
      // Silent bootstrap; billing stays local-first.
    }
  }, 50);
}

async function checkStripeHealth({ silent = false } = {}) {
  if (!state.apiBase) {
    setStripeStatus("bad", "Offline");
    state.stripeReady = false;
    persistCoreState();
    syncOnboardingBillingActions();
    if (!silent) {
      showSheet({
        label: "Stripe",
        title: "Geen API base ingesteld",
        message: "Zet in onboarding een backend URL om `/api/payments/health` te checken.",
      });
    }
    return;
  }

  setStripeStatus("neutral", "Test...");
  try {
    const payload = await api.get("/api/payments/health");
    const ready = Boolean(payload?.stripe_ready);
    state.stripeReady = ready;
    persistCoreState();
    syncOnboardingBillingActions();
    const liveDetected = Boolean(payload?.live_key_detected);
    const liveAllowed = Boolean(payload?.live_key_allowed);

    if (ready) {
      setStripeStatus("ok", "Stripe OK");
    } else if (liveDetected && !liveAllowed) {
      setStripeStatus("bad", "Live blocked");
    } else {
      setStripeStatus("neutral", "Lokaal");
    }

    if (!silent) {
      showSheet({
        label: "Stripe",
        title: ready ? "Stripe is ready" : "Stripe niet gekoppeld",
        message: ready
          ? `API version ${payload?.api_version || "?"}. Mode ${payload?.stripe_mode || "?"}.`
          : "Stripe keys ontbreken, deps ontbreken, of live key is geblokkeerd. UI blijft payment-safe.",
      });
    }
  } catch {
    setStripeStatus("bad", "Error");
    state.stripeReady = false;
    persistCoreState();
    syncOnboardingBillingActions();
    if (!silent) {
      showSheet({
        label: "Stripe",
        title: "Check mislukt",
        message: "Backend niet bereikbaar of endpoint faalde. Betaling blijft uitgeschakeld.",
      });
    }
  }
}

function maybeNotifyBillingSetupCancel() {
  const { params } = parseHashRoute();
  if (params.get("setup_cancel") !== "1") return;
  history.replaceState(null, "", "#billing");
  showSheet({
    label: "Mandate",
    title: "Payment method setup geannuleerd",
    message: "Geen probleem. Je kunt later opnieuw starten. Zonder mandate kan de backend geen off-session miss fees verwerken.",
  });
}

function handleBillingSetupReturnFromHash() {
  const { screen, params } = parseHashRoute();
  if (screen !== "billing") return false;
  if (params.get("setup") !== "1") return false;
  const sessionId = (params.get("session_id") || params.get("session") || "").trim();
  if (!sessionId) return false;

  state.lastSetupSessionId = sessionId;
  persistCoreState();
  syncPaymentModel();
  history.replaceState(null, "", "#billing");
  fetchSetupSessionDetails(sessionId);
  return true;
}

async function fetchSetupSessionDetails(sessionId) {
  if (!state.apiBase) return;
  try {
    const payload = await api.get(`/api/payments/checkout-session/${encodeURIComponent(sessionId)}`);
    if (payload?.customer_id) state.stripeCustomerId = String(payload.customer_id);
    if (payload?.setup_intent_id) state.stripeSetupIntentId = String(payload.setup_intent_id);
    persistCoreState();
    syncPaymentModel();

    if (!state.stripeSetupIntentId) return;
    const intent = await api.get(`/api/payments/setup-intent/${encodeURIComponent(state.stripeSetupIntentId)}`);
    if (intent?.customer_id && !state.stripeCustomerId) state.stripeCustomerId = String(intent.customer_id);
    if (intent?.payment_method_id) state.stripePaymentMethodId = String(intent.payment_method_id);
    if (intent?.payment_method_id) state.paymentMandateSetup = true;
    persistCoreState();
    syncPaymentModel();
    upsertProfileToBackend({ silent: true });

    showSheet({
      label: intent?.mode === "stripe" ? "Stripe" : "Lokaal",
      title: "Payment method opgeslagen",
      message: state.stripePaymentMethodId
        ? `Payment method: ${state.stripePaymentMethodId}. Backend kan nu miss fees off-session chargen.`
        : `SetupIntent status: ${intent?.status || "ok"}.`,
    });
  } catch {
    showSheet({
      label: "Mandate",
      title: "Setup return onvolledig",
      message: "We konden de setup session niet ophalen. Check backend, CORS en Stripe keys. Je kunt ook via Customer Portal een payment method toevoegen.",
    });
  }
}

function remainingChecks() {
  return Math.max(0, exercises.length - state.todayChecks);
}

function currentExercise() {
  if (soloSession && activeCameraScreen()) return soloSession.steps[soloSession.index];
  return exercises[state.activeExerciseIndex] || exercises[exercises.length - 1];
}

function formatExerciseValue(value) {
  return String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

function renderCameraCues(exercise) {
  const list = document.querySelector("#camera-cues");
  if (!list) return;

  list.replaceChildren(
    ...(exercise.cues || []).map((cue) => {
      const item = document.createElement("li");
      item.textContent = cue;
      return item;
    }),
  );
}

function localDay(offset = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");
}

let workoutKey = "";
let workout = {};
let soloSession = null;

function loadWorkout() {
  const key = JSON.stringify([state.user.id, state.group.id]);
  const day = localDay();
  if (key === workoutKey && workout.day === day) {
    if (!state.todayChecks && !activeCameraScreen() && workout.source !== state.group.routine) {
      setTrainingRoutine(state.group.routine);
      vision.counter = new RepCounter();
    }
    return;
  }
  if (workoutKey) document.querySelectorAll("#feed-list .feed-row:not([data-empty-feed])").forEach((row) => row.remove());
  const emptyFeed = document.querySelector("#feed-list [data-empty-feed]");
  if (emptyFeed) emptyFeed.hidden = false;
  workoutKey = key;
  const previous = loadModel()?.workouts?.[key];
  workout = { day, lastCompleted: previous?.lastCompleted, sets: [] };
  if (previous?.day === day) {
    if (Array.isArray(previous.sets)) workout.sets = previous.sets.slice(0, maxWorkoutSteps);
    workout.startedAt = previous.startedAt;
    workout.finishedAt = previous.finishedAt;
  }
  state.streak = [day, localDay(-1)].includes(workout.lastCompleted) ? previous.streak : 0;
  state.verifiedCount = previous?.verifiedCount || 0;
  state.todayChecks = previous?.day === day ? previous.checks : 0;
  if (!state.todayChecks && previous?.day === day) workout.routine = normalizeRoutine(previous.routine);
  setTrainingRoutine(state.todayChecks ? previous.routine : state.group.routine);
  state.activeExerciseIndex = Math.min(state.todayChecks, exercises.length - 1);
  vision.counter = new RepCounter();
}

function setTrainingRoutine(source) {
  const next = normalizeRoutine(source);
  if (!state.todayChecks && workout.routine && JSON.stringify(next.steps) !== JSON.stringify(workout.routine.steps)) {
    workout.startedAt = null;
  }
  workout.routine = next;
  workout.source = source;
  exercises = trainingSteps(workout.routine);
}

function saveWorkout() {
  if (state.todayChecks === exercises.length) workout.lastCompleted = workout.day;
  const workouts = loadModel()?.workouts || {};
  workouts[workoutKey] = {
    day: workout.day,
    lastCompleted: workout.lastCompleted,
    startedAt: workout.startedAt,
    finishedAt: workout.finishedAt,
    sets: workout.sets,
    routine: workout.routine,
    checks: state.todayChecks,
    streak: state.streak,
    verifiedCount: state.verifiedCount,
  };
  saveModel({ workouts });
}

function updateExerciseRows() {
  const list = document.querySelector("#exercise-list");
  list.replaceChildren(...exercises.map((exercise, index) => {
    const done = index < state.todayChecks;
    const active = index === state.todayChecks;
    const row = document.createElement("button");
    row.type = "button";
    row.className = "exercise-row " + (done ? "done" : active ? "active" : "locked");
    row.dataset.exerciseIndex = index;
    const gear = exercise.equipment === "body weight" ? "Eigen gewicht" : "Dumbbell";
    row.innerHTML = `
      <span class="step-badge">${done ? "✓" : String(index + 1).padStart(2, "0")}</span>
      <span><strong>${exercise.title}</strong><small>${exercise.reps} herhalingen · ${gear}</small></span>
      <em>${done ? "Klaar" : active ? "Start" : "Voorbeeld"}</em>`;
    if (active) {
      row.setAttribute("aria-current", "step");
      row.id = "current-exercise-row";
      row.querySelector("small").id = "next-exercise-copy";
    }
    row.addEventListener("click", () => handleExerciseClick(index));
    return row;
  }));
}

function updateHome() {
  loadWorkout();
  renderGroupSelector();
  const current = currentExercise();
  const left = remainingChecks();

  setText("#hero-check-count", `${state.todayChecks}/${exercises.length}`);
  setText("#coach-preview", state.todayChecks ? "Bekijk je reps en tempo" :
    state.group.joined ? "Je volgende oefening en groepsdoel" : "Kies een training op tijd en materiaal");
  setText("#home-rank", currentUserRankLabel());
  setText("#profile-streak", String(state.streak));
  setText("#profile-left", left ? `Nog ${left} ${left === 1 ? "oefening" : "oefeningen"} vandaag.` : "Je bent klaar voor vandaag.");
  setText("#profile-misses", String(leaderboardStatsForMember({ userId: state.user.id }).misses));
  setText("#profile-inleg-value", state.group.feeLabel);
  setText("#profile-workouts", String(state.verifiedCount));
  setText("#group-user-status", `${state.todayChecks}/${exercises.length} klaar`);
  setText("#progress-pill", left ? `Nog ${left} te gaan` : "Alles klaar");
  setText("#today-label", left ? `Vandaag · vóór ${state.group.deadline}` : "Vandaag · voltooid");
  setText("#home-title", left ? current.title : "Training klaar!");
  const setup = current.setup || (current.movement === "squat" ? "Begin rechtop, van voren of opzij." :
    current.movement === "pushup" ? "Zet je telefoon laag, voor of naast je. Houd je handen in beeld." :
      "Zet je telefoon naast je en kom helemaal in beeld.");
  setText("#trace-title", routineName(workout.routine));
  setText("#mission-copy", left ? `${current.reps} herhalingen. ${setup}` : "Alle oefeningen zijn afgerond.");
  document.querySelector("#edit-workout").hidden = Boolean(state.group.joined);
  setText("#edit-workout", state.todayChecks ? "Workout voor morgen aanpassen" : "Workout aanpassen");
  document.querySelector("#home-example").hidden = !left;
  setText("#main-cta-label", left ? `Start oefening ${state.activeExerciseIndex + 1}` : "Bekijk resultaat");
  const progress = document.querySelector("#home-progress");
  progress.setAttribute("aria-valuemax", exercises.length);
  progress.setAttribute("aria-valuenow", state.todayChecks);
  progress.style.setProperty("--progress", `${100 * state.todayChecks / exercises.length}%`);
  updateExerciseRows();
}

function syncGroupUI() {
  loadWorkout();
  window.pressurePulse?.refresh();
  document.querySelectorAll(".team-label").forEach(label => {
    label.textContent = groupLabel(state.group);
    label.title = state.group.name;
  });
  setText("#billing-agreement", state.group.feeLabel);
  if (!screens.create.classList.contains("active") && !screens.onboard.classList.contains("active")) {
    applyTheme(state.group.theme);
  }
  setText("#invite-preview-title", state.group.name);
  const action = state.group.joined ? "Bekijk routine" : "Routine wijzigen";
  setText("#group-edit-current", state.group.joined ? "Groep bewerken" : "Groep & deadline");
  setText("#group-routine", action + " · " + routineLabel(normalizeRoutine(state.group.routine)));
  setText("#group-subtitle", `Elke dag vóór ${state.group.deadline}`);
  setText("#home-deadline", state.group.deadline);
  setText("#home-fee", state.group.feeLabel);
  setText("#penalty-home-copy", `Je afspraak is ${state.group.feeLabel} als je de workout niet afrondt voor ${state.group.deadline}. Zonder betaalinstellingen wordt niets afgeschreven.`);
  setText(
    "#group-rules-copy",
    document.querySelector("#penalty-home-copy").textContent,
  );

  if (!screens.create.classList.contains("active")) populateGroupForm();
  renderGroupSelector();
  syncInviteLinkUI();
  syncGroupBackendButtonState();
}

function populateGroupForm() {
  const groupNameInput = document.querySelector("#group-name-input");
  if (groupNameInput) groupNameInput.value = state.group.name;
  const deadlineInput = document.querySelector("#deadline-input");
  if (deadlineInput) deadlineInput.value = state.group.deadline;
  const feeInput = document.querySelector("#fee-input");
  if (feeInput) feeInput.value = state.group.feeLabel;
  const destinationInput = document.querySelector("#destination-input");
  if (destinationInput) destinationInput.value = state.group.destinationLabel;
}

function syncUserUI() {
  setText("#profile-avatar", state.user.initial || "Y");
  setText("#group-user-avatar", state.user.initial || "Y");
}

const teamThemes = [
  { icon: "🔥", name: "Vuur", color: "oranje", accent: "#ff8960" },
  { icon: "🌿", name: "Blad", color: "groen", accent: "#60e6a3" },
  { icon: "🥊", name: "Boksen", color: "rood", accent: "#ff7179" },
  { icon: "🌊", name: "Golf", color: "blauw", accent: "#72caff" },
  { icon: "🚀", name: "Raket", color: "paars", accent: "#c5a1ff" },
  { icon: "⚡", name: "Bliksem", color: "geel", accent: "#ffda69" },
];

function validTheme(index) {
  return Number.isInteger(index) && Boolean(teamThemes[index]);
}

function nextTheme() {
  const groups = sortedGroups();
  const free = teamThemes.findIndex((theme, index) => !groups.some(group => group.theme === index));
  return free < 0 ? groups.length % teamThemes.length : free;
}

function applyTheme(index) {
  const theme = teamThemes[index] || teamThemes[0];
  document.documentElement.style.setProperty("--accent", theme.accent);
  document.documentElement.dataset.teamColor = theme.color;
}

function groupLabel(group) {
  return (teamThemes[group.theme] || teamThemes[0]).icon + " " + group.name;
}

function selectedTheme(picker) {
  return Number(document.querySelector("#" + picker + " input:checked")?.value);
}

function showPicker(picker, selected) {
  const field = document.getElementById(picker);
  field.replaceChildren(field.querySelector("legend"));
  teamThemes.forEach((theme, index) => {
    const label = document.createElement("label");
    label.style.setProperty("--team", theme.accent);
    label.title = theme.name + " · " + theme.color;
    const input = document.createElement("input");
    input.type = "radio";
    input.name = picker;
    input.value = String(index);
    input.checked = selected === index;
    input.setAttribute("aria-label", label.title);
    input.addEventListener("change", () => {
      applyTheme(index);
      if (picker === "create-theme") {
        scheduleCreateDraftSave();
        updateInvitePreview();
      } else {
        scheduleOnboardingDraftSave();
      }
    });
    label.append(input, theme.icon);
    field.append(label);
  });
  applyTheme(selected);
}

function checksFor(group, records = loadModel()?.workouts || {}, day = localDay()) {
  const record = records[JSON.stringify([state.user.id, group.id])];
  if (group.id === state.group.id && workout.day === day) return state.todayChecks;
  return record?.day === day && Number.isInteger(record.checks) ? record.checks : 0;
}

function goalFor(group, records, day = localDay()) {
  const record = records[JSON.stringify([state.user.id, group.id])];
  if (group.id === state.group.id && workout.day === day) return exercises.length;
  return normalizeRoutine(record?.day === day && record.checks ? record.routine : group.routine).steps.length;
}

function renderGroupSelector() {
  const container = document.querySelector("#group-selector-list");
  const groups = sortedGroups();
  const records = loadModel()?.workouts || {};
  const day = localDay();
  let total = 0;
  let completed = 0;
  let finished = 0;
  const rows = groups.map(group => {
    const active = group.id === state.group.id;
    const checks = checksFor(group, records, day);
    const goal = goalFor(group, records, day);
    total += goal;
    completed += checks;
    if (checks === goal) finished++;
    const theme = teamThemes[group.theme] || teamThemes[0];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "team-row";
    button.style.setProperty("--team", theme.accent);
    button.dataset.groupId = group.id;
    button.setAttribute("aria-pressed", String(active));
    const remaining = goal - checks;
    button.innerHTML = `
      <span class="team-icon" aria-hidden="true">${theme.icon}</span>
      <span class="team-copy">
        <strong>${escapeHtml(group.name)}</strong>
        <small>${active ? "Actief · " : ""}${remaining ? remaining + " open · vóór " + escapeHtml(group.deadline) : "Klaar voor vandaag"}</small>
      </span>
      <span class="team-score">${checks}/${goal}<span class="team-track" aria-hidden="true">
        <span style="width:${100 * checks / goal}%"></span>
      </span></span>`;
    button.addEventListener("click", () => {
      if (!active) setActiveGroup(group.id);
      const heading = document.querySelector("#home-title");
      heading.focus({ preventScroll: true });
      document.querySelector(".workout-hero").scrollIntoView({ block: "nearest" });
      setLiveStatus(state.group.name + " actief. " + remainingChecks() + " oefeningen open.");
    });
    return button;
  });
  container.replaceChildren(...rows);
  const open = total - completed;
  document.querySelector("#switch-team").hidden = groups.length < 2;
  const firstName = String(state.user.name || "").trim().split(/\s+/)[0];
  setText("#overview-title", firstName && firstName !== "Jij" ? "Hey " + firstName + "!" : "Vandaag");
  setText("#dashboard-date", new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long" }).format(new Date()));
  setText("#open-total", open ? open + (open === 1 ? " oefening open" : " oefeningen open") : "Alles klaar!");
  setText("#daily-count", completed + "/" + total + " gedaan");
  setText("#group-selector-title", "Mijn groepen (" + groups.length + ")");
  setText("#team-completion", finished + " van " + groups.length + (groups.length === 1 ? " groep klaar" : " groepen klaar"));
  document.querySelector("#all-progress").style.setProperty("--total", (total ? completed / total * 100 : 0) + "%");
}

function toggleAddTeam(open) {
  document.querySelector("#add-team").hidden = !open;
  document.querySelector("#add-toggle").setAttribute("aria-expanded", String(open));
}

function updateRulePreview() {
  const fee = document.querySelector("#onboard-fee").value;
  setText("#rules-preview", fee.replace("EUR ", "€") + " bij missen");
}

function hydrateFromStorage() {
  const stored = loadModel();
  const apiBase =
    window.PRESSURE_API_BASE ||
    localStorage.getItem(API_BASE_KEY) ||
    stored?.apiBase ||
    "";

  if (stored?.user) state.user = { ...state.user, ...stored.user };
  if (stored?.onboardingComplete != null) state.onboardingComplete = Boolean(stored.onboardingComplete);
  state.groups = normalizeStoredGroups(stored?.groups);
  state.membersByGroup = normalizeStoredMembers(stored?.membersByGroup);
  if (stored?.onboardingGroupMode) state.onboardingGroupMode = stored.onboardingGroupMode;
  if (stored?.group) {
    const legacyGroup = normalizeBackendGroup(stored.group) || stored.group;
    if (legacyGroup?.id) state.groups[legacyGroup.id] = { ...state.groups[legacyGroup.id], ...legacyGroup };
  }
  for (const group of sortedGroups()) {
    group.routine = normalizeRoutine(group.routine);
    group.joined = Boolean(group.joined);
    if (!validTheme(group.theme)) group.theme = nextTheme();
  }

  const storedActive = stored?.activeGroupId || stored?.group?.id || "";
  if (storedActive && state.groups[storedActive]) {
    state.activeGroupId = storedActive;
    state.group = { ...state.group, ...state.groups[storedActive], id: storedActive };
  } else if (stored?.group) {
    state.group = { ...state.group, ...stored.group };
  }

  if (stored?.paymentSetup != null) state.paymentSetup = Boolean(stored.paymentSetup);
  if (stored?.feeDestination) state.feeDestination = stored.feeDestination;
  if (stored?.lastBackendSyncAt) state.lastBackendSyncAt = Number(stored.lastBackendSyncAt) || 0;
  if (stored?.lastBackendGroupSaveAt) state.lastBackendGroupSaveAt = Number(stored.lastBackendGroupSaveAt) || 0;
  if (stored?.lastBackendCheckinAt) state.lastBackendCheckinAt = Number(stored.lastBackendCheckinAt) || 0;
  if (stored?.lastCheckoutSessionId) state.lastCheckoutSessionId = String(stored.lastCheckoutSessionId || "");
  if (stored?.stripeCustomerId) state.stripeCustomerId = String(stored.stripeCustomerId || "");
  if (stored?.stripeSubscriptionId) state.stripeSubscriptionId = String(stored.stripeSubscriptionId || "");
  if (stored?.stripePaymentMethodId) state.stripePaymentMethodId = String(stored.stripePaymentMethodId || "");
  if (stored?.stripeSetupIntentId) state.stripeSetupIntentId = String(stored.stripeSetupIntentId || "");
  if (stored?.stripeReady != null) state.stripeReady = Boolean(stored.stripeReady);
  if (stored?.lastSetupSessionId) state.lastSetupSessionId = String(stored.lastSetupSessionId || "");
  if (stored?.paymentMandateSetup != null) state.paymentMandateSetup = Boolean(stored.paymentMandateSetup);
  if (stored?.createDraftGroupId) state.createDraftGroupId = String(stored.createDraftGroupId || "");
  if (stored?.createDraftJoinCode) state.createDraftJoinCode = String(stored.createDraftJoinCode || "");

  state.user.initial = state.user.initial || initialFromName(state.user.name);

  state.apiBase = normalizeApiBase(apiBase);
  if (state.apiBase) localStorage.setItem(API_BASE_KEY, state.apiBase);

  const supaUrl =
    normalizeSupabaseUrl(stored?.supabase?.url) || normalizeSupabaseUrl(localStorage.getItem(SUPABASE_URL_KEY) || "");
  const supaAnon =
    normalizeSupabaseAnonKey(stored?.supabase?.anonKey) ||
    normalizeSupabaseAnonKey(localStorage.getItem(SUPABASE_ANON_KEY) || "");
  state.supabase.url = supaUrl;
  state.supabase.anonKey = supaAnon;
  state.supabase.userId = String(stored?.supabase?.userId || "");
  state.supabase.email = String(stored?.supabase?.email || "");
  state.supabase.sessionActive = Boolean(stored?.supabase?.sessionActive);
  state.supabase.ready = Boolean(stored?.supabase?.ready);

  ensureIds();
  upsertGroup(state.group);
  ensureSelfMemberLocal();
  syncGroupSyncPill();
}

function persistCoreState() {
  saveModel({
    user: state.user,
    supabase: state.supabase,
    groups: state.groups,
    membersByGroup: state.membersByGroup,
    activeGroupId: state.activeGroupId,
    group: state.group,
    paymentSetup: state.paymentSetup,
    feeDestination: state.feeDestination,
    apiBase: state.apiBase,
    onboardingGroupMode: state.onboardingGroupMode,
    lastBackendSyncAt: state.lastBackendSyncAt,
    lastBackendGroupSaveAt: state.lastBackendGroupSaveAt,
    lastBackendCheckinAt: state.lastBackendCheckinAt,
    lastCheckoutSessionId: state.lastCheckoutSessionId,
    stripeCustomerId: state.stripeCustomerId,
    stripeSubscriptionId: state.stripeSubscriptionId,
    stripePaymentMethodId: state.stripePaymentMethodId,
    stripeSetupIntentId: state.stripeSetupIntentId,
    stripeReady: state.stripeReady,
    lastSetupSessionId: state.lastSetupSessionId,
    paymentMandateSetup: state.paymentMandateSetup,
    createDraftGroupId: state.createDraftGroupId,
    createDraftJoinCode: state.createDraftJoinCode,
    onboardingComplete: state.onboardingComplete,
  });
}

let rankPeriod = "day";
let remoteScores = null;
let pendingRefresh = null;

function checkinDate() {
  return localDay().split("-").map(part => part.padStart(2, "0")).join("-");
}

function scoreScope() {
  return JSON.stringify([state.apiBase, state.group.id, state.user.id, localDay()]);
}

function localScoreKey() {
  return JSON.stringify([state.group.id, state.user.id]);
}

function readScoreBook() {
  const saved = loadModel()?.scoreBook;
  return saved?.day === localDay() ? saved : { day: localDay(), groups: {} };
}

function finishDetails(record, checks) {
  const { finishedAt, durationMs } = record || {};
  if (checks !== exercises.length || !Number.isSafeInteger(finishedAt) ||
      finishedAt > Date.now() + 60000 || Date.now() - finishedAt > 26 * 3600000) return {};
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0 || durationMs > 26 * 3600000) return { finishedAt };
  return { finishedAt, durationMs };
}

function myFinish() {
  if (workout.day !== localDay()) return {};
  return finishDetails({ finishedAt: workout.finishedAt, durationMs: workout.finishedAt - workout.startedAt }, state.todayChecks);
}

function finishClock(timestamp) {
  return new Date(timestamp).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function elapsedLabel(duration) {
  if (!duration) return "Duur onbekend";
  const seconds = Math.max(1, Math.round(duration / 1000));
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + " u " : "") + Math.floor(seconds / 60) % 60 + " min " + seconds % 60 + " s";
}

function renderFinishes(selector, roster) {
  const board = document.querySelector(selector);
  const finished = roster.filter(member => member.finishedAt).sort((first, second) => first.finishedAt - second.finishedAt);
  const snapshot = JSON.stringify(finished);
  if (board.dataset.snapshot === snapshot) return;
  board.dataset.snapshot = snapshot;
  board.hidden = !finished.length;
  board.replaceChildren();
  if (!finished.length) return;
  const title = document.createElement("h3");
  title.textContent = "Finish vandaag";
  const list = document.createElement("ol");
  const fastest = Math.min(...finished.map(item => item.durationMs || Infinity));
  for (const member of finished) {
    const row = document.createElement("li");
    const place = finished.findIndex(item => item.finishedAt === member.finishedAt) + 1;
    const name = member.userId === state.user.id ? "Jij" : member.displayName;
    const best = member.durationMs === fastest && finished.length > 1 && finished.every(item => item.durationMs);
    row.innerHTML = `<b>#${place}</b><div><strong>${escapeHtml(name)}</strong>
      <small>${elapsedLabel(member.durationMs)}${best ? " · Snelste" : ""}</small></div>
      <time datetime="${new Date(member.finishedAt).toISOString()}">${finishClock(member.finishedAt)}</time>`;
    list.append(row);
  }
  const note = document.createElement("small");
  note.textContent = "Jouw lokale tijd · duur inclusief pauzes";
  board.append(title, list, note);
}

function dailyCheckins() {
  if (state.apiBase) return remoteScores?.scope === scoreScope() ? remoteScores.rows : [];
  const rows = new Map((readScoreBook().groups[localScoreKey()] || [])
    .filter(item => (item.checksTotal ?? 4) === exercises.length).map(item => [item.userId, item]));
  for (const item of window.pressurePulse?.scores() || []) {
    if ((item.checksTotal ?? 4) !== exercises.length) continue;
    if ((rows.get(item.userId)?.checksCompleted ?? -1) <= item.checksCompleted) rows.set(item.userId, item);
  }
  return [...rows.values()];
}

function dailyScoreId() {
  const book = readScoreBook();
  const key = localScoreKey();
  if (book.ids?.[key]) return book.ids[key];
  book.ids ||= {};
  book.ids[key] = newId("score");
  saveModel({ scoreBook: book });
  return readScoreBook().ids?.[key];
}

function shareScore() {
  loadWorkout();
  if (state.apiBase || !state.todayChecks) {
    renderLeaderboard();
    return;
  }
  const id = dailyScoreId();
  if (!id) {
    return showSheet({ title: "Delen lukt niet", message: "Controleer of je browser gegevens mag opslaan." });
  }
  const name = Array.from(state.user.name.trim()).slice(0, 40).join("") || "Jij";
  const url = new URL(location.pathname, location.origin);
  url.hash = "rank?score=" + encodeInvitePayload({
    v: 1, group: state.group.id, day: localDay(), id, name, checks: state.todayChecks, ...myFinish(),
    ...(exercises.length === 4 ? {} : { total: exercises.length }),
  });
  const link = url.toString();
  if (url.hash.length > "#rank?score=".length + 512) {
    return showSheet({ title: "Scorelink te lang", message: "Gebruik een kortere profielnaam om je stand te delen." });
  }
  showSheet({
    label: "Dagstand delen",
    title: `${name} · ${state.todayChecks}/${exercises.length}`,
    message: "Iedereen met de link kan je naam, groeps-ID en dagscore lezen, inclusief eventuele finishtijd en duur. Deel hem privé. Geen camerabeelden.",
    primary: "Kopieer scorelink",
    secondary: "Annuleren",
    onPrimary: async () => {
      const copied = await copyToClipboard(link);
      showSheet({
        label: "Dagstand",
        title: copied ? "Scorelink gekopieerd" : "Kopieer je scorelink",
        message: copied ? "Plak de link in je groepschat. Deel na je volgende oefening een nieuwe link." : "Selecteer de link en kopieer hem naar je groepschat.",
      });
      if (!copied) {
        const input = document.querySelector("#score-copy");
        input.hidden = false;
        input.value = link;
        input.focus();
        input.select();
      }
    },
  });
}

function scoreNotice(message) {
  showSheet({ label: "Dagstand", title: "Score niet toegevoegd", message });
}

function previewScore(encoded) {
  const score = decodeInvitePayload(encoded, 512);
  if (!score || typeof score.group !== "string" || typeof score.name !== "string" || !score.name.trim() || Array.from(score.name).length > 40 ||
      typeof score.id !== "string" || !/^score_[a-z0-9_-]{10,64}$/i.test(score.id) ||
      !Number.isInteger(score.checks) || score.checks < 1 || score.checks > maxWorkoutSteps) {
    return scoreNotice("Gebruik een volledige scorelink uit Pressure.");
  }
  if (score.day !== localDay()) return scoreNotice("Deze score is niet van vandaag. Vraag een nieuwe link.");
  if (state.onboardingComplete && score.group !== state.group.id && Object.hasOwn(state.groups, score.group)) {
    const group = state.groups[score.group];
    return showSheet({
      label: "Andere groep",
      title: "Wisselen naar " + groupLabel(group) + "?",
      message: "Deze score hoort bij een andere groep. Je huidige voortgang blijft bewaard.",
      primary: "Groep wisselen",
      secondary: "Annuleren",
      onPrimary: () => {
        setActiveGroup(group.id);
        showScreen("rank");
        previewScore(encoded);
      },
    });
  }
  if (!state.onboardingComplete || score.group !== state.group.id) {
    return scoreNotice("Open eerst de juiste groep via de groepslink. Open daarna de scorelink opnieuw.");
  }
  if (state.apiBase) return scoreNotice("Deze groep gebruikt de scores van de gekoppelde server.");
  if ((score.total ?? 4) !== exercises.length || score.checks > exercises.length) {
    return scoreNotice("De score past niet bij het dagdoel. Controleer de laatste groepslink.");
  }
  const scope = scoreScope();
  const key = localScoreKey();
  if (readScoreBook().ids?.[key] === score.id) return scoreNotice("Je eigen stand staat al op de ranglijst.");
  showSheet({
    label: "Gedeelde score",
    title: `${score.name} · ${score.checks}/${exercises.length}`,
    message: `Toevoegen aan de dagstand van ${state.group.name}? Deze score is door een vriend gedeeld en niet gecontroleerd.`,
    primary: "Score toevoegen",
    secondary: "Annuleren",
    onPrimary: () => {
      if (scope !== scoreScope() || (score.total ?? 4) !== exercises.length) return scoreNotice("De dag of de actieve groep is veranderd.");
      const book = readScoreBook();
      const scores = book.groups[key] ||= [];
      const previous = scores.find(item => item.userId === score.id);
      if ((previous?.checksTotal ?? 4) === exercises.length && previous?.checksCompleted >= score.checks) return scoreNotice("Je hebt al dezelfde of een hogere score.");
      if (previous) scores.splice(scores.indexOf(previous), 1);
      scores.push({ userId: score.id, displayName: score.name.trim(), checksCompleted: score.checks,
        checksTotal: exercises.length, shared: true, ...finishDetails(score, score.checks) });
      saveModel({ scoreBook: book });
      if (!dailyCheckins().some(item => item.userId === score.id && item.checksCompleted === score.checks)) {
        return scoreNotice("Opslaan is niet gelukt. Controleer de opslagruimte van je browser.");
      }
      document.querySelector("#score-form").reset();
      document.querySelector("#score-import").open = false;
      showScreen("rank");
      setLiveStatus(`Score van ${score.name} toegevoegd.`);
    },
  });
}

function openScoreRoute() {
  const { screen, params } = parseHashRoute();
  if (screen !== "rank" || !params.has("score")) return false;
  if (isSheetOpen()) closeSheet();
  history.replaceState(null, "", location.pathname + (state.onboardingComplete ? "#rank" : "#onboard"));
  if (state.onboardingComplete) {
    showScreen("rank");
  } else {
    enterOnboarding();
  }
  previewScore(params.get("score"));
  return true;
}

const seedRoster = [];

function memberTone(member) {
  if (member.checksCompleted >= exercises.length) return "done";
  if (member.userId === state.user.id) return "active";
  if (member.checksCompleted === 0) return "warning";
  return "";
}

function memberStatusLabel(member) {
  if (member.checksCompleted >= exercises.length) return "Klaar";
  if (member.userId === state.user.id) return "Nu";
  if (member.checksCompleted === 0) return "Nog niet";
  return "Bezig";
}

function memberSubtitle(member) {
  return `${member.checksCompleted}/${exercises.length} klaar${member.shared ? " · via link" : ""}`;
}

function buildRoster(checkins = []) {
  const localMembers = currentGroupMembers();
  const baseMembers = localMembers.length
    ? localMembers.map((member) => ({
        userId: member.userId,
        displayName: member.displayName,
        initial: member.initial,
        checksCompleted: member.userId === state.user.id ? state.todayChecks : 0,
      }))
    : seedRoster.map((member) => ({ ...member }));

  const base = [...baseMembers];
  if (!base.some((member) => member.userId === state.user.id)) {
    base.unshift({
      userId: state.user.id,
      displayName: state.user.name || "Jij",
      initial: state.user.initial || "Y",
      checksCompleted: state.todayChecks,
    });
  }

  const byId = new Map(base.map((member) => [member.userId, member]));
  Object.assign(byId.get(state.user.id), myFinish());
  checkins.forEach((raw) => {
    const userId = String(raw?.user_id || raw?.userId || "").trim();
    if (!userId) return;
    const checksCompleted = Number(raw?.checks_completed ?? raw?.checksCompleted ?? 0);
    if ((raw.checks_total ?? raw.checksTotal ?? 4) !== exercises.length) return;
    if (!Number.isInteger(checksCompleted) || checksCompleted < 0 || checksCompleted > exercises.length) return;
    const displayName = String(raw?.display_name || raw?.displayName || byId.get(userId)?.displayName || "Lid");
    const initial = String(raw?.initial || byId.get(userId)?.initial || initialFromName(displayName));
    const existing = byId.get(userId);
    const next = {
      userId,
      displayName,
      initial,
      checksCompleted,
      shared: !state.apiBase && raw.shared === true,
      ...finishDetails(raw, checksCompleted),
    };
    byId.set(userId, existing ? { ...existing, ...next } : next);
  });

  return [...byId.values()].sort((a, b) => {
    if (a.userId === state.user.id) return -1;
    if (b.userId === state.user.id) return 1;
    return String(a.displayName).localeCompare(String(b.displayName), "nl");
  });
}

function renderMemberList() {
  const container = document.querySelector("#member-list");
  if (!container) return;

  const roster = buildRoster(dailyCheckins().filter(row => row.user_id !== state.user.id));
  renderFinishes("#group-finish", roster);
  const offline = state.apiBase && remoteScores?.scope === scoreScope() && remoteScores.failed;
  if (state.apiBase) {
    const message = offline ? "Offline · laatst bekende stand" : "De dagstand ververst elke 15 seconden.";
    if (document.querySelector("#group-backend-status").textContent !== message) setGroupBackendStatus(message);
  }
  setText("#group-subtitle", state.apiBase
    ? `${roster.length} ${roster.length === 1 ? "lid" : "leden"} · vóór ${state.group.deadline}`
    : `Elke dag vóór ${state.group.deadline}`);
  const signature = JSON.stringify([state.group.id, state.user.id, roster]);
  if (container.dataset.snapshot === signature) return;
  container.dataset.snapshot = signature;
  container.setAttribute("role", "list");
  container.replaceChildren(
    ...roster.map((member) => {
      const row = document.createElement("article");
      const tone = memberTone(member);
      row.className = `member-row ${tone}`.trim();
      row.setAttribute("role", "listitem");
      const avatarClass = tone === "warning" ? "avatar danger" : "avatar";
      row.innerHTML = `
        <div class="${avatarClass}">${escapeHtml(member.initial || "Y")}</div>
        <div>
          <strong>${member.userId === state.user.id ? "Jij" : escapeHtml(member.displayName)}</strong>
          <span>${memberSubtitle(member)}</span>
        </div>
        <em>${memberStatusLabel(member)}</em>
      `;
      return row;
    }),
  );

  const remaining = roster.filter((member) => member.checksCompleted < exercises.length).length;
  const waiting = roster.some(member => member.userId !== state.user.id && member.checksCompleted < exercises.length);
  document.querySelector("#send-reminder").classList.toggle("hidden", !waiting);
  if (roster.length <= 1) {
    setText("#group-hero-title", remaining ? "Jij bent aan zet" : "Je check is klaar");
    return;
  }
  setText("#group-hero-title", !remaining ? "Iedereen is klaar!" : remaining === 1 ? "Nog één te gaan" : `${remaining} nog niet klaar`);
}

async function upsertCheckinToBackend({ silent = true } = {}) {
  if (!state.apiBase) return false;
  try {
    await api.post("/api/checkins", {
      date: checkinDate(),
      group_id: state.group.id,
      user_id: state.user.id,
      display_name: state.user.name || "Jij",
      initial: state.user.initial || "Y",
      checks_completed: state.todayChecks,
      checks_total: exercises.length,
      verified: state.todayChecks >= exercises.length,
      ...myFinish(),
    });
    state.lastBackendCheckinAt = Date.now();
    persistCoreState();
    syncGroupSyncPill();
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Check-in save failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. UI blijft lokaal werken.",
      });
    }
    return false;
  }
}

async function upsertMemberToBackend(member, { silent = true } = {}) {
  if (!state.apiBase) return false;
  const normalized = normalizeMember(member);
  if (!normalized) return false;
  try {
    await api.post("/api/members", {
      group_id: normalized.groupId,
      user_id: normalized.userId,
      display_name: normalized.displayName,
      initial: normalized.initial,
    });
    state.lastBackendGroupSaveAt = Date.now();
    persistCoreState();
    syncGroupSyncPill();
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Member save failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. Local roster blijft leidend.",
      });
    }
    return false;
  }
}

async function upsertMemberToPersistence(member, { silent = true } = {}) {
  const supa = await upsertMemberToSupabase(member, { silent: true });
  const backend = await upsertMemberToBackend(member, { silent: true });
  if (!silent && !(supa || backend)) {
    showSheet({
      label: "Sync",
      title: "Geen persistence actief",
      message: "Zet Supabase (auth) of een API base aan om leden te syncen. Local roster blijft leidend.",
    });
  }
  return supa || backend;
}

async function upsertMemberToSupabase(member, { silent = true } = {}) {
  const normalized = normalizeMember(member);
  if (!normalized) return false;
  if (!supabaseConfigured()) return false;
  const session = await refreshSupabaseSession({ silent: true });
  if (!session) return false;
  try {
    const client = await getSupabaseClient();
    if (!client) return false;
    const payload = {
      group_id: normalized.groupId,
      user_id: normalized.userId,
      display_name: normalized.displayName,
      initial: normalized.initial,
      created_by: state.user.id,
    };
    const { error } = await client.from("members").upsert(payload, { onConflict: "group_id,user_id" });
    if (error) throw error;
    return true;
  } catch (error) {
    console.warn("supabase_member_upsert_failed", error);
    if (!silent) {
      showSheet({
        label: "Supabase",
        title: "Member sync mislukt",
        message: "Supabase write faalde. Check RLS policies en of je ingelogd bent.",
      });
    }
    return false;
  }
}

async function syncMembersFromBackend({ silent = true } = {}) {
  if (!state.apiBase) return [];
  try {
    const groupId = state.group.id;
    const payload = await api.get(`/api/members/${encodeURIComponent(groupId)}`);
    if (groupId !== state.group.id) return [];
    const members = Array.isArray(payload?.members) ? payload.members : [];
    members.map(normalizeMember).filter(Boolean).forEach(upsertMemberLocal);

    const roster = currentGroupMembers();
    if (roster.length) {
      state.group.membersCount = roster.length;
      upsertGroup(state.group);
    }
    state.lastBackendSyncAt = Date.now();
    persistCoreState();
    syncGroupUI();
    syncGroupSyncPill();
    return members;
  } catch {
    if (!silent) {
      showSheet({
        label: "Sync",
        title: "Members sync mislukt",
        message: "Backend niet bereikbaar of CORS blokkeert `/api/members/...`. Local roster blijft leidend.",
      });
    }
    return [];
  }
}

function mergeIfEmpty(currentValue, nextValue) {
  const current = String(currentValue || "").trim();
  const next = String(nextValue || "").trim();
  if (current) return currentValue;
  return next || currentValue;
}

async function upsertProfileToBackend({ silent = true } = {}) {
  if (!state.apiBase) return false;
  const userId = state.user?.id;
  if (!userId) return false;
  try {
    await api.post("/api/profiles", {
      user_id: userId,
      name: state.user?.name || "",
      email: state.user?.email || "",
      stripe_customer_id: state.stripeCustomerId || "",
      stripe_subscription_id: state.stripeSubscriptionId || "",
      stripe_payment_method_id: state.stripePaymentMethodId || "",
    });
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Profile save failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. Local storage blijft leidend.",
      });
    }
    return false;
  }
}

async function syncProfileFromBackend({ silent = true } = {}) {
  if (!state.apiBase) return false;
  const userId = state.user?.id;
  if (!userId) return false;
  try {
    const payload = await api.get(`/api/profiles/${encodeURIComponent(userId)}`);
    const normalized = normalizeBackendProfile(payload?.profile);
    if (!normalized) return false;

    state.user = {
      ...state.user,
      name: mergeIfEmpty(state.user?.name, normalized.name),
      email: mergeIfEmpty(state.user?.email, normalized.email),
      initial: initialFromName(mergeIfEmpty(state.user?.name, normalized.name)),
    };
    state.stripeCustomerId = mergeIfEmpty(state.stripeCustomerId, normalized.stripeCustomerId);
    state.stripeSubscriptionId = mergeIfEmpty(state.stripeSubscriptionId, normalized.stripeSubscriptionId);
    state.stripePaymentMethodId = mergeIfEmpty(state.stripePaymentMethodId, normalized.stripePaymentMethodId);
    if (state.stripePaymentMethodId) state.paymentMandateSetup = true;

    persistCoreState();
    syncUserUI();
    syncPaymentModel();
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Profile sync failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. Local storage blijft leidend.",
      });
    }
    return false;
  }
}

let profileSaveTimer = null;
function scheduleProfileSave() {
  if (!state.apiBase) return;
  if (profileSaveTimer) window.clearTimeout(profileSaveTimer);
  profileSaveTimer = window.setTimeout(() => {
    profileSaveTimer = null;
    upsertProfileToBackend({ silent: true });
  }, 600);
}

async function syncCheckinsFromBackend({ silent = true } = {}) {
  if (!state.apiBase) return [];
  const scope = scoreScope();
  if (pendingRefresh?.scope === scope) return pendingRefresh.promise;
  const groupId = state.group.id;
  const date = checkinDate();
  const request = async () => {
    try {
      const payload = await api.request(`/api/checkins/${encodeURIComponent(groupId)}/today?day=${date}`, { cache: "no-store" });
      if (scope !== scoreScope()) return [];
      if (payload?.group_id !== groupId || payload.date !== date || !Array.isArray(payload.checkins)) {
        throw new Error("invalid_daily_scores");
      }
      const rows = payload.checkins.filter(row => row?.group_id === groupId && row.date === date);
      remoteScores = { scope, rows, at: Date.now() };
    } catch {
      if (scope !== scoreScope()) return [];
      remoteScores = { scope, rows: dailyCheckins(), failed: true };
      if (!silent) scoreNotice("De server is niet bereikbaar. Probeer het later opnieuw.");
    }
    syncGroupSyncPill();
    refreshScoreViews();
    return remoteScores.failed ? [] : remoteScores.rows;
  };
  const promise = request();
  pendingRefresh = { scope, promise };
  try {
    return await promise;
  } finally {
    if (pendingRefresh?.promise === promise) pendingRefresh = null;
  }
}

function refreshScoreViews() {
  setText("#home-rank", currentUserRankLabel());
  if (screens.group.classList.contains("active")) renderMemberList();
  if (screens.rank.classList.contains("active")) renderLeaderboard();
}

function refreshVisibleScores() {
  if (document.hidden || !state.onboardingComplete || isSheetOpen()) return;
  const viewingScores = screens.rank.classList.contains("active") || screens.group.classList.contains("active");
  if (!viewingScores && !screens.home.classList.contains("active")) return;
  if (workout.day !== localDay()) {
    updateHome();
    refreshScoreViews();
  }
  if (viewingScores && state.apiBase) void syncCheckinsFromBackend();
}

function syncSuccessScreen() {
  const label = document.querySelector("#success-label");
  const title = document.querySelector("#success-title");
  const copy = document.querySelector("#success-copy");
  const fee = document.querySelector("#success-fee");
  const streak = document.querySelector("#success-streak");

  const kind = state.successKind || "workout";
  document.querySelector("#coach-result").classList.toggle("hidden",
    kind !== "workout" || state.todayChecks !== exercises.length);
  document.querySelector("#success-share").classList.toggle("hidden",
    kind !== "workout" || Boolean(state.apiBase) || state.todayChecks !== exercises.length);
  const nextButton = document.querySelector("#success-next-team");
  const records = loadModel()?.workouts || {};
  const next = sortedGroups().find(group => group.id !== state.group.id && checksFor(group, records) < goalFor(group, records));
  nextButton.classList.toggle("hidden", kind !== "workout" || !next);
  nextButton.textContent = next ? "Verder met " + groupLabel(next) : "";
  nextButton.onclick = () => {
    if (!next) return;
    setActiveGroup(next.id);
    showScreen("home");
  };
  if (kind === "pass") {
    if (label) label.textContent = "Pressure Pass";
    if (title) title.textContent = "Checkout gelukt";
    if (copy) {
      copy.textContent = state.lastCheckoutSessionId
        ? `Je abonnement is gestart. Session: ${state.lastCheckoutSessionId}.`
        : "Je abonnement is gestart. Je groep kan nu miss fees off-session verwerken.";
    }
    if (fee) fee.textContent = "EUR 0";
    if (streak) streak.textContent = String(state.streak);
    return;
  }

  if (label) label.textContent = "Workout telt";
  if (title) title.textContent = `${exercises.length}/${exercises.length} klaar`;
  setText("#success-share", `Deel mijn stand · ${state.todayChecks}/${exercises.length}`);
  if (copy) copy.textContent = next ? "Deze groep is klaar. Je kunt verder met je volgende groep." : "Alle groepen zijn klaar voor vandaag. Tot morgen!";
  const finish = myFinish();
  if (copy && finish.finishedAt) copy.textContent = "Klaar om " + finishClock(finish.finishedAt) + " · " + elapsedLabel(finish.durationMs) + " inclusief pauzes.";
  if (fee) fee.textContent = "EUR 0";
  if (streak) streak.textContent = String(state.streak);
}

function maybeNotifyBillingCancel() {
  const { params } = parseHashRoute();
  if (params.get("cancel") !== "1") return;
  history.replaceState(null, "", "#billing");
  showSheet({
    label: "Checkout",
    title: "Checkout geannuleerd",
    message: "Geen probleem. Je kunt later opnieuw starten. Zonder afgeronde checkout blijft betaling uitgeschakeld.",
  });
}

function handleCheckoutReturnFromHash() {
  const { screen, params } = parseHashRoute();
  if (screen !== "success") return false;
  const kind = (params.get("kind") || "").trim().toLowerCase();
  if (kind !== "pass") return false;

  state.successKind = "pass";
  const sessionId = (params.get("session_id") || params.get("session") || "").trim();
  if (sessionId) state.lastCheckoutSessionId = sessionId;
  state.paymentSetup = true;
  persistCoreState();
  syncPaymentModel();
  history.replaceState(null, "", "#success");
  if (sessionId) fetchCheckoutSessionDetails(sessionId);
  return true;
}

async function fetchCheckoutSessionDetails(sessionId) {
  if (!state.apiBase) return;
  try {
    const payload = await api.get(`/api/payments/checkout-session/${encodeURIComponent(sessionId)}`);
    if (payload?.customer_id) state.stripeCustomerId = String(payload.customer_id);
    if (payload?.subscription_id) state.stripeSubscriptionId = String(payload.subscription_id);
    persistCoreState();
    syncPaymentModel();
    upsertProfileToBackend({ silent: true });
  } catch {
    // optional enrichment for portal access
  }
}

async function openCustomerPortal() {
  if (!state.apiBase) {
    showSheet({
      label: "Stripe",
      title: "Geen API base ingesteld",
      message: "Zet in onboarding een backend URL om het customer portal endpoint te gebruiken.",
    });
    return;
  }

  const button = document.querySelector("#billing-open-portal");
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.textContent = "Portal laden...";
  }

  try {
    const email = state.user.email || "";
    const returnUrl = `${window.location.origin}${window.location.pathname}#billing`;
    const payload = await api.post("/api/payments/customer-portal", {
      stripe_customer_id: state.stripeCustomerId,
      email,
      return_url: returnUrl,
    });

    const portalUrl = payload?.portal_url;
    showSheet({
      label: payload?.mode === "stripe" ? "Stripe" : "Backend",
      title: "Customer portal klaar",
      message: portalUrl ? "Open Stripe portal om je abonnement en payment method te beheren." : "Geen portal URL ontvangen.",
      primary: "Open portal",
      secondary: "Sluiten",
      onPrimary: () => {
        if (portalUrl) openExternalUrl(portalUrl);
      },
    });
  } catch {
    showSheet({
      label: "Stripe",
      title: "Portal mislukt",
      message: "Backend endpoint faalde of Stripe is niet ready. Je abonnement is niet gewijzigd.",
    });
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.textContent = "Beheer abonnement (Stripe)";
    }
  }
}

async function syncStripeIdsFromEmail({ silent = false } = {}) {
  if (!state.apiBase) {
    if (!silent) {
      showSheet({
        label: "Stripe",
        title: "Geen API base ingesteld",
        message: "Zet in onboarding een backend URL om Stripe IDs te syncen.",
      });
    }
    return null;
  }

  const email = (state.user.email || "").trim();
  if (!email) {
    if (!silent) {
      showSheet({
        label: "Stripe",
        title: "Geen email bekend",
        message: "Vul een email in bij Profiel of onboarding zodat we je Stripe customer kunnen opzoeken.",
      });
    }
    return null;
  }

  const button = silent ? null : document.querySelector("#billing-sync-stripe");
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.textContent = "Syncen...";
  }

  try {
    const payload = await api.get(`/api/payments/customer-lookup?email=${encodeURIComponent(email)}`);
    const customerId = String(payload?.customer_id || "").trim();
    const subscriptionId = String(payload?.subscription_id || "").trim();

    if (customerId) state.stripeCustomerId = customerId;
    if (subscriptionId) state.stripeSubscriptionId = subscriptionId;

    persistCoreState();
    syncPaymentModel();
    upsertProfileToBackend({ silent: true });

    if (!silent) {
      showSheet({
        label: payload?.mode === "stripe" ? "Stripe" : "Backend",
        title: customerId ? "Stripe IDs gesynced" : "Geen Stripe customer gevonden",
        message: customerId
          ? `Customer: ${customerId}${subscriptionId ? ` • Sub: ${subscriptionId}` : ""}.`
          : "Controleer of je checkout met hetzelfde email adres is afgerond.",
      });
    }

    return { customerId, subscriptionId, mode: payload?.mode || "local" };
  } catch {
    if (!silent) {
      showSheet({
        label: "Stripe",
        title: "Sync mislukt",
        message: "Backend niet bereikbaar of endpoint faalde. Probeer opnieuw na een health check.",
      });
    }
    return null;
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.textContent = "Sync Stripe IDs via email";
    }
  }
}

function syncCreateScreenUI() {
  screens.create.classList.remove("routine-only");
  const createNewToggle = document.querySelector("#create-new-toggle");
  const title = document.querySelector("#create-title");
  const label = document.querySelector("#screen-create .create-hero .section-label");
  const headline = document.querySelector("#screen-create .create-hero h1");
  const submit = document.querySelector('#create-group-form button[type="submit"]');
  const deleteButton = document.querySelector("#create-delete-group");
  const creatingNew = Boolean(createNewToggle?.checked);

  if (creatingNew && !state.createDraftGroupId) state.createDraftGroupId = newId("group");
  if (creatingNew && !state.createDraftJoinCode && state.createDraftGroupId) {
    state.createDraftJoinCode = localJoinCodeFromGroupId(state.createDraftGroupId);
  }
  if (!creatingNew) {
    state.createDraftGroupId = "";
    state.createDraftJoinCode = "";
    state.createDraftHydrated = false;
    clearCreateDraft();
  }

  if (creatingNew && !state.createDraftHydrated) {
    const draft = loadCreateDraft();
    document.querySelector("#create-group-form").reset();
    document.querySelector("#create-new-toggle").checked = true;
    const nameField = document.querySelector("#group-name-input");
    const deadlineField = document.querySelector("#deadline-input");
    const feeField = document.querySelector("#fee-input");
    const destinationField = document.querySelector("#destination-input");

    if (draft) {
      if (nameField instanceof HTMLInputElement && draft.name) nameField.value = draft.name;
      if (draft.deadline) deadlineField.value = draft.deadline;
      if (feeField instanceof HTMLSelectElement && draft.feeLabel) feeField.value = draft.feeLabel;
      if (destinationField instanceof HTMLSelectElement && draft.destinationLabel) destinationField.value = draft.destinationLabel;
    }

    state.createDraftHydrated = true;
  }

  if (!creatingNew) populateGroupForm();
  const deadlineInput = document.querySelector("#deadline-input");
  deadlineInput.disabled = !creatingNew && Boolean(state.group.joined);
  const deadlineNote = document.querySelector("#deadline-note");
  deadlineNote.hidden = creatingNew || (!deadlineInput.disabled && Boolean(state.apiBase));
  deadlineNote.textContent = deadlineInput.disabled ? "De groepsmaker kiest de deadline." :
    "Andere tijd gekozen? Deel na het opslaan de nieuwe groepslink.";
  if (!deadlineInput.value) deadlineInput.value = "22:00";
  document.querySelector("#create-back").setAttribute("aria-label", creatingNew ? "Terug naar overzicht" : "Terug naar groep");
  const theme = creatingNew ? loadCreateDraft()?.theme : state.group.theme;
  showPicker("create-theme", validTheme(theme) ? theme : nextTheme());
  showRoutinePicker("create", creatingNew ? loadCreateDraft()?.routine : state.group.routine, !creatingNew);
  if (title) title.textContent = creatingNew ? "Groep maken" : "Groep bewerken";
  if (label) label.textContent = creatingNew ? "Nieuwe groep" : "Bewerk groep";
  if (headline) headline.textContent = creatingNew ? "Met wie train je?" : groupLabel(state.group);
  if (submit) submit.textContent = creatingNew ? "Groep maken" : "Wijzigingen opslaan";
  if (deleteButton) deleteButton.classList.toggle("hidden", creatingNew);
  document.querySelector(".invite-preview").open = false;
  updateInvitePreview();
}

function deleteGroupLocal(groupId) {
  const id = String(groupId || "").trim();
  if (!id) return false;

  const book = readScoreBook();
  for (const key of Object.keys({ ...book.groups, ...book.ids })) {
    if (JSON.parse(key)[0] !== id) continue;
    delete book.groups[key];
    if (book.ids) delete book.ids[key];
  }
  saveModel({ scoreBook: book });
  if (state.groups?.[id]) delete state.groups[id];
  if (state.membersByGroup?.[id]) delete state.membersByGroup[id];

  const ledgerStore = loadLedgerStore();
  if (ledgerStore && typeof ledgerStore === "object" && ledgerStore[id]) {
    const next = { ...ledgerStore };
    delete next[id];
    try {
      localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota
    }
  }

  if (state.activeGroupId === id) {
    const fallback = sortedGroups()[0]?.id;
    if (fallback) {
      state.activeGroupId = fallback;
      state.group = { ...state.group, ...state.groups[fallback], id: fallback };
    } else {
      state.group = {
        ...state.group,
        id: newId("group"),
        name: "Nieuwe groep",
        routine: normalizeRoutine(),
        joined: false,
        deadline: "22:00",
        feeLabel: "EUR 10",
        destinationLabel: "Platform fee, geen cash-out",
        membersCount: 1,
      };
      state.activeGroupId = state.group.id;
      state.groups = { [state.group.id]: state.group };
    }
  }

  persistCoreState();
  syncGroupUI();
  syncLedgerUI();
  renderGroupSelector();
  updateInvitePreview();
  updateHome();
  updateCamera();
  syncGroupSyncPill();
  return true;
}

async function deleteGroupFromBackend(groupId, { silent = true } = {}) {
  if (!state.apiBase) return false;
  const id = String(groupId || "").trim();
  if (!id) return false;
  try {
    await api.delete(`/api/groups/${encodeURIComponent(id)}`);
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Delete failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. Group is lokaal verwijderd.",
      });
    }
    return false;
  }
}

function updateCamera() {
  const current = currentExercise();
  const position = (soloSession?.index ?? state.activeExerciseIndex) + 1;
  const total = soloSession?.steps.length ?? exercises.length;
  setText(".camera-caption .team-label", soloSession ? "Los trainen · " + soloSession.name : groupLabel(state.group));
  setText("#camera-exercise-name", `${position}/${total} · ${current.title}`);
  setText("#camera-title", current.title);
  setText("#camera-step-label", `Oefening ${position} van ${total}`);
  setText("#camera-instruction", current.instruction);
  setText("#camera-equipment", formatExerciseValue(current.equipment));
  setText("#camera-target", formatExerciseValue(current.target));
  setText("#camera-source", current.datasetId ? `Trace pack ${current.datasetId}` : "Eigen gewicht");
  renderCameraCues(current);
  updateVisionUI(vision.lastDetections);
  updateTraceGateUI();
}

function addFeedItem(title, subtitle, tone = "") {
  const feed = document.querySelector("#feed-list");
  if (!feed) return;

  const empty = feed.querySelector("[data-empty-feed='true']");
  if (empty) empty.hidden = true;

  const row = document.createElement("article");
  row.className = `feed-row ${tone}`.trim();
  row.innerHTML = `
    <div class="avatar">${state.user.initial || "Y"}</div>
    <div>
      <strong>${title}</strong>
      <span>${subtitle}</span>
    </div>
    <small>nu</small>
  `;
  feed.prepend(row);
}

function openCamera() {
  loadWorkout();
  if (state.todayChecks >= exercises.length) {
    state.successKind = "workout";
    showScreen("success");
    return;
  }
  showScreen("camera");
}

function handleExerciseClick(index) {
  if (index === state.todayChecks) openCamera();
  else showExample(index);
}

let releaseExample;

function showExample(index = state.activeExerciseIndex) {
  const exercise = soloSession ? currentExercise() : exercises[index];
  const canStart = index === state.todayChecks && !activeCameraScreen();
  vision.counter.interrupt();
  showSheet({
    label: !soloSession && index < state.todayChecks ? "Vandaag afgerond" : "Voorbeeld · 3,2 s per herhaling",
    title: exercise.title,
    message: [exercise.instruction, exercise.setup].filter(Boolean).join(" "),
    primary: canStart ? "Start oefening" : "Terug naar training",
    onPrimary: canStart ? openCamera : null,
  });
  document.querySelector("#sheet-secondary").hidden = !canStart;
  releaseExample?.();
  releaseExample = renderMovementExample(exercise);
}

function normalizeDetections(payload) {
  const source = Array.isArray(payload)
    ? payload
    : payload?.detections || payload?.predictions || [];

  return source
    .map((item) => {
      const label = item.label || item.class || item.class_name || item.name || "object";
      const confidence = Number(item.confidence ?? item.score ?? 0.8);
      const box = item.box || item.bbox || item.xyxy || item;

      let x = Number(box.x ?? box.left ?? box[0] ?? 0.32);
      let y = Number(box.y ?? box.top ?? box[1] ?? 0.22);
      let width = Number(box.width ?? box.w ?? ((box[2] ?? 0.78) - x));
      let height = Number(box.height ?? box.h ?? ((box[3] ?? 0.84) - y));

      if (x > 1 || y > 1 || width > 1 || height > 1) {
        const canvas = document.querySelector("#vision-overlay");
        x /= canvas.width || 390;
        y /= canvas.height || 844;
        width /= canvas.width || 390;
        height /= canvas.height || 844;
      }

      return { label, confidence, x, y, width, height };
    })
    .filter((item) => item.confidence >= 0.35);
}

function detectionLabel(detection) {
  return `${detection.label} ${Math.round(detection.confidence * 100)}%`;
}

function isPersonDetection(detection) {
  return detection.label.toLowerCase().includes("person");
}

function isFullBodyFrame(detection) {
  const bottom = detection.y + detection.height;
  return isPersonDetection(detection) && detection.height >= 0.54 && detection.y <= 0.36 && bottom >= 0.74;
}

function enrichDetections(detections) {
  const fullBodySource = detections.find(isFullBodyFrame);
  const alreadyHasBody = detections.some((item) => item.label.toLowerCase().includes("body"));

  if (!fullBodySource || alreadyHasBody) return detections;

  return [
    ...detections,
    {
      ...fullBodySource,
      label: "full body frame",
      confidence: Math.min(0.92, fullBodySource.confidence),
    },
  ];
}

function detectionTags(detections) {
  const bestByLabel = new Map();
  enrichDetections(detections).forEach((item) => {
    const key = item.label.toLowerCase();
    const current = bestByLabel.get(key);
    if (!current || item.confidence > current.confidence) bestByLabel.set(key, item);
  });

  return [...bestByLabel.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 4);
}

function visibilityOf(landmark) {
  return Number(landmark?.visibility ?? landmark?.presence ?? 0);
}

function updateVisionUI(detections = []) {
  const status = document.querySelector("#vision-status");
  const tags = document.querySelector("#vision-tags");
  const summary = document.querySelector("#vision-summary");
  if (!status || !tags || !summary) return;

  const detected = enrichDetections(detections);
  const tagItems = detectionTags(detected);
  const hasPerson = detected.some(isPersonDetection);
  const hasBody = detected.some((item) => item.label.toLowerCase().includes("body"));
  const mode = state.visionMode === "rfdetr" ? "RF-DETR live" : state.visionMode === "pose" ? "Pose live" : "Lokaal";

  status.className = "vision-status";
  if (hasPerson && hasBody) status.classList.add("live");
  if (!hasPerson) status.classList.add("warning");
  status.textContent = mode;

  tags.replaceChildren(
    ...tagItems.map((item) => {
      const tag = document.createElement("span");
      tag.textContent = detectionLabel(item);
      return tag;
    }),
  );

  summary.textContent =
    hasPerson && hasBody
      ? "Full body is zichtbaar. De trace kan meetellen."
      : "Stap verder naar achteren tot je hele lichaam zichtbaar is.";

}

function activeCameraScreen() {
  return Boolean(screens.camera?.classList.contains("active"));
}

function canTrack() {
  return activeCameraScreen() && !state.cameraPaused && !isSheetOpen() && !document.hidden;
}

function movementHint() {
  const counter = vision.counter;
  if (state.cameraPaused) return "Gepauzeerd";
  if (counter.count >= currentExercise().reps) return "Doel gehaald. Ga door of tik op Afronden.";
  if (vision.error) return vision.error;
  if (vision.requesting) return "Sta cameratoegang toe om te starten.";
  if (!vision.poseLandmarker) return "Bewegingsherkenning laden…";
  const exercise = currentExercise();
  if (!counter.tracked) {
    if (exercise.setup) return exercise.setup;
    if (exercise.movement === "squat") return "Zorg dat je schouders, heupen en knieën in beeld zijn.";
    if (exercise.movement === "pushup") return "Zet je telefoon laag. Houd je schouders, polsen en heupen in beeld.";
    if (exercise.movement === "lunge") return "Zet de camera opzij. Houd beide benen en voeten in beeld.";
    return "Zet de camera opzij. Houd je schouders, heupen en knieën in beeld.";
  }
  if (counter.tooFast && performance.now() - counter.started < 2200) return "Niet geteld. Beweeg iets langzamer.";
  if (counter.expected === "start" && exercise.start) return exercise.start;
  if (counter.expected === "return" && exercise.finish) return exercise.finish;
  if (counter.expected === "start") return exercise.movement === "pushup"
    ? "Begin in plank met gestrekte armen." : "Sta even rechtop om de teller te starten.";
  if (counter.expected === "return") return exercise.movement === "pushup"
    ? "Druk jezelf omhoog tot je armen weer gestrekt zijn." : "Kom weer helemaal rechtop om de herhaling te tellen.";
  return exercise.descend;
}

function createVoiceCoach() {
  const button = document.querySelector("#voice-coach");
  const key = "pressure.voiceCoach";
  const synth = window.speechSynthesis;
  const supported = Boolean(synth?.speak && synth.cancel && window.SpeechSynthesisUtterance);
  let enabled = supported && localStorage.getItem(key) === "on";
  let current = null;
  let lastCount = 0;
  let phase = "";
  let phaseSince = 0;
  let nextHint = 0;
  let nextSpeedCue = 0;
  let confirmAfter = Infinity;

  function render(label) {
    button.disabled = !supported;
    button.setAttribute("aria-pressed", String(enabled));
    button.querySelector("span").textContent = label || (enabled ? "Stemcoach aan" : "Stemcoach uit");
  }

  function stop() {
    phase = "";
    confirmAfter = Infinity;
    if (!current) return;
    current = null;
    synth.cancel();
  }

  function unavailable() {
    enabled = false;
    current = null;
    render("Geen spraak");
    setLiveStatus("Geen spraak beschikbaar. Probeer de stemcoach opnieuw.");
  }

  function say(text) {
    if (!enabled || !canTrack()) return;
    try {
      if (current) {
        current = null;
        synth.cancel();
      }
      const message = new SpeechSynthesisUtterance(text);
      message.lang = "nl-NL";
      const voices = (synth.getVoices?.() || []).filter(voice => /^nl(-|$)/i.test(voice.lang));
      const voice = voices.find(item => item.localService) || voices[0];
      if (voice) message.voice = voice;
      message.onend = () => {
        if (current === message) current = null;
      };
      message.onerror = () => {
        if (current === message) unavailable();
      };
      current = message;
      synth.speak(message);
    } catch {
      unavailable();
    }
  }

  function start() {
    stop();
    lastCount = vision.counter.count;
    if (!enabled || !canTrack()) return;
    const goal = currentExercise().reps;
    nextHint = performance.now() + 3300;
    nextSpeedCue = 0;
    if (vision.error || lastCount >= goal) {
      phase = "done";
      say(movementHint());
    } else {
      if (!lastCount) confirmAfter = performance.now() + 2300;
      say(lastCount ? lastCount + " van " + goal + "." : currentExercise().title + ". " + goal + " herhalingen.");
    }
  }

  function update(feedback) {
    if (!enabled || !vision.timer || !canTrack()) return;
    const { count, tracked, expected } = vision.counter;
    const now = performance.now();
    const goal = currentExercise().reps;
    if (count > lastCount) {
      lastCount = count;
      confirmAfter = Infinity;
      nextHint = now + 3200;
      say(count === goal ? count + "! Doel gehaald. Tik op afronden." : String(count));
    }
    if (count >= goal) return;
    if (vision.error) {
      if (phase !== "done") say(feedback);
      phase = "done";
      return;
    }
    if (vision.requesting || !vision.poseLandmarker) return;
    const fast = vision.counter.tooFast && now - vision.counter.started < 2200;
    const nextPhase = !tracked ? "missing" : fast ? "fast" : expected;
    if (phase !== nextPhase) {
      phase = nextPhase;
      phaseSince = now;
      if (phase === "fast" && now >= nextSpeedCue) {
        confirmAfter = Infinity;
        nextSpeedCue = now + 6500;
        nextHint = now + 3200;
        say(feedback);
      }
    }
    const elapsed = now - phaseSince;
    if (phase === "bottom" && now >= confirmAfter && elapsed >= 350) {
      confirmAfter = Infinity;
      nextHint = now + 3200;
      say("Startpositie herkend.");
      return;
    }
    if (now < nextHint || elapsed < (tracked ? 3800 : 1400) || phase === "fast") return;
    if (!tracked) confirmAfter = now;
    nextHint = now + 11000;
    say((tracked ? "Deze telt nog niet. " : "Ik herken je houding niet. ") + feedback);
  }

  button.addEventListener("click", () => {
    enabled = !enabled;
    localStorage.setItem(key, enabled ? "on" : "off");
    render();
    if (enabled) start();
    else stop();
  });
  render(supported ? "" : "Stemcoach niet beschikbaar");
  window.addEventListener("pagehide", stop);
  return { start, stop, update };
}

const voiceCoach = createVoiceCoach();

function updateTempo(counter, ready) {
  const panel = document.querySelector("#tempo");
  panel.hidden = Boolean(vision.error || vision.requesting || !vision.poseLandmarker || state.cameraPaused);
  if (panel.hidden) return;
  const now = performance.now();
  const seconds = duration => (duration / 1000).toFixed(1).replace(".", ",") + " s";
  const last = counter.lastDuration;
  const goal = "Richttempo · 3,2 s";
  const moving = !ready && counter.tracked && counter.departure != null;
  panel.toggleAttribute("data-moving", moving);
  if (moving) {
    const position = Math.min(1, Math.max(0, now - counter.departure) / 3200);
    panel.style.setProperty("--tempo-position", Math.round(100 * position) + "%");
  }
  let step = "0";
  let phase = counter.tracked ? "Startpositie" : "In beeld komen";
  let speed = goal;
  if (ready) {
    step = "3";
    phase = "Doel gehaald";
    speed = last ? "Laatste · " + seconds(last) : "";
  } else if (counter.tracked && counter.expected !== "start") {
    if (counter.tooFast && now - counter.started < 2200 && counter.departure == null) {
      step = "fast";
      phase = "Te snel";
      speed = seconds(last) + " · niet geteld";
    } else if (counter.departure != null) {
      const rising = counter.expected === "return";
      step = rising ? "2" : "1";
      phase = currentExercise().phases?.[rising ? 1 : 0] || (rising ? "↑ Omhoog" : "↓ Omlaag");
      speed = seconds(Math.max(0, now - counter.departure)) + " / 3,2 s";
    } else if (last && !counter.tooFast && now - counter.started < 2200) {
      step = "3";
      phase = "✓ Geteld";
      speed = seconds(last) + " / 3,2 s";
    } else {
      step = "1";
      phase = "✓ Startpositie";
    }
  }
  if (panel.dataset.step !== step) panel.dataset.step = step;
  const heading = document.querySelector("#tempo-phase");
  const value = document.querySelector("#tempo-speed");
  if (heading.textContent !== phase) heading.textContent = phase;
  if (value.textContent !== speed) value.textContent = speed;
}

function updateTraceGateUI() {
  const repGoal = currentExercise().reps;
  const count = vision.counter.count;
  const ready = count >= repGoal;
  const feedback = movementHint();
  updateTempo(vision.counter, ready);
  voiceCoach.update(feedback);
  const counter = vision.counter;
  const status = state.cameraPaused ? "Pauze" : ready ? "Doel gehaald" : vision.error ? "Geen telling"
    : vision.requesting || !vision.poseLandmarker ? "Camera" : !counter.tracked ? "Zoekt houding"
    : counter.expected === "start" ? "Startpositie"
    : currentExercise().phases?.[counter.expected === "return" ? 1 : 0] || (counter.expected === "return" ? "Omhoog" : "Omlaag");
  const label = count > repGoal ? String(count) : `${count} / ${repGoal}`;
  const acceptButton = document.querySelector("#simulate-verify");
  const disabled = !ready || !canTrack();
  const uiKey = [feedback, status, count, repGoal, disabled, state.cameraPaused].join("|");
  if (vision.uiKey === uiKey) return;
  vision.uiKey = uiKey;
  document.querySelector(".record-state").classList.toggle("tracking", counter.tracked && !state.cameraPaused);
  for (const [selector, value] of [["#camera-feedback", feedback], ["#camera-record-label", status],
    ["#rep-count", label], ["#simulate-verify", state.cameraPaused ? "Pauze" : "Afronden"]]) {
    const element = document.querySelector(selector);
    if (element.textContent !== value) element.textContent = value;
  }
  const progress = document.querySelector("#camera-progress");
  progress.max = repGoal;
  progress.value = Math.min(count, repGoal);
  const pause = document.querySelector("#pause-trace");
  pause.setAttribute("aria-label", state.cameraPaused ? "Hervat oefening" : "Pauzeer oefening");
  pause.querySelector("path").setAttribute("d", state.cameraPaused ? "M7 4v16l12-8Z" : "M9 6v12M15 6v12");
  acceptButton.disabled = disabled;
  acceptButton.setAttribute("aria-disabled", String(disabled));
  acceptButton.classList.toggle("ready", !disabled);
}

function resetTraceGate() {
  vision.counter = new RepCounter();
  updateTraceGateUI();
}

function drawVisionOverlay(detections = []) {
  const canvas = document.querySelector("#vision-overlay");
  if (!canvas) return;

  const video = document.querySelector("#camera-video");
  const rect = { width: video.videoWidth, height: video.videoHeight };
  if (canvas.width !== rect.width) canvas.width = rect.width;
  if (canvas.height !== rect.height) canvas.height = rect.height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();

  if (vision.lastPoseLandmarks?.length) {
    const connections = [
      [11, 12],
      [11, 13],
      [13, 15],
      [12, 14],
      [14, 16],
      [11, 23],
      [12, 24],
      [23, 24],
      [23, 25],
      [25, 27],
      [24, 26],
      [26, 28],
      [11, 24],
      [12, 23],
    ];

    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(255,90,0,0.92)";
    connections.forEach(([startIndex, endIndex]) => {
      const start = vision.lastPoseLandmarks[startIndex];
      const end = vision.lastPoseLandmarks[endIndex];
      if (!start || !end || visibilityOf(start) < 0.35 || visibilityOf(end) < 0.35) return;
      ctx.beginPath();
      ctx.moveTo(start.x * rect.width, start.y * rect.height);
      ctx.lineTo(end.x * rect.width, end.y * rect.height);
      ctx.stroke();
    });

    vision.lastPoseLandmarks.forEach((landmark) => {
      if (visibilityOf(landmark) < 0.35) return;
      const x = landmark.x * rect.width;
      const y = landmark.y * rect.height;
      ctx.beginPath();
      ctx.fillStyle = "#ffffff";
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  detections.forEach((detection) => {
    const x = detection.x * rect.width;
    const y = detection.y * rect.height;
    const width = detection.width * rect.width;
    const height = detection.height * rect.height;

    ctx.strokeStyle = detection.label.toLowerCase().includes("person") ? "#ff5a00" : "#168a3a";
    ctx.lineWidth = 3;
    ctx.shadowColor = "rgba(0,0,0,0.24)";
    ctx.shadowBlur = 8;
    ctx.strokeRect(x, y, width, height);

  });

  ctx.restore();
}

function drawVisionLoop() {
  if (vision.overlayChanged) {
    drawVisionOverlay(state.visionMode === "rfdetr" ? vision.lastDetections : []);
    vision.overlayChanged = false;
  }
  vision.raf = requestAnimationFrame(drawVisionLoop);
}

function captureFrame() {
  const video = document.querySelector("#camera-video");
  if (!video || video.readyState < 2) return null;

  const canvas = document.createElement("canvas");
  canvas.width = 384;
  canvas.height = 384;
  const context = canvas.getContext("2d");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.72);
}

async function detectFrame() {
  if (!canTrack() || !vision.stream || vision.pendingFrame || vision.poseLoadPromise) return;
  if (vision.error && vision.poseLandmarker) return;
  if (vision.stream.getVideoTracks()[0]?.muted) return;
  const session = vision.session;
  const video = document.querySelector("#camera-video");
  if (video.readyState < 2 || !video.videoHeight || video.currentTime === vision.poseLastVideoTime) return;
  vision.poseLastVideoTime = video.currentTime;

  if (vision.poseLandmarker) {
    try {
      const now = performance.now();
      const movement = currentExercise().movement;
      vision.lastPoseLandmarks = vision.counter.detectPose(vision.poseLandmarker, video, movement, now);
      const previousPhase = vision.counter.expected;
      vision.counter.observe(movement, vision.lastPoseLandmarks, video.videoWidth / video.videoHeight, now);
      if (!soloSession && previousPhase === "bottom" && vision.counter.expected === "return") {
        if (!workout.startedAt && !state.todayChecks && workout.day === localDay()) {
          workout.startedAt = Date.now() - Math.round(now - (vision.counter.departure ?? now));
          saveWorkout();
        }
        window.pressurePulse?.moving();
      }
      if (vision.counter.count >= currentExercise().reps) vision.counter.goalAt ??= Date.now();
      state.visionMode = "pose";
    } catch (error) {
      console.warn("pose_detection_failed", error);
      vision.counter.interrupt();
      vision.error = "Herkenning onderbroken. Tik op Opnieuw.";
      vision.poseLandmarker.close?.();
      vision.poseLandmarker = null;
      vision.lastPoseLandmarks = [];
      vision.lastDetections = [];
    }
    vision.overlayChanged = true;
    updateTraceGateUI();
    return;
  }

  if (!vision.endpoint || !vision.error || performance.now() - vision.lastRemoteFrame < 650) return;
  const image = captureFrame();
  if (!image) return;
  vision.lastRemoteFrame = performance.now();
  vision.pendingFrame = true;
  try {
    const response = await fetch(vision.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        image,
        exercise: currentExercise().title,
        confidence: 0.45,
      }),
    });

    if (!response.ok) throw new Error(`RF-DETR endpoint ${response.status}`);
    const payload = await response.json();
    if (session !== vision.session) return;
    const detections = normalizeDetections(payload);
    if (payload?.mode === "error" || !detections.length) {
      throw new Error(payload?.message || "RF-DETR returned no detections");
    }
    vision.lastDetections = detections;
    vision.lastPoseLandmarks = [];
    state.visionMode = "rfdetr";
  } catch {
    if (session !== vision.session) return;
    state.visionMode = "local";
    vision.lastDetections = [];
  } finally {
    if (session === vision.session) vision.pendingFrame = false;
  }
  vision.overlayChanged = true;
  updateVisionUI(vision.lastDetections);
}

function stopVision() {
  voiceCoach.stop();
  vision.session += 1;
  vision.timer?.stop();
  cancelAnimationFrame(vision.raf);
  vision.timer = vision.raf = null;
  vision.pendingFrame = false;
  vision.requesting = false;
  vision.lastPoseLandmarks = [];
  vision.lastDetections = [];
  drawVisionOverlay();
  vision.stream?.getTracks().forEach((track) => track.stop());
  vision.stream = null;
  const video = document.querySelector("#camera-video");
  video.srcObject = null;
  video.classList.remove("is-live");
  state.visionMode = "local";
  state.cameraPaused = false;
  resetTraceGate();
}

function watchCameraFrames(video) {
  if (!video.requestVideoFrameCallback) {
    const timer = window.setInterval(detectFrame, 80);
    return { stop: () => clearInterval(timer) };
  }
  let lastFrame = -Infinity;
  const sample = (now, frame) => {
    callback = video.requestVideoFrameCallback(sample);
    if (frame.mediaTime >= lastFrame && frame.mediaTime - lastFrame < 0.06) return;
    lastFrame = frame.mediaTime;
    detectFrame();
  };
  let callback = video.requestVideoFrameCallback(sample);
  return { stop: () => video.cancelVideoFrameCallback(callback) };
}

async function startVision() {
  if (vision.timer) return;
  const session = ++vision.session;
  const video = document.querySelector("#camera-video");
  vision.requesting = Boolean(navigator.mediaDevices?.getUserMedia);
  vision.error = vision.requesting ? "" : "Camera niet beschikbaar. Controleer je browser en tik op Opnieuw.";
  vision.poseLastVideoTime = -1;
  vision.lastRemoteFrame = -Infinity;
  vision.timer = watchCameraFrames(video);
  drawVisionLoop();
  resetTraceGate();
  voiceCoach.start();

  if (vision.requesting) {
    try {
      const baseVideoConstraints = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { ...baseVideoConstraints, facingMode: { exact: "user" } },
          audio: false,
        });
      } catch (error) {
        if (session !== vision.session) return;
        if (error.name !== "OverconstrainedError" || navigator.maxTouchPoints > 0) throw error;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { ...baseVideoConstraints, facingMode: { ideal: "user" } },
          audio: false,
        });
      }
      if (session !== vision.session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const track = stream.getVideoTracks?.()[0];
      const facing = track?.getSettings?.().facingMode;
      if (!track || (facing && facing !== "user") || /\b(back|rear|environment|achtercamera)\b/i.test(track.label)) {
        stream.getTracks().forEach(item => item.stop());
        vision.error = "Geen frontcamera gevonden. Controleer je camera en tik op Opnieuw.";
        return;
      }
      vision.stream = stream;
      video.srcObject = stream;
      video.classList.add("is-live");
      vision.requesting = false;
      updateTraceGateUI();
      track.addEventListener("mute", () => {
        if (session !== vision.session) return;
        vision.counter.interrupt();
        vision.lastPoseLandmarks = [];
        vision.overlayChanged = true;
        updateTraceGateUI();
      });
      track.addEventListener("ended", () => {
        if (session !== vision.session) return;
        vision.counter.interrupt();
        vision.error = "Camera onderbroken. Tik op Opnieuw.";
        updateTraceGateUI();
      });
      video.play().catch(() => {
        if (session !== vision.session || !video.paused) return;
        vision.error = "Camera gepauzeerd. Tik op Opnieuw.";
        updateTraceGateUI();
      });
      const model = await ensurePoseLandmarker();
      if (session !== vision.session) return;
      if (!model) vision.error = "Herkenning niet geladen. Controleer je verbinding en tik op Opnieuw.";
    } catch (error) {
      if (session !== vision.session) return;
      vision.stream?.getTracks().forEach(track => track.stop());
      vision.stream = video.srcObject = null;
      video.classList.remove("is-live");
      state.visionMode = "local";
      vision.error = error.name === "OverconstrainedError" || error.name === "NotFoundError"
        ? "Geen frontcamera gevonden. Controleer je camera en tik op Opnieuw."
        : "Geen camerabeeld. Sta cameratoegang toe en tik op Opnieuw.";
    } finally {
      if (session === vision.session) {
        vision.requesting = false;
        updateTraceGateUI();
      }
    }
  }
}

async function acceptCurrentExercise() {
  if (!soloSession && workout.day !== localDay()) {
    showScreen("home");
    setLiveStatus("Een nieuwe trainingsdag is begonnen.");
    return;
  }
  if (!canTrack() || vision.counter.count < currentExercise().reps) return;
  if (soloSession) return workoutBuilder.finishSet();
  const current = currentExercise();
  const { count, totalMs, rejected } = vision.counter;
  workout.sets[state.activeExerciseIndex] = { count, totalMs: Math.round(totalMs), rejected };
  addFeedItem(`${current.title} afgerond`, `${vision.counter.count} herhalingen`, "good");

  if (state.activeExerciseIndex < exercises.length - 1) {
    state.todayChecks = Math.min(exercises.length, state.todayChecks + 1);
    state.activeExerciseIndex += 1;
    saveWorkout();
    resetTraceGate();
    updateHome();
    updateCamera();
    showScreen("home");
    renderMemberList();
    void upsertCheckinToBackend({ silent: true });
    showSheet({
      label: "Oefening klaar",
      title: `${current.title} afgerond`,
      secondary: "Terug naar overzicht",
      message: `Oefening ${state.activeExerciseIndex + 1} is nu open. Nog ${remainingChecks()} check${remainingChecks() === 1 ? "" : "s"} tot je workout telt.`,
      primary: `Start ${currentExercise().title}`,
      onPrimary: openCamera,
    });
    return;
  }

  state.streak += 1;
  state.verifiedCount += 1;
  state.todayChecks = exercises.length;
  workout.finishedAt = vision.counter.goalAt || Date.now();
  saveWorkout();
  window.pressurePulse?.completed();
  stopVision();
  setText("#success-streak", String(state.streak));
  addFeedItem(`Je hebt ${exercises.length}/${exercises.length} gehaald`, "Training afgerond", "good");
  updateHome();
  updateCamera();
  renderMemberList();
  void upsertCheckinToBackend({ silent: true });
  state.successKind = "workout";
  showScreen("success");
}

function scanAgain() {
  if (vision.error) {
    stopVision();
    startVision();
    return;
  }
  resetTraceGate();
  voiceCoach.start();
  setLiveStatus("Teller opnieuw gestart");
}

function destinationLabel() {
  if (state.feeDestination === "perks") return "team perks";
  if (state.feeDestination === "cash") return "cash winnaar";
  return "platform fee";
}

function syncPaymentModel() {
  document.querySelectorAll(".model-option").forEach((button) => {
    const active = button.dataset.model === state.feeDestination;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });

  const passReady = Boolean(state.paymentSetup);
  const mandateReady = Boolean(state.paymentMandateSetup || state.stripePaymentMethodId);

  setText("#payment-status-pill", mandateReady ? "Mandate" : passReady ? "Pass" : "Lokaal");
  setText(
    "#setup-mandate-copy",
    mandateReady
      ? "Payment method is opgeslagen. Backend kan nu off-session miss fees verwerken."
      : passReady
        ? "Sla nu een payment method op (mandate) zodat miss fees later off-session kunnen."
        : "Gebruiker moet expliciet akkoord geven voor latere fees.",
  );

  const portal = document.querySelector("#billing-open-portal");
  if (portal) portal.classList.toggle("hidden", !(state.apiBase && passReady && (state.stripeCustomerId || state.user.email)));

  const passRow = document.querySelector("#setup-pass-row");
  if (passRow) {
    passRow.classList.toggle("done", passReady);
    passRow.classList.toggle("active", !passReady);
  }

  const mandateButton = document.querySelector("#setup-mandate");
  if (mandateButton instanceof HTMLButtonElement) {
    mandateButton.disabled = !passReady;
    mandateButton.setAttribute("aria-disabled", mandateButton.disabled ? "true" : "false");
  }

  const mandateRow = document.querySelector("#setup-mandate-row");
  if (mandateRow) {
    mandateRow.classList.toggle("done", mandateReady);
    mandateRow.classList.toggle("active", passReady && !mandateReady);
    mandateRow.classList.toggle("locked", !passReady);
  }

  const webhookRow = document.querySelector("#setup-webhook-row");
  if (webhookRow) {
    webhookRow.classList.toggle("done", mandateReady);
    webhookRow.classList.toggle("active", mandateReady);
    webhookRow.classList.toggle("locked", !mandateReady);
  }

  const chargeButton = document.querySelector("#charge-miss-fee");
  if (chargeButton instanceof HTMLButtonElement) {
    chargeButton.disabled = !(state.apiBase && mandateReady);
    chargeButton.setAttribute("aria-disabled", chargeButton.disabled ? "true" : "false");
  }

  const settleButton = document.querySelector("#settle-day");
  if (settleButton instanceof HTMLButtonElement) {
    settleButton.disabled = Boolean(state.apiBase && !mandateReady);
    settleButton.setAttribute("aria-disabled", settleButton.disabled ? "true" : "false");
  }

  const customerId = document.querySelector("#stripe-customer-id");
  if (customerId instanceof HTMLInputElement) customerId.value = state.stripeCustomerId || "";
  const subscriptionId = document.querySelector("#stripe-subscription-id");
  if (subscriptionId instanceof HTMLInputElement) subscriptionId.value = state.stripeSubscriptionId || "";
  const paymentMethodId = document.querySelector("#stripe-payment-method-id");
  if (paymentMethodId instanceof HTMLInputElement) paymentMethodId.value = state.stripePaymentMethodId || "";
}

function chooseFeeDestination(model) {
  if (model === "cash" || model === "perks") {
    const title = model === "cash" ? "Cash naar winnaar staat uit" : "Team perks blijven locked";
    showSheet({
      label: "Geblokkeerd",
      title,
      message:
        "Voor de beta gebruiken we geen pot, wallet of doorbetaling. Eerst legal/payment review, daarna pas non-cash perks of payouts.",
      primary: "Gebruik platform fee",
      onPrimary: () => chooseFeeDestination("platform"),
    });
    return;
  }

  state.feeDestination = model;
  syncPaymentModel();
  persistCoreState();
  showSheet({
    label: "Model gekozen",
    title: `Miss fees worden ${destinationLabel()}`,
    message: "De app blijft streng, maar vermijdt potten, wallets en cashprijzen voor deelnemers.",
  });
}

function setupPaymentPermission() {
  setupPaymentPermissionLive();
}

async function setupPaymentPermissionLive() {
  const confirm = document.querySelector("#billing-confirm");
  const email = state.user.email || document.querySelector("#onboard-email")?.value?.trim() || "";
  const userId = state.user.id;

  if (!state.apiBase) {
    state.paymentSetup = true;
    syncPaymentModel();
    persistCoreState();
    showSheet({
      label: "Lokaal",
      title: "Betaaltoestemming staat aan",
      message: "Geen backend ingesteld. Er wordt niets afgeschreven; koppel Stripe om echte checkout en webhooks te activeren.",
    });
    return;
  }

  if (confirm && !confirm.checked) {
    showSheet({
      label: "Bevestig",
      title: "Bevestig checkout",
      message: "Vink eerst aan dat je begrijpt dat er een Stripe (test) checkout in een nieuw tabblad kan openen.",
      primary: "Ok",
      onPrimary: () => {
        if (confirm instanceof HTMLElement) confirm.focus();
      },
    });
    return;
  }

  try {
    const health = await api.get("/api/payments/health");
    const ready = Boolean(health?.stripe_ready);
    const checkout = await api.post("/api/payments/pass-checkout", {
      user_id: userId,
      email: email || "",
      group_id: state.group.id,
    });

    state.paymentSetup = true;
    syncPaymentModel();
    persistCoreState();

    showSheet({
      label: ready ? "Stripe" : "Backend",
      title: "Billing flow gestart",
      message: `Checkout URL ontvangen (${checkout.mode}). Open de link om je Pressure Pass te starten. Daarna kan de backend off-session miss fees verwerken.`,
      primary: "Open Checkout",
      secondary: "Sluiten",
      onPrimary: () => {
        if (checkout.checkout_url) openExternalUrl(checkout.checkout_url);
      },
    });
  } catch (error) {
    state.paymentSetup = true;
    syncPaymentModel();
    persistCoreState();
    showSheet({
      label: "Offline fallback",
      title: "Backend niet bereikbaar",
      message: "Toestemming staat lokaal aan zodat de flow niet vastloopt. Stel een API base in voor echte Stripe calls.",
    });
  }
}

function setupMandate() {
  setupMandateLive();
}

async function setupMandateLive() {
  const confirm = document.querySelector("#billing-confirm");
  const email = state.user.email || document.querySelector("#onboard-email")?.value?.trim() || "";
  const userId = state.user.id;

  if (!state.apiBase) {
    state.paymentSetup = true;
    state.paymentMandateSetup = true;
    syncPaymentModel();
    persistCoreState();
    showSheet({
      label: "Lokaal",
      title: "Payment method consent staat lokaal aan",
      message: "Geen backend ingesteld. Er wordt niets opgeslagen bij Stripe totdat je een API base koppelt.",
    });
    return;
  }

  if (confirm && !confirm.checked) {
    showSheet({
      label: "Bevestig",
      title: "Bevestig Stripe setup",
      message: "Vink eerst aan dat je begrijpt dat er een Stripe (test) setup in een nieuw tabblad kan openen.",
      primary: "Ok",
      onPrimary: () => {
        if (confirm instanceof HTMLElement) confirm.focus();
      },
    });
    return;
  }

  const button = document.querySelector("#setup-mandate");
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.textContent = "Setup laden...";
  }

  try {
    const health = await api.get("/api/payments/health");
    const ready = Boolean(health?.stripe_ready);
    const session = await api.post("/api/payments/setup-session", {
      user_id: userId,
      email: email || "",
      group_id: state.group.id,
      stripe_customer_id: state.stripeCustomerId || "",
      currency: "eur",
    });

    state.paymentSetup = true;
    syncPaymentModel();
    persistCoreState();

    showSheet({
      label: ready ? "Stripe" : "Backend",
      title: "Payment method setup gestart",
      message: `Setup URL ontvangen (${session.mode}). Na afronden keert Stripe terug naar de app en slaan we je payment method id op.`,
      primary: "Open setup",
      secondary: "Sluiten",
      onPrimary: () => {
        if (session.checkout_url) openExternalUrl(session.checkout_url);
      },
    });
  } catch {
    showSheet({
      label: "Mandate",
      title: "Setup mislukt",
      message: "Backend endpoint is niet bereikbaar of gaf een error. Je kunt ook via Customer Portal een payment method toevoegen.",
    });
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.textContent = "Sla payment method op voor miss fees";
    }
  }
}

function formatLedgerMoney(amountCents, currency = "eur") {
  const cents = Number(amountCents || 0);
  const amount = (cents / 100).toFixed(2);
  return `${String(currency || "eur").toUpperCase()} ${amount.replace(/\\.00$/, "")}`;
}

function ledgerStatusLabel(status) {
  const value = String(status || "ok").trim();
  if (value === "simulated") return "Lokaal";
  if (value === "needs_setup") return "Setup nodig";
  if (value === "charged") return "Charged";
  return value;
}

function renderLedgerEntry(entry) {
  const row = document.createElement("article");
  row.setAttribute("role", "listitem");

  const when = document.createElement("span");
  when.textContent = entry.status === "charged" ? "Backend" : "Nu";

  const title = document.createElement("strong");
  title.textContent = entry.description || entry.kind.replaceAll("_", " ");

  const meta = document.createElement("em");
  meta.textContent = entry.amountCents ? formatLedgerMoney(entry.amountCents, entry.currency) : ledgerStatusLabel(entry.status);

  row.appendChild(when);
  row.appendChild(title);
  row.appendChild(meta);
  return row;
}

function syncLedgerUI() {
  const ledger = document.querySelector("#ledger-list");
  if (!ledger) return;
  ledger.innerHTML = "";
  const entries = ledgerEntriesForGroup(state.group.id);
  if (!entries.length) {
    const empty = document.createElement("article");
    empty.setAttribute("role", "listitem");
    const span = document.createElement("span");
    span.textContent = "—";
    const strong = document.createElement("strong");
    strong.textContent = "Nog geen misses";
    const em = document.createElement("em");
    em.textContent = "Schoon";
    empty.appendChild(span);
    empty.appendChild(strong);
    empty.appendChild(em);
    ledger.appendChild(empty);
    return;
  }
  entries.slice(0, 20).forEach((entry) => ledger.appendChild(renderLedgerEntry(entry)));
}

async function syncLedgerFromBackend({ silent = true } = {}) {
  if (!state.apiBase) {
    syncLedgerUI();
    return [];
  }
  try {
    const payload = await api.get(`/api/ledger/${encodeURIComponent(state.group.id)}?limit=50`);
    const entries = Array.isArray(payload?.entries) ? payload.entries : [];
    entries.map(normalizeLedgerEntry).filter(Boolean).forEach(upsertLedgerEntryLocal);
    syncLedgerUI();
    return entries;
  } catch {
    if (!silent) {
      showSheet({
        label: "Ledger",
        title: "Ledger sync mislukt",
        message: "Backend niet bereikbaar of endpoint faalde. We tonen de local ledger.",
      });
    }
    syncLedgerUI();
    return [];
  }
}

function leaderboardStatsForMember(member) {
  const userId = String(member?.userId || member?.user_id || "").trim();
  const displayName = String(member?.displayName || member?.display_name || member?.name || "").trim() || "Lid";
  const misses = ledgerEntriesForGroup(state.group.id).filter((entry) => entry?.kind === "miss_fee" && entry?.userId === userId)
    .length;
  const baseWorkouts =
    userId === state.user.id ? Math.max(0, Number(state.verifiedCount || 0)) : Math.max(0, Number(member?.workouts || 0));
  const workouts = baseWorkouts;
  const points = workouts * 4 - misses * 10;
  return { userId, displayName, workouts, misses, points };
}

function rankedMembers(period = "day") {
  const members = buildRoster(period === "day" ? dailyCheckins().filter(row => row.user_id !== state.user.id) : []);
  const rows = members.map(member => {
    if (period === "day") return { ...member, score: member.checksCompleted };
    const stats = leaderboardStatsForMember(member);
    return { ...stats, score: stats.points };
  });
  const finishOrder = row => period === "day" ? row.finishedAt || Number.MAX_SAFE_INTEGER : 0;
  rows.sort((first, second) => second.score - first.score || finishOrder(first) - finishOrder(second) ||
    first.displayName.localeCompare(second.displayName, "nl"));
  rows.forEach((row, index) => {
    const previous = rows[index - 1];
    row.place = previous && row.score === previous.score && finishOrder(row) === finishOrder(previous) ? previous.place : index + 1;
  });
  return rows;
}

function currentUserRankLabel() {
  const ranking = rankedMembers();
  const self = ranking.find(member => member.userId === state.user.id);
  return !self || ranking.length < 2 ? "—" : `#${self.place}`;
}

function renderLeaderboard() {
  const daily = rankPeriod === "day";
  const stats = rankedMembers(rankPeriod);
  renderFinishes("#rank-finish", daily ? stats : []);
  const local = !state.apiBase;
  const team = stats.length > 1;
  const live = local && window.pressurePulse?.connected();
  setText("#rank-title", daily ? "Dagstand" : "Totaalpunten");
  setText("#rank-description", !daily ? "Alleen de trainingen en gemiste dagen op dit apparaat tellen mee. Gedeelde dagscores staan onder Vandaag."
    : live ? "Je groep deelt de dagstand live. Wie als eerste klaar is, staat bovenaan."
    : local ? "Stuur je scorelink in de groepschat en open die van je vrienden. Deel een nieuwe link als je verder bent."
    : "Elke afgeronde oefening telt mee. De stand wordt elke 15 seconden opgehaald.");
  document.querySelector("#rank-day").setAttribute("aria-pressed", String(daily));
  document.querySelector("#rank-total").setAttribute("aria-pressed", String(!daily));
  document.querySelector("#score-actions").hidden = !daily || !local;
  const share = document.querySelector("#share-score");
  share.disabled = !state.todayChecks;
  share.textContent = state.todayChecks ? `Deel mijn stand · ${state.todayChecks}/${exercises.length}` : "Delen na je eerste oefening";
  const complete = stats.filter(item => item.score === exercises.length).length;
  const summary = team ? `${complete} van ${stats.length} klaar` : "Alleen jij staat op de lijst";
  const sync = remoteScores?.scope === scoreScope() ? remoteScores : null;
  const message = !daily ? "Persoonlijk overzicht · op dit apparaat"
    : live ? `${summary} · live`
    : local ? `${summary} · geen live koppeling`
    : sync?.failed ? "Geen verbinding. Je ziet de laatst bekende stand."
    : sync ? `${summary} · bijgewerkt om ${formatShortTime(sync.at)}` : "Stand ophalen…";
  const status = document.querySelector("#score-status");
  if (status.textContent !== message) status.textContent = message;
  const list = document.querySelector("#leaderboard-list");
  const snapshot = JSON.stringify([rankPeriod, state.user.id, stats]);
  if (list.dataset.snapshot === snapshot) return;
  list.dataset.snapshot = snapshot;
  list.replaceChildren(...stats.map(item => {
    const row = document.createElement("li");
    const self = item.userId === state.user.id;
    row.classList.toggle("current-user", self);
    row.dataset.place = item.place;
    const label = daily ? `${item.score}/${exercises.length}` : (item.score >= 0 ? "+" : "") + item.score;
    const subtitle = daily ? (item.shared ? "Gedeeld via link" : item.score === exercises.length ? "Klaar" : item.score ? "Bezig" : "Nog geen score")
      : `${item.workouts} ${item.workouts === 1 ? "training" : "trainingen"} · ${item.misses} gemist`;
    row.innerHTML = `
      <span class="rank-pill">${item.place}</span>
      <div>
        <strong>${escapeHtml(item.displayName)}${self && item.displayName !== "Jij" ? " (jij)" : ""}</strong>
        <span>${subtitle}</span>
        ${daily ? `<progress max="${exercises.length}" value="${item.score}" aria-label="Afgeronde oefeningen"></progress>` : ""}
      </div>
      <em>${label}</em>`;
    return row;
  }));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function openExternalUrl(url) {
  const target = String(url || "").trim();
  if (!target) return false;
  try {
    const tab = window.open(target, "_blank", "noopener,noreferrer");
    if (tab) return true;
  } catch {
    // Popup blockers can throw; fallback below.
  }
  window.location.href = target;
  return true;
}

async function appendLedgerToBackend(entry, { silent = true } = {}) {
  if (!state.apiBase) return null;
  const normalized = normalizeLedgerEntry(entry);
  if (!normalized) return null;
  try {
    const payload = await api.post("/api/ledger", {
      group_id: normalized.groupId,
      kind: normalized.kind,
      user_id: normalized.userId,
      display_name: normalized.displayName,
      amount_cents: normalized.amountCents,
      currency: normalized.currency,
      description: normalized.description,
      status: normalized.status,
      payment_intent_id: normalized.paymentIntentId,
      created_at: normalized.createdAt,
    });
    const saved = normalizeLedgerEntry(payload?.entry || payload);
    if (saved) upsertLedgerEntryLocal(saved);
    syncLedgerUI();
    return saved;
  } catch {
    if (!silent) {
      showSheet({
        label: "Ledger",
        title: "Ledger save mislukt",
        message: "Backend niet bereikbaar of gaf een error. Local ledger blijft leidend.",
      });
    }
    return null;
  }
}

async function appendLedgerToPersistence(entry, { silent = true } = {}) {
  const supa = await appendLedgerToSupabase(entry, { silent: true });
  const backend = await appendLedgerToBackend(entry, { silent: true });
  if (!silent && !(supa || backend)) {
    showSheet({
      label: "Sync",
      title: "Geen persistence actief",
      message: "Zet Supabase (auth) of een API base aan om ledger te syncen. Local ledger blijft leidend.",
    });
  }
  return supa || backend;
}

async function appendLedgerToSupabase(entry, { silent = true } = {}) {
  const normalized = normalizeLedgerEntry(entry);
  if (!normalized) return null;
  if (!supabaseConfigured()) return null;
  const session = await refreshSupabaseSession({ silent: true });
  if (!session) return null;
  try {
    const client = await getSupabaseClient();
    if (!client) return null;
    const payload = {
      id: normalized.id,
      group_id: normalized.groupId,
      kind: normalized.kind,
      user_id: normalized.userId || null,
      display_name: normalized.displayName || null,
      amount_cents: normalized.amountCents,
      currency: normalized.currency,
      description: normalized.description,
      status: normalized.status,
      payment_intent_id: normalized.paymentIntentId || null,
      created_at: normalized.createdAt,
      created_by: state.user.id,
    };
    const { error } = await client.from("ledger").insert(payload);
    if (error) throw error;
    return normalized;
  } catch (error) {
    console.warn("supabase_ledger_insert_failed", error);
    if (!silent) {
      showSheet({
        label: "Supabase",
        title: "Ledger sync mislukt",
        message: "Supabase write faalde. Check RLS policies en of je ingelogd bent.",
      });
    }
    return null;
  }
}

function simulateMissFee() {
  const displayName = state.user.name || "Jij";
  const entry = upsertLedgerEntryLocal({
    groupId: state.group.id,
    kind: "miss_fee",
    userId: state.user.id,
    displayName,
    amountCents: 1000,
    currency: "eur",
    status: "simulated",
    description: `${displayName} miss fee verwerkt als ${destinationLabel()}`,
    createdAt: new Date().toISOString(),
  });
  if (entry) appendLedgerToPersistence(entry, { silent: true });
  syncLedgerUI();

  addFeedItem("Miss geregistreerd", `EUR 10 ${destinationLabel()}, geen pot`, "bad");
  showSheet({
    label: "Miss verwerkt",
    title: "Ledger bijgewerkt",
    message: `De groep ziet de miss. De fee wordt ${destinationLabel()} en wordt niet cash uitgekeerd aan een winnaar.`,
  });
}

async function chargeMissFeeBackend() {
  if (!state.apiBase) {
    showSheet({
      label: "Backend",
      title: "Geen API base ingesteld",
      message: "Zet in onboarding een API base om `/api/payments/miss-fee` te gebruiken. Zonder backend blijft de ledger lokaal.",
    });
    return;
  }

  try {
    const customerId =
      state.stripeCustomerId ||
      document.querySelector("#stripe-customer-id")?.value?.trim() ||
      "";
    const paymentMethodId =
      state.stripePaymentMethodId ||
      document.querySelector("#stripe-payment-method-id")?.value?.trim() ||
      "";
    const response = await api.post("/api/payments/miss-fee", {
      stripe_customer_id: customerId,
      payment_method_id: paymentMethodId,
      user_id: state.user.id,
      group_id: state.group.id,
      amount_cents: 1000,
      reason: "missed_live_checks",
    });
    const mode = response?.mode || "local";
    const status = response?.status || response?.ledger_status || "ok";
    const entry = upsertLedgerEntryLocal({
      groupId: state.group.id,
      kind: "miss_fee",
      userId: state.user.id,
      displayName: state.user.name || "Jij",
      amountCents: 1000,
      currency: "eur",
      status: mode === "stripe" ? String(status || "charged") : "simulated",
      paymentIntentId: response?.payment_intent_id || "",
      description: `Miss fee charge (${mode})`,
      createdAt: new Date().toISOString(),
    });
    if (entry) appendLedgerToPersistence(entry, { silent: true });
    syncLedgerUI();

    showSheet({
      label: "Backend",
      title: "Miss fee endpoint aangeroepen",
      message: `Mode: ${response?.mode || "local"}. Status: ${response?.status || response?.ledger_status || "ok"}.`,
    });
  } catch {
    showSheet({
      label: "Backend",
      title: "Charge mislukt",
      message: "Backend endpoint is niet bereikbaar of gaf een error. Er is niets afgeschreven.",
    });
  }
}

async function settleTodaysMisses() {
  const button = document.querySelector("#settle-day");
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.textContent = "Verwerken...";
  }

  try {
    const roster = currentGroupMembers();
    const misses = roster.filter((member) => member.userId && member.checksCompleted < exercises.length);
    if (!misses.length) {
      showSheet({
        label: "Ledger",
        title: "Geen misses vandaag",
        message: "Iedereen is klaar. Niets te verwerken.",
      });
      return;
    }

    if (state.apiBase) await syncLedgerFromBackend({ silent: true });

    let processed = 0;
    for (const member of misses) {
      let profile = null;
      if (state.apiBase) {
        try {
          const payload = await api.get(`/api/profiles/${encodeURIComponent(member.userId)}`);
          profile = payload?.profile || payload;
        } catch {
          profile = null;
        }
      }

      const stripeCustomerId = String(profile?.stripe_customer_id || profile?.stripeCustomerId || "").trim();
      const stripePaymentMethodId = String(profile?.stripe_payment_method_id || profile?.stripePaymentMethodId || "").trim();
      const displayName = member.userId === state.user.id ? "Jij" : member.displayName;
      const description = `${displayName} miss ${member.checksCompleted}/${exercises.length} · ${destinationLabel()}`;

      if (!state.apiBase || !stripeCustomerId || !stripePaymentMethodId) {
        const entry = upsertLedgerEntryLocal({
          groupId: state.group.id,
          kind: "miss_fee",
          userId: member.userId,
          displayName,
          amountCents: 1000,
          currency: "eur",
          status: state.apiBase ? "needs_setup" : "simulated",
          description,
          createdAt: new Date().toISOString(),
        });
        if (entry) await appendLedgerToPersistence(entry, { silent: true });
        processed += 1;
        continue;
      }

      let charge = null;
      try {
        charge = await api.post("/api/payments/miss-fee", {
          stripe_customer_id: stripeCustomerId,
          payment_method_id: stripePaymentMethodId,
          user_id: member.userId,
          group_id: state.group.id,
          amount_cents: 1000,
          reason: "missed_live_checks",
        });
      } catch {
        charge = null;
      }

      const mode = charge?.mode || "local";
      const status = charge?.status || charge?.ledger_status || (mode === "stripe" ? "charged" : "simulated");
      const entry = upsertLedgerEntryLocal({
        groupId: state.group.id,
        kind: "miss_fee",
        userId: member.userId,
        displayName,
        amountCents: 1000,
        currency: "eur",
        status: mode === "stripe" ? String(status || "charged") : "simulated",
        paymentIntentId: charge?.payment_intent_id || "",
        description,
        createdAt: new Date().toISOString(),
      });
      if (entry) await appendLedgerToPersistence(entry, { silent: true });
      processed += 1;
    }

    syncLedgerUI();
    showSheet({
      label: "Ledger",
      title: "Misses verwerkt",
      message: `Verwerkt: ${processed}. Backend charges draaien alleen als customer + payment method bekend zijn.`,
    });
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = false;
      button.textContent = "Verwerk misses";
    }
  }
}

async function saveGroupToBackend(group, { silent = true } = {}) {
  if (!state.apiBase) return false;
  const normalized = group?.id ? group : null;
  if (!normalized) return false;
  try {
    await api.post("/api/groups", {
      group_id: normalized.id,
      routine: normalized.joined ? undefined : normalizeRoutine(normalized.routine),
      name: normalized.name,
      deadline: normalized.deadline,
      fee_label: normalized.feeLabel,
      destination_label: normalized.destinationLabel,
      join_code: normalized.joinCode || "",
    });
    state.lastBackendGroupSaveAt = Date.now();
    persistCoreState();
    syncGroupSyncPill();
    return true;
  } catch {
    if (!silent) {
      showSheet({
        label: "Backend",
        title: "Group save failed",
        message: "Backend endpoint is niet bereikbaar of gaf een error. Local storage blijft leidend.",
      });
    }
    return false;
  }
}

async function saveGroupToPersistence(group, { silent = true } = {}) {
  const supa = await upsertGroupToSupabase(group, { silent: true });
  const backend = await saveGroupToBackend(group, { silent: true });
  if (!silent && !(supa || backend)) {
    showSheet({
      label: "Sync",
      title: "Geen persistence actief",
      message: "Zet Supabase (auth) of een API base aan om groups te syncen. Local storage blijft leidend.",
    });
  }
  return supa || backend;
}

async function upsertGroupToSupabase(group, { silent = true } = {}) {
  const normalized = group?.id ? group : null;
  if (!normalized) return false;
  if (!supabaseConfigured()) return false;
  const session = await refreshSupabaseSession({ silent: true });
  if (!session) return false;
  try {
    const client = await getSupabaseClient();
    if (!client) return false;
    const payload = {
      id: normalized.id,
      name: normalized.name,
      deadline: normalized.deadline,
      fee_label: normalized.feeLabel,
      destination_label: normalized.destinationLabel,
      join_code: normalized.joinCode || "",
      owner_user_id: state.user.id,
    };
    const { error } = await client.from("groups").upsert(payload, { onConflict: "id" });
    if (error) throw error;
    return true;
  } catch (error) {
    console.warn("supabase_group_upsert_failed", error);
    if (!silent) {
      showSheet({
        label: "Supabase",
        title: "Group sync mislukt",
        message: "Supabase write faalde. Check RLS policies en of je ingelogd bent.",
      });
    }
    return false;
  }
}

function setGroupBackendStatus(message = "") {
  const status = document.querySelector("#group-backend-status");
  if (!(status instanceof HTMLElement)) return;
  status.textContent = message;
}

function syncGroupBackendButtonState() {
  const button = document.querySelector("#sync-group-backend");
  if (!(button instanceof HTMLButtonElement)) return;
  const hasApi = Boolean(state.apiBase);
  button.disabled = !hasApi;
  button.setAttribute(
    "aria-label",
    hasApi ? "Sync groep en leden naar backend" : "Sync naar backend (zet eerst een API base in onboarding)",
  );
  button.classList.toggle("hidden", !hasApi);
  document.querySelector("#group-sync").classList.toggle("hidden", !hasApi);
  if (!hasApi) setGroupBackendStatus("Scores deel je zelf via de dagstand.");
}

async function pushCurrentGroupToBackend({ silent = false } = {}) {
  const groupId = String(state.group?.id || "").trim();
  if (!groupId) return { groupUploaded: false, membersUploaded: 0 };
  if (!state.apiBase) {
    if (!silent) {
      showSheet({
        label: "Sync",
        title: "Geen API base ingesteld",
        message: "Zet in onboarding een backend URL om te syncen.",
      });
    }
    return { groupUploaded: false, membersUploaded: 0 };
  }

  const group = state.groups?.[groupId] ? { ...state.groups[groupId], id: groupId } : { ...state.group, id: groupId };
  const groupUploaded = await saveGroupToPersistence(group, { silent: true });
  if (groupUploaded) await ensureInviteCodeFromBackend(groupId, { silent: true });

  const members = buildMembersBulkPayloadForGroup(groupId);
  let membersUploaded = 0;
  if (members.length) {
    try {
      const payload = await api.post("/api/members/bulk", { group_id: groupId, members });
      membersUploaded = Number(payload?.upserted || 0) || members.length;
    } catch {
      for (const member of members) {
        const ok = await upsertMemberToPersistence(
          {
            groupId,
            userId: member.user_id,
            displayName: member.display_name,
            initial: member.initial,
          },
          { silent: true },
        );
        if (ok) membersUploaded += 1;
      }
    }
  }

  state.lastBackendSyncAt = Date.now();
  persistCoreState();
  syncGroupSyncPill();

  if (!silent) {
    showSheet({
      label: "Sync",
      title: "Groep gesynct",
      message: `Group: ${groupUploaded ? "ok" : "failed"}. Members uploaded: ${membersUploaded}.`,
    });
  }
  return { groupUploaded, membersUploaded };
}

async function syncCurrentGroupToBackend() {
  const button = document.querySelector("#sync-group-backend");
  if (button instanceof HTMLButtonElement) {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    button.textContent = "Syncing…";
  }
  setGroupBackendStatus("Sync bezig…");
  try {
    await pushCurrentGroupToBackend({ silent: true });
    setGroupBackendStatus("Backend sync ok.");
  } catch {
    setGroupBackendStatus("Backend sync failed (zie console).");
  } finally {
    if (button instanceof HTMLButtonElement) {
      button.disabled = !state.apiBase;
      button.removeAttribute("aria-busy");
      button.textContent = "Sync naar backend";
    }
  }
}

async function ensureInviteCodeFromBackend(groupId, { silent = true } = {}) {
  if (!state.apiBase) return "";
  const id = String(groupId || "").trim();
  if (!id) return "";
  try {
    const current = state.groups?.[id] || (state.group?.id === id ? state.group : null);
    const requestedCode = String(current?.joinCode || current?.join_code || "").trim();
    const payload = await api.post("/api/invites", { group_id: id, requested_code: requestedCode });
    const joinCode = String(payload?.join_code || "").trim();
    if (!joinCode) return "";
    state.groups[id] = { ...(state.groups[id] || {}), joinCode };
    if (state.group?.id === id) state.group = { ...state.group, joinCode };
    persistCoreState();
    syncInviteLinkUI();
    return joinCode;
  } catch {
    if (!silent) {
      showSheet({
        label: "Invite",
        title: "Invite code maken mislukt",
        message: "Backend endpoint faalde of CORS blokkeert `/api/invites`. Invite link blijft werken met group id.",
      });
    }
    return "";
  }
}

async function syncGroupsFromBackend({ silent = false } = {}) {
  if (!state.apiBase) {
    if (silent) return;
    showSheet({
      label: "Sync",
      title: "Geen API base ingesteld",
      message: "Zet een backend URL in onboarding om groups te syncen met `/api/groups`.",
    });
    return 0;
  }

  try {
    const payload = await api.get("/api/groups");
    const groups = Array.isArray(payload?.groups) ? payload.groups : [];
    const next = groups.map(normalizeBackendGroup).filter(group => group && Object.hasOwn(state.groups, group.id));
    next.forEach(upsertGroup);

    if (!state.activeGroupId || !state.groups[state.activeGroupId]) {
      const first = next[0]?.id;
      if (first) state.activeGroupId = first;
    }
    if (state.activeGroupId && state.groups[state.activeGroupId]) {
      state.group = { ...state.group, ...state.groups[state.activeGroupId], id: state.activeGroupId };
    }

    state.lastBackendSyncAt = Date.now();
    persistCoreState();
    syncGroupUI();
    syncGroupSyncPill();
    updateInvitePreview();
    updateHome();
    updateCamera();

    if (!silent) {
      showSheet({
        label: "Sync",
        title: "Groups gesynct",
        message: `Backend groups geladen: ${next.length}.`,
      });
    }
    return next.length;
  } catch {
    setGroupSyncStatus("bad", "Error");
    if (!silent) {
      showSheet({
        label: "Sync",
        title: "Sync mislukt",
        message: "Backend niet bereikbaar of CORS blokkeert `/api/groups`. Local storage blijft leidend.",
      });
    }
    return 0;
  }
}

async function pushLocalGroupsToBackend({ silent = false } = {}) {
  if (!state.apiBase) {
    if (silent) return { uploaded: 0, failed: 0 };
    showSheet({
      label: "Sync",
      title: "Geen API base ingesteld",
      message: "Zet in onboarding een backend URL om local groups te uploaden naar `/api/groups`.",
    });
    return { uploaded: 0, failed: 0 };
  }

  const groups = sortedGroups();
  if (!groups.length) return { uploaded: 0, failed: 0 };

  try {
    const payload = await api.post("/api/groups/bulk", {
      groups: groups.map((group) => ({
        group_id: group.id,
        routine: group.joined ? undefined : normalizeRoutine(group.routine),
        name: group.name,
        deadline: group.deadline,
        fee_label: group.feeLabel,
        destination_label: group.destinationLabel,
        join_code: group.joinCode || "",
      })),
    });
    const uploaded = Number(payload?.upserted || 0) || groups.length;
    for (const group of groups) {
      const hasJoinCode = Boolean(String(group?.joinCode || group?.join_code || "").trim());
      if (!hasJoinCode) await ensureInviteCodeFromBackend(group.id, { silent: true });
    }
    state.lastBackendSyncAt = Date.now();
    persistCoreState();
    syncGroupSyncPill();
    if (!silent) {
      showSheet({
        label: "Sync",
        title: "Local groups geüpload",
        message: `Uploaded ${uploaded}. Failed 0.`,
      });
    }
    return { uploaded, failed: 0 };
  } catch {
    // Older backend; fall back to per-group writes.
  }

  let uploaded = 0;
  let failed = 0;
  for (const group of groups) {
    // best-effort; any failures remain local-only
    const ok = await saveGroupToPersistence(group, { silent: true });
    if (ok) {
      uploaded += 1;
      const hasJoinCode = Boolean(String(group?.joinCode || group?.join_code || "").trim());
      if (!hasJoinCode) await ensureInviteCodeFromBackend(group.id, { silent: true });
    } else {
      failed += 1;
    }
  }

  if (!silent) {
    showSheet({
      label: "Sync",
      title: "Local groups geüpload",
      message: `Uploaded ${uploaded}. Failed ${failed}.`,
    });
  }

  return { uploaded, failed };
}

function buildMembersBulkPayloadForGroup(groupId) {
  const bucket = state.membersByGroup?.[groupId];
  if (!bucket || typeof bucket !== "object") return [];
  return Object.values(bucket)
    .map(normalizeMember)
    .filter(Boolean)
    .map((member) => ({
      group_id: groupId,
      user_id: member.userId,
      display_name: member.displayName,
      initial: member.initial,
    }));
}

async function pushLocalMembersToBackend({ silent = false } = {}) {
  if (!state.apiBase) {
    if (silent) return { uploaded: 0, failed: 0 };
    showSheet({
      label: "Sync",
      title: "Geen API base ingesteld",
      message: "Zet in onboarding een backend URL om leden te uploaden.",
    });
    return { uploaded: 0, failed: 0 };
  }

  const groups = sortedGroups();
  if (!groups.length) return { uploaded: 0, failed: 0 };

  let uploaded = 0;
  let failed = 0;
  for (const group of groups) {
    const groupId = String(group?.id || "").trim();
    if (!groupId) continue;
    const members = buildMembersBulkPayloadForGroup(groupId);
    if (!members.length) continue;

    try {
      const payload = await api.post("/api/members/bulk", { group_id: groupId, members });
      uploaded += Number(payload?.upserted || 0) || members.length;
    } catch {
      // Older backend: fall back to per-member writes.
      for (const member of members) {
        const ok = await upsertMemberToPersistence(
          {
            groupId: groupId,
            userId: member.user_id,
            displayName: member.display_name,
            initial: member.initial,
          },
          { silent: true },
        );
        if (ok) uploaded += 1;
        else failed += 1;
      }
    }
  }

  if (!silent) {
    showSheet({
      label: "Sync",
      title: "Leden geüpload",
      message: `Uploaded ${uploaded}. Failed ${failed}.`,
    });
  }

  state.lastBackendSyncAt = Date.now();
  persistCoreState();
  syncGroupSyncPill();
  return { uploaded, failed };
}

async function pushLocalLedgerToBackend({ silent = true } = {}) {
  if (!state.apiBase) return { uploaded: 0, failed: 0 };
  const groups = sortedGroups();
  if (!groups.length) return { uploaded: 0, failed: 0 };

  let uploaded = 0;
  let failed = 0;

  for (const group of groups) {
    const groupId = String(group?.id || "").trim();
    if (!groupId) continue;
    const entries = ledgerEntriesForGroup(groupId);
    for (const entry of entries) {
      const saved = await appendLedgerToPersistence(entry, { silent: true });
      if (saved) uploaded += 1;
      else failed += 1;
    }
  }

  if (!silent) {
    showSheet({
      label: "Ledger",
      title: "Ledger gesynct",
      message: `Uploaded ${uploaded}. Failed ${failed}.`,
    });
  }

  return { uploaded, failed };
}

function normalizeImportedGroup(raw) {
  if (!raw) return null;
  const id = String(raw.id || raw.group_id || "").trim();
  if (!id) return null;
  const name = String(raw.name || "Nieuwe groep").trim() || "Nieuwe groep";
  const deadline = String(raw.deadline || "22:00").trim() || "22:00";
  const feeLabel = String(raw.feeLabel || raw.fee_label || "EUR 10").trim() || "EUR 10";
  const destinationLabel = String(raw.destinationLabel || raw.destination_label || "Platform fee, geen cash-out").trim()
    || "Platform fee, geen cash-out";
  const joinCode = String(raw.joinCode || raw.join_code || "").trim();
  return { id, theme: raw.theme, routine: normalizeRoutine(raw.routine), joined: Boolean(raw.joined),
    name, deadline, feeLabel, destinationLabel, joinCode };
}

function buildGroupsExportPayload() {
  return {
    version: 1,
    kind: "pressure_groups_export",
    exportedAt: new Date().toISOString(),
    user: {
      id: state.user.id,
      name: state.user.name,
      email: state.user.email,
      initial: state.user.initial,
    },
    activeGroupId: state.activeGroupId,
    groups: sortedGroups().map((group) => ({
      id: group.id,
      theme: group.theme,
      routine: normalizeRoutine(group.routine),
      joined: Boolean(group.joined),
      name: group.name,
      deadline: group.deadline,
      feeLabel: group.feeLabel,
      destinationLabel: group.destinationLabel,
      joinCode: group.joinCode || "",
    })),
  };
}

function downloadJsonFile(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportGroupsJson() {
  const payload = buildGroupsExportPayload();
  const today = new Date().toISOString().slice(0, 10);
  downloadJsonFile(payload, `pressure-groups-${today}.json`);
  showSheet({
    label: "Backup",
    title: "Export klaar",
    message: `Je export bevat ${payload.groups.length} groepen.`,
  });
}

async function importGroupsJsonFromFile(file) {
  const text = await file.text();
  const raw = JSON.parse(text);

  const importedGroups = Array.isArray(raw?.groups) ? raw.groups : raw?.groups && typeof raw.groups === "object" ? Object.values(raw.groups) : [];
  const normalized = importedGroups.map(normalizeImportedGroup).filter(Boolean);

  let imported = 0;
  for (const group of normalized) {
    upsertGroup(group);
    imported += 1;
  }

  const nextActive = String(raw?.activeGroupId || "").trim();
  if (nextActive && state.groups[nextActive]) {
    state.activeGroupId = nextActive;
    state.group = { ...state.group, ...state.groups[nextActive], id: nextActive };
  } else if (!state.activeGroupId && normalized[0]?.id) {
    state.activeGroupId = normalized[0].id;
    state.group = { ...state.group, ...state.groups[state.activeGroupId], id: state.activeGroupId };
  }

  persistCoreState();
  renderGroupSelector();
  syncGroupUI();
  syncGroupSyncPill();
  updateInvitePreview();
  updateHome();
  updateCamera();

  if (state.apiBase) pushLocalGroupsToBackend({ silent: true });

  showSheet({
    label: "Backup",
    title: "Import afgerond",
    message: imported ? `Geïmporteerd: ${imported}.` : "Geen geldige groepen gevonden in dit bestand.",
  });
}

function updateInvitePreview() {
  const name = document.querySelector("#group-name-input")?.value || state.group.name || "Nieuwe groep";
  const deadline = document.querySelector("#deadline-input")?.value || state.group.deadline || "22:00";
  const fee = document.querySelector("#fee-input")?.value || state.group.feeLabel || "EUR 10";
  const destination = document.querySelector("#destination-input")?.value || state.group.destinationLabel || "Platform fee, geen cash-out";

  setText("#invite-preview-title", name);
  setText("#invite-preview-copy", `${routineLabel(selectedRoutine("create"))}. Deadline ${deadline}. Fee ${fee} als ${destination.toLowerCase()}.`);
  syncInviteLinkUI();
}

const coachSource = document.currentScript.dataset.coach;
let coachLoading;
let coachSession;

function loadIntelligence() {
  if (!coachLoading) coachLoading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = coachSource;
    script.onload = () => resolve(window.PressureIntelligence);
    script.onerror = reject;
    document.head.append(script);
  });
  return coachLoading;
}

function closeIntelligence() {
  if (!coachSession) return;
  coachSession.abort();
  coachSession = null;
  const panel = document.querySelector("#coach-panel");
  panel.hidden = true;
  panel.replaceChildren();
  document.querySelector("#coach-close").hidden = true;
  document.querySelector("#sheet-primary").hidden = false;
}

async function openIntelligence(setup = false) {
  if (activeCameraScreen() || isSheetOpen()) return;
  if (!setup) loadWorkout();
  const scope = scoreScope();
  const panel = document.querySelector("#coach-panel");
  showSheet({
    label: "Pressure Intelligence", title: setup ? "Maak je workout" : "Jouw coach",
    message: "Coach laden…", primary: "Sluiten",
  });
  const controller = new AbortController();
  coachSession = controller;
  document.querySelector("#sheet-secondary").hidden = true;
  try {
    const coach = await loadIntelligence();
    if (controller.signal.aborted) return;
    const roster = setup ? [] : rankedMembers();
    const completed = setup ? 0 : state.todayChecks;
    const currentPlan = setup ? selectedRoutine("onboard") : workout.routine;
    const props = {
      setup, completed, canEdit: setup || !state.group.joined,
      members: roster.length, finished: roster.filter(member => member.score === exercises.length).length,
      steps: trainingSteps(currentPlan), sets: setup ? [] : workout.sets.slice(0, completed),
      library: exerciseById, signal: controller.signal,
      start() {
        closeSheet();
        if (scope === scoreScope()) openCamera();
      },
      apply(steps) {
        closeSheet();
        if (scope !== scoreScope() || (!setup && state.group.joined)) return;
        const plan = normalizeRoutine({ preset: "custom", steps });
        if (setup) {
          showRoutinePicker("onboard", plan, false);
          scheduleOnboardingDraftSave();
          const picker = document.querySelector("#onboard-routine");
          picker.open = true;
          picker.querySelector("summary").focus();
        } else {
          openRoutineEditor(plan);
          updateInvitePreview();
        }
      },
    };
    coach.mount(panel, props);
    setText("#sheet-message", setup ? "Kies je tijd, materiaal en doel." : groupLabel(state.group));
    panel.hidden = false;
    document.querySelector("#sheet-primary").hidden = true;
    document.querySelector("#coach-close").hidden = false;
    panel.querySelector("button, select")?.focus({ preventScroll: true });
    panel.parentElement.scrollTop = 0;
  } catch {
    coachLoading = null;
    if (controller.signal.aborted) return;
    setText("#sheet-message", "De coach kon niet laden. Probeer het opnieuw of train via je overzicht.");
  }
}

document.querySelector("#coach-close").addEventListener("click", closeSheet);
document.querySelector("#coach-setup").addEventListener("click", () => openIntelligence(true));
document.querySelector("#coach-home").addEventListener("click", () => openIntelligence());
document.querySelector("#coach-result").addEventListener("click", () => openIntelligence());
document.querySelector("#open-camera").addEventListener("click", openCamera);
document.querySelector("#nav-verify").addEventListener("click", openCamera);
document.querySelector("#camera-ui-toggle")?.addEventListener("click", () => {
  state.cameraUiHidden = !state.cameraUiHidden;
  syncCameraUiVisibility();
});
document.querySelector("#simulate-verify").addEventListener("click", acceptCurrentExercise);
document.querySelector("#switch-exercise").addEventListener("click", scanAgain);

document.querySelector("#back-home").addEventListener("click", () => soloSession ? workoutBuilder.library() : showScreen("home"));
document.querySelector("#group-back").addEventListener("click", () => showScreen("home"));
document.querySelector("#close-rank").addEventListener("click", () => showScreen("home"));
document.querySelector("#profile-back").addEventListener("click", () => showScreen("home"));
document.querySelector("#success-home").addEventListener("click", () => showScreen("home"));
document.querySelector("#success-back").addEventListener("click", () => showScreen("home"));
document.querySelector("#success-rank").addEventListener("click", () => showScreen("rank"));

document.querySelector("#home-group-action").addEventListener("click", () => showScreen("group"));
document.querySelector("#home-rank-action").addEventListener("click", () => showScreen("rank"));
document.querySelector("#home-penalty-action").addEventListener("click", () => {
  showSheet({
    label: "Regels",
    title: "Jullie afspraak",
    message: document.querySelector("#penalty-home-copy").textContent,
    primary: "Open betaalmodel",
    onPrimary: () => showScreen("billing"),
  });
});

document.querySelector("#add-toggle").addEventListener("click", () => {
  toggleAddTeam(document.querySelector("#add-team").hidden);
});

document.querySelector("#switch-team").addEventListener("click", () => {
  showScreen("home");
  document.querySelector(".team-row[aria-pressed=true]")?.focus();
});

document.querySelector("#join-another").addEventListener("click", () => {
  enterOnboarding({ mode: "join", returnTo: "home" });
  const name = document.querySelector("#onboard-name");
  if (name.value) document.querySelector("#onboard-group-code").focus();
  else name.focus();
});


document.querySelector("#invite-button").addEventListener("click", copyCurrentInviteLink);
document.querySelector("#invite-team").addEventListener("click", copyCurrentInviteLink);

document.querySelector("#send-reminder").addEventListener("click", async () => {
  const message = `Train je vandaag mee met ${state.group.name}? Rond je workout af voor ${state.group.deadline}.`;
  const copied = await copyToClipboard(message);
  showSheet({
    label: "Herinnering",
    title: copied ? "Tekst gekopieerd" : "Kopieer dit bericht",
    message: copied ? "Plak de herinnering in je groepschat om hem te versturen." : message,
  });
});

document.querySelector("#sync-group-backend")?.addEventListener("click", () => {
  syncCurrentGroupToBackend();
});


document.querySelector("#group-scores").addEventListener("click", () => showScreen("rank"));
document.querySelector("#share-score").addEventListener("click", shareScore);
document.querySelector("#success-share").addEventListener("click", shareScore);
document.querySelector("#score-form").addEventListener("submit", event => {
  event.preventDefault();
  const input = document.querySelector("#score-link");
  let url;
  try {
    url = new URL(input.value);
  } catch {
    return scoreNotice("Gebruik een volledige scorelink uit Pressure.");
  }
  const route = parseHashRoute(url.hash);
  if (url.origin !== location.origin || url.pathname !== location.pathname || route.screen !== "rank") {
    return scoreNotice("Plak een scorelink van deze Pressure-app.");
  }
  previewScore(route.params.get("score"));
});
for (const period of ["day", "total"]) {
  document.querySelector("#rank-" + period).addEventListener("click", () => {
    rankPeriod = period;
    renderLeaderboard();
  });
}

document.querySelector("#rank-info").addEventListener("click", () => {
  showSheet({
    label: "Rank",
    title: "Zo werkt de ranglijst",
    message: "Vandaag telt elke afgeronde oefening. Bij gelijke scores deel je een plek. Totaal toont de lokaal bekende punten: +4 per training en −10 per geregistreerde gemiste training. Scorelinks tellen alleen voor vandaag.",
  });
});

document.querySelector("#settings-button").addEventListener("click", () => {
  enterOnboarding({ mode: "edit", returnTo: "profile" });
});

document.querySelector("#payment-button").addEventListener("click", () => {
  showScreen("billing");
});

document.querySelector("#profile-open-onboarding")?.addEventListener("click", () => {
  enterOnboarding({ mode: "edit", returnTo: "profile" });
});

document.querySelector("#profile-api-test")?.addEventListener("click", async () => {
  const field = document.querySelector("#profile-api-base");
  const base = normalizeApiBase(field?.value || "");

  if (!base) {
    state.apiBase = "";
    localStorage.removeItem(API_BASE_KEY);
    persistCoreState();
    syncProfileBackendCard();
    showSheet({ label: "Backend", title: "API base leeg", message: "Zonder backend blijft alles local-only." });
    return;
  }

  state.apiBase = base;
  localStorage.setItem(API_BASE_KEY, base);
  persistCoreState();
  syncProfileBackendCard();
  setProfileApiStatus("neutral", "Test...");

  await testApiConnection(base, { silent: true });
  await checkStripeHealth({ silent: true });

  syncProfileBackendCard();
  showSheet({
    label: "Backend",
    title: "Backend gecheckt",
    message: "Health checks uitgevoerd. Zie status pills in onboarding/billing.",
  });
});

document.querySelector("#profile-api-sync")?.addEventListener("click", async () => {
  if (!state.apiBase) {
    showSheet({
      label: "Sync",
      title: "Geen API base ingesteld",
      message: "Vul eerst een backend URL in (bijv. http://localhost:8001).",
    });
    return;
  }
  setProfileApiStatus("neutral", "Sync...");
  await bootstrapBackendSync();
  syncProfileBackendCard();
  showSheet({
    label: "Sync",
    title: "Backend sync klaar",
    message: "Groups, leden, check-ins en ledger zijn geüpdatet (best-effort).",
  });
});

document.querySelector("#billing-back").addEventListener("click", () => showScreen("profile"));
document.querySelector("#billing-help").addEventListener("click", () => {
  showSheet({
    label: "Betaalmodel",
    title: "Waarom geen cashpot?",
    message:
      "Cashprijzen kunnen gambling/payment review triggeren. Daarom start de beta met abonnement, platform fee en transparante ledger zonder cash-out.",
  });
});
document.querySelector("#billing-sync-stripe")?.addEventListener("click", () => syncStripeIdsFromEmail());
document.querySelector("#billing-check-stripe")?.addEventListener("click", () => checkStripeHealth());
document.querySelector("#setup-payment").addEventListener("click", setupPaymentPermission);
document.querySelector("#setup-mandate")?.addEventListener("click", setupMandate);
document.querySelector("#billing-open-portal")?.addEventListener("click", openCustomerPortal);
document.querySelector("#simulate-miss-fee").addEventListener("click", simulateMissFee);
document.querySelector("#charge-miss-fee")?.addEventListener("click", chargeMissFeeBackend);
document.querySelector("#settle-day")?.addEventListener("click", settleTodaysMisses);

document.querySelector("#stripe-customer-id")?.addEventListener("input", (event) => {
  state.stripeCustomerId = event.target.value.trim();
  persistCoreState();
  syncPaymentModel();
  if (state.apiBase) scheduleProfileSave();
});
document.querySelector("#stripe-payment-method-id")?.addEventListener("input", (event) => {
  state.stripePaymentMethodId = event.target.value.trim();
  state.paymentMandateSetup = Boolean(state.stripePaymentMethodId);
  persistCoreState();
  syncPaymentModel();
  if (state.apiBase) scheduleProfileSave();
});

document.querySelectorAll(".model-option").forEach((button) => {
  button.addEventListener("click", () => chooseFeeDestination(button.dataset.model));
});

document.querySelector("#create-back").addEventListener("click", () => {
  showScreen(document.querySelector("#create-new-toggle").checked ? "home" : "group");
});
document.querySelector("#create-help").addEventListener("click", () => {
  showSheet({
    label: "Groep maken",
    title: "Zo werkt een groep",
    message: "Kies een naam, kleur, routine en deadline. Na het opslaan deel je de uitnodigingslink via Groep. Elke groep heeft een eigen voortgang.",
  });
});
document.querySelector("#create-group-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  window.clearTimeout(createDraftTimer);
  const name = document.querySelector("#group-name-input").value.trim() || "Nieuwe groep";
  const deadline = document.querySelector("#deadline-input")?.value || "22:00";
  const feeLabel = document.querySelector("#fee-input")?.value || "EUR 10";
  const destinationLabel = document.querySelector("#destination-input")?.value || "Platform fee, geen cash-out";
  const createNew = Boolean(document.querySelector("#create-new-toggle")?.checked);

  if (screens.create.classList.contains("routine-only")) {
    if (state.group.joined) {
      showScreen("group");
      return;
    }
    state.group = { ...state.group, routine: selectedRoutine("create") };
    upsertGroup(state.group);
    persistCoreState();
    syncGroupUI();
    showScreen("group");
    const updated = state.group;
    const saved = state.apiBase ? await saveGroupToBackend(updated) : false;
    if (state.group.id !== updated.id || !screens.group.classList.contains("active")) return;
    showSheet({
      label: "Routine",
      title: state.apiBase && !saved ? "Alleen lokaal opgeslagen" : "Routine opgeslagen",
      message: (checksFor(state.group) ? "Je maakt vandaag je oude training af. " : "") +
        (state.apiBase ? (saved ? "De groep kan de routine ophalen." : "Controleer je verbinding en probeer opnieuw.")
          : "Deel de nieuwe groepslink. Je vrienden krijgen de routine zodra ze via die link opnieuw deelnemen."),
      primary: "Groepslink kopiëren",
      secondary: "Sluiten",
      onPrimary: copyCurrentInviteLink,
    });
    return;
  }

  if (createNew) {
    const nextId = state.createDraftGroupId || newId("group");
    const joinCode = state.apiBase ? "" : state.createDraftJoinCode || localJoinCodeFromGroupId(nextId);
    state.group = { ...state.group, id: nextId, joinCode };
    state.activeGroupId = state.group.id;
    state.createDraftGroupId = "";
    state.createDraftJoinCode = "";
    state.createDraftHydrated = false;
    clearCreateDraft();
  }

  state.group = {
    ...state.group,
    theme: selectedTheme("create-theme"),
    routine: selectedRoutine("create"),
    joined: !createNew && Boolean(state.group.joined),
    name,
    deadline,
    feeLabel,
    destinationLabel,
  };
  if (!state.apiBase && !String(state.group.joinCode || "").trim()) {
    state.group.joinCode = localJoinCodeFromGroupId(state.group.id);
  }
  upsertGroup(state.group);
  ensureSelfMemberLocal();
  syncGroupUI();
  persistCoreState();

  showScreen("home");
  setLiveStatus(name + (createNew ? " aangemaakt en actief." : " opgeslagen."));
  if (!state.apiBase) return;
  const group = state.group;
  const member = {
    groupId: group.id,
    userId: state.user.id,
    displayName: state.user.name || "Jij",
    initial: state.user.initial || "Y",
  };
  await saveGroupToBackend(group, { silent: true });
  await ensureInviteCodeFromBackend(group.id, { silent: true });
  await upsertMemberToBackend(member, { silent: true });
  if (state.group.id === group.id) await syncMembersFromBackend({ silent: true });
});

document.querySelector("#create-delete-group")?.addEventListener("click", () => {
  const groupId = state.group?.id;
  const groupName = state.group?.name || "Deze groep";
  showSheet({
    label: "Groep verwijderen",
    title: `Verwijder ${groupName}?`,
    message:
      "Dit verwijdert de groep uit local storage. Als je een backend hebt gekoppeld proberen we ook `/api/groups/:id` te verwijderen (members, checkins, invites, ledger).",
    primary: "Verwijder",
    secondary: "Annuleer",
    danger: true,
    onPrimary: async () => {
      deleteGroupLocal(groupId);
      await deleteGroupFromBackend(groupId, { silent: true });
      showScreen("home");
      showSheet({
        label: "Verwijderd",
        title: "Groep verwijderd",
        message: state.apiBase ? "Lokaal verwijderd + backend delete best-effort." : "Lokaal verwijderd.",
      });
    },
  });
});

document.querySelector("#invite-link-copy")?.addEventListener("click", copyCurrentInviteLink);
document.querySelector("#group-invite-copy")?.addEventListener("click", copyCurrentInviteLink);
document.querySelectorAll("#invite-link-input, #group-invite-link-input").forEach((input) => {
  input.addEventListener("click", () => {
    if (input instanceof HTMLInputElement) input.select();
  });
});

document.querySelector("#export-groups")?.addEventListener("click", exportGroupsJson);
document.querySelector("#import-groups")?.addEventListener("click", () => {
  const input = document.querySelector("#import-groups-file");
  if (input instanceof HTMLInputElement) input.click();
});
document.querySelector("#import-groups-file")?.addEventListener("change", async (event) => {
  const input = event.target;
  const file = input?.files?.[0];
  if (!file) return;
  try {
    await importGroupsJsonFromFile(file);
  } catch {
    showSheet({
      label: "Backup",
      title: "Import mislukt",
      message: "Dit bestand is geen geldige Pressure export JSON.",
    });
  } finally {
    if (input instanceof HTMLInputElement) input.value = "";
  }
});

document.querySelector("#group-selector-new")?.addEventListener("click", () => {
  if (state.user.name === "Jij") {
    enterOnboarding({ mode: "create", returnTo: "home" });
    document.querySelector("#onboard-name").focus();
    return;
  }
  document.querySelector("#create-new-toggle").checked = true;
  state.createDraftHydrated = false;
  showScreen("create");
  document.querySelector("#group-name-input")?.focus();
});

document.querySelector("#member-add-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = document.querySelector("#member-add-name");
  const submit = document.querySelector("#member-add-submit");
  const name = input?.value?.trim?.() || "";
  if (!name) {
    input?.focus?.();
    return;
  }
  const userId = newId("user");
  const member = {
    groupId: state.group.id,
    userId,
    displayName: name,
    initial: initialFromName(name),
  };

  if (submit instanceof HTMLButtonElement) {
    submit.disabled = true;
    submit.textContent = "Opslaan...";
  }

  try {
    upsertMemberLocal(member);
    upsertGroup({ ...state.group, membersCount: currentGroupMembers().length });
    persistCoreState();
    syncGroupUI();
    renderMemberList();

    if (state.apiBase) {
      await upsertMemberToBackend(member, { silent: true });
      await syncMembersFromBackend({ silent: true });
    }

    if (input instanceof HTMLInputElement) input.value = "";
    showSheet({
      label: "Lid",
      title: "Lid toegevoegd",
      message: state.apiBase ? "Opgeslagen + naar backend gesynct." : "Opgeslagen in local storage.",
    });
  } catch {
    showSheet({
      label: "Lid",
      title: "Toevoegen mislukt",
      message: "Local save ging goed, maar backend sync faalde. Check API base + CORS.",
    });
  } finally {
    if (submit instanceof HTMLButtonElement) {
      submit.disabled = false;
      submit.textContent = "Toevoegen";
    }
  }
});

function openRoutineEditor(proposal) {
  document.querySelector("#create-new-toggle").checked = false;
  showScreen("create");
  screens.create.classList.add("routine-only");
  setText("#create-title", groupLabel(state.group));
  setText("#create-group-form [type=submit]", state.group.joined ? "Terug naar groep" : "Routine opslaan");
  const panel = document.querySelector("#create-routine");
  if (proposal && !state.group.joined) showRoutinePicker("create", proposal, true);
  panel.open = true;
  panel.querySelector("summary").focus({ preventScroll: true });
}

document.querySelector("#group-routine").addEventListener("click", () => openRoutineEditor());

document.querySelector("#group-edit-current")?.addEventListener("click", () => {
  document.querySelector("#create-new-toggle").checked = false;
  showScreen("create");
  document.querySelector("#group-name-input")?.focus();
});
document.querySelector("#group-sync")?.addEventListener("click", async () => {
  const pushed = await pushLocalGroupsToBackend({ silent: true });
  const pulled = await syncGroupsFromBackend({ silent: true });
  await syncMembersFromBackend({ silent: true });
  await syncCheckinsFromBackend({ silent: true });
  showSheet({
    label: "Sync",
    title: "Sync afgerond",
    message: state.apiBase
      ? `Uploaded ${pushed.uploaded} (${pushed.failed} failed). Loaded ${pulled} backend groups.`
      : "Geen API base ingesteld. Local groups blijven leidend.",
  });
});

document.querySelectorAll("#group-name-input, #deadline-input, #fee-input, #destination-input").forEach((field) => {
  field.addEventListener("input", updateInvitePreview);
  field.addEventListener("change", updateInvitePreview);
});

let createDraftTimer = null;
function scheduleCreateDraftSave() {
  const creatingNew = Boolean(document.querySelector("#create-new-toggle")?.checked);
  if (!creatingNew) return;
  if (createDraftTimer) window.clearTimeout(createDraftTimer);
  createDraftTimer = window.setTimeout(() => {
    createDraftTimer = null;
    const name = document.querySelector("#group-name-input")?.value?.trim() || "";
    const deadline = document.querySelector("#deadline-input")?.value || "";
    const feeLabel = document.querySelector("#fee-input")?.value || "";
    const destinationLabel = document.querySelector("#destination-input")?.value || "";
    saveCreateDraft({ name, theme: selectedTheme("create-theme"), routine: selectedRoutine("create"),
      deadline, feeLabel, destinationLabel, savedAt: Date.now() });
  }, 300);
}

["#group-name-input", "#deadline-input", "#fee-input", "#destination-input"].forEach((selector) => {
  const field = document.querySelector(selector);
  if (!field) return;
  field.addEventListener("input", scheduleCreateDraftSave);
  field.addEventListener("change", scheduleCreateDraftSave);
});

document.querySelector("#create-new-toggle")?.addEventListener("change", () => {
  syncCreateScreenUI();
  updateInvitePreview();
});

document.querySelector("#home-example").addEventListener("click", () => showExample());
document.querySelector("#camera-example").addEventListener("click", () => showExample());

document.querySelector("#pause-trace").addEventListener("click", () => {
  vision.counter.interrupt();
  state.cameraPaused = !state.cameraPaused;
  if (state.cameraPaused) voiceCoach.stop();
  else voiceCoach.start();
  updateTraceGateUI();
});

document.querySelector("#sheet-primary").addEventListener("click", () => {
  const action = state.sheetAction;
  closeSheet();
  if (action) action();
});
document.querySelector("#sheet-secondary").addEventListener("click", () => {
  const action = state.sheetSecondaryAction;
  closeSheet();
  if (action) action();
});
document.querySelector("#action-sheet").addEventListener("click", (event) => {
  if (event.target.id === "action-sheet") closeSheet();
});

document.addEventListener("keydown", (event) => {
  if (!isSheetOpen()) {
    if (event.key === "Escape") closeSheet();
    return;
  }

  if (event.key === "Escape") {
    event.preventDefault();
    closeSheet();
    return;
  }

  if (event.key !== "Tab") return;
  const sheet = document.querySelector("#action-sheet");
  const focusable = sheetFocusableElements(sheet);
  if (!focusable.length) return;

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;

  if (event.shiftKey) {
    if (active === first || !sheet.contains(active)) {
      event.preventDefault();
      last.focus();
    }
    return;
  }

  if (active === last) {
    event.preventDefault();
    first.focus();
  }
});

document.querySelector("#onboard-back")?.addEventListener("click", () => {
  showScreen(state.onboardingReturnTo || "home");
});

document.querySelector("#onboard-open-billing")?.addEventListener("click", () => {
  state.onboardingReturnTo = "onboard";
  showScreen("billing");
  const confirm = document.querySelector("#billing-confirm");
  if (confirm instanceof HTMLElement) confirm.focus();
});

document.querySelector("#test-api")?.addEventListener("click", () => {
  const base = document.querySelector("#onboard-api-base")?.value || "";
  testApiConnection(base);
});

document.querySelector("#onboard-sync-groups")?.addEventListener("click", async () => {
  const base = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  if (base) {
    state.apiBase = base;
    localStorage.setItem(API_BASE_KEY, base);
  }
  await syncGroupsFromBackend({ silent: false });
});

document.querySelector("#onboard-upload-groups")?.addEventListener("click", async () => {
  const base = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  if (base) {
    state.apiBase = base;
    localStorage.setItem(API_BASE_KEY, base);
  }
  await pushLocalGroupsToBackend({ silent: false });
});

document.querySelector("#onboard-sync-members")?.addEventListener("click", async () => {
  const base = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  if (base) {
    state.apiBase = base;
    localStorage.setItem(API_BASE_KEY, base);
  }
  await syncMembersFromBackend({ silent: false });
});

document.querySelector("#onboard-upload-members")?.addEventListener("click", async () => {
  const base = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  if (base) {
    state.apiBase = base;
    localStorage.setItem(API_BASE_KEY, base);
  }
  await pushLocalMembersToBackend({ silent: false });
});

document.querySelector("#onboard-group-mode-create")?.addEventListener("change", (event) => {
  if (event.target.checked) setOnboardingGroupMode("create");
});
document.querySelector("#onboard-group-mode-join")?.addEventListener("change", (event) => {
  if (event.target.checked) setOnboardingGroupMode("join");
});

function setOnboardingSubmitBusy(isBusy) {
  const form = document.querySelector("#onboard-form");
  const button = document.querySelector("#onboard-submit");
  const status = document.querySelector("#onboard-submit-status");
  if (form) form.setAttribute("aria-busy", isBusy ? "true" : "false");
  if (button instanceof HTMLButtonElement) button.disabled = Boolean(isBusy);
  if (status instanceof HTMLElement) status.textContent = isBusy ? "Even geduld… we slaan alles op." : "";
}

async function fetchBackendGroupByCode({ apiBase, groupCode }) {
  if (!apiBase) throw new Error("api_base_missing");
  if (!groupCode) throw new Error("group_code_missing");

  state.apiBase = apiBase;
  localStorage.setItem(API_BASE_KEY, apiBase);

  return api
    .get(`/api/invites/${encodeURIComponent(groupCode)}`)
    .then((payload) => payload?.group || payload)
    .catch(() => api.get(`/api/groups/${encodeURIComponent(groupCode)}`).then((payload) => payload?.group || payload));
}

async function previewJoinGroup() {
  let apiBase = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  const codeField = document.querySelector("#onboard-group-code");
  let groupCode = codeField?.value?.trim() || "";
  const hydrated = hydrateOnboardingFromInviteText(groupCode);
  if (hydrated?.join) groupCode = hydrated.join;
  apiBase = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  const invitePayload = hydrated?.groupPayload || state.inviteGroupPayload;

  if (!groupCode) {
    showSheet({
      label: "Join",
      title: "Vul een group code in",
      message: "Gebruik een invite code (`code_...`) of een group id (`group_...`).",
    });
    if (codeField instanceof HTMLElement) codeField.focus();
    return;
  }

  if (!apiBase) {
    if (invitePayload?.id) {
      showSheet({
        label: "Uitnodiging",
        title: invitePayload.name || "Jouw groep",
        message: `${routineLabel(normalizeRoutine(invitePayload.routine))} · Vóór ${invitePayload.deadline || "22:00"} · Afspraak: ${invitePayload.feeLabel || "EUR 10"}.`,
        primary: "Gebruik deze groep",
        onPrimary: () => {
          setOnboardingGroupMode("join", { focus: false });
          if (codeField instanceof HTMLElement) codeField.focus();
        },
      });
      return;
    }
    showSheet({
      label: "Join",
      title: "Gebruik de volledige uitnodiging",
      message: "Vraag je vrienden om de groepslink en plak die in het veld.",
    });
    return;
  }

  state.apiBase = apiBase;
  localStorage.setItem(API_BASE_KEY, apiBase);

  try {
    const payload = await fetchBackendGroupByCode({ apiBase, groupCode });
    const group = normalizeBackendGroup(payload);
    if (!group) throw new Error("group_invalid");

    showSheet({
      label: "Join",
      title: "Group gevonden",
      message: `${group.name} · Deadline ${group.deadline} · Fee ${group.feeLabel}`,
      primary: "Gebruik deze groep",
      onPrimary: () => {
        setOnboardingGroupMode("join", { focus: false });
        const code = document.querySelector("#onboard-group-code");
        if (code) code.value = group.joinCode || group.id;
      },
    });
  } catch {
    showSheet({
      label: "Join",
      title: "Groep niet gevonden",
      message: "Controleer de link en je verbinding.",
    });
  }
}

document.querySelector("#onboard-preview-group")?.addEventListener("click", previewJoinGroup);

document.querySelector("#onboard-supabase-login")?.addEventListener("click", async () => {
  const url = normalizeSupabaseUrl(document.querySelector("#onboard-supabase-url")?.value || state.supabase.url || "");
  const anonKey = normalizeSupabaseAnonKey(
    document.querySelector("#onboard-supabase-anon")?.value || state.supabase.anonKey || "",
  );
  const email = String(document.querySelector("#onboard-email")?.value || state.user.email || "").trim();

  if (!url || !anonKey) {
    showSheet({
      label: "Supabase",
      title: "Supabase ontbreekt",
      message: "Vul Supabase URL + anon key in om magic link login te gebruiken.",
    });
    return;
  }
  if (!email) {
    showSheet({
      label: "Supabase",
      title: "Email ontbreekt",
      message: "Vul een email in. Supabase magic link wordt daarheen gestuurd.",
    });
    document.querySelector("#onboard-email")?.focus();
    return;
  }

  state.supabase.url = url;
  state.supabase.anonKey = anonKey;
  localStorage.setItem(SUPABASE_URL_KEY, url);
  localStorage.setItem(SUPABASE_ANON_KEY, anonKey);
  persistCoreState();

  const pill = document.querySelector("#onboard-supabase-pill");
  if (pill) pill.textContent = "Sturen...";

  try {
    const client = await getSupabaseClient();
    if (!client) throw new Error("supabase_client_missing");
    const { error } = await client.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.href.split("#")[0] + "#onboard",
      },
    });
    if (error) throw error;
    if (pill) pill.textContent = "Mail verzonden";
    showSheet({
      label: "Supabase",
      title: "Magic link verstuurd",
      message: "Open de link in je mail op dit device. Daarna is sync mogelijk met Supabase.",
    });
  } catch (error) {
    console.warn("supabase_magic_link_failed", error);
    if (pill) pill.textContent = "Error";
    showSheet({
      label: "Supabase",
      title: "Magic link mislukt",
      message: "Controleer Supabase settings (Auth + redirect URL) en probeer opnieuw.",
    });
  }
});

document.querySelector("#skip-onboarding")?.addEventListener("click", () => {
  if (state.onboardingComplete && state.onboardingMode !== "edit") {
    showScreen("home");
    return;
  }
  if (state.onboardingMode === "edit") {
    showSheet({
      label: "Instellingen",
      title: "Lokale instellingen wissen?",
      message: "Je profiel en groepsinstellingen op dit apparaat worden teruggezet.",
      primary: "Annuleren",
      secondary: "Instellingen wissen",
      onSecondary: () => {
        clearOnboardingDraft();
        resetToLocalSetup();
        enterOnboarding();
      },
    });
    return;
  }

  const custom = state.onboardingGroupMode === "create" ? selectedRoutine("onboard") : null;
  resetToLocalSetup(true);
  if (custom?.preset === "custom") {
    state.group.routine = custom;
    upsertGroup(state.group);
    syncGroupUI();
  }
  clearOnboardingDraft();
  state.onboardingComplete = true;
  persistCoreState();
  showScreen("home");
});

[
  "#onboard-name",
  "#onboard-email",
  "#onboard-group-name",
  "#onboard-group-code",
  "#onboard-deadline",
  "#onboard-fee",
  "#onboard-api-base",
  "#onboard-supabase-url",
  "#onboard-supabase-anon",
].forEach((selector) => {
  document.querySelector(selector)?.addEventListener("input", scheduleOnboardingDraftSave);
});
document.querySelectorAll('input[name="onboardGroupMode"]').forEach((node) => {
  node.addEventListener("change", scheduleOnboardingDraftSave);
});

document.querySelector("#onboard-connections").addEventListener("invalid", (event) => {
  event.currentTarget.open = true;
}, true);

document.querySelector("#onboard-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form instanceof HTMLFormElement && !form.checkValidity()) {
    form.reportValidity();
    return;
  }
  const name = document.querySelector("#onboard-name")?.value?.trim() || "Jij";
  const email = document.querySelector("#onboard-email")?.value?.trim() || "";
  const mode = document.querySelector('input[name="onboardGroupMode"]:checked')?.value || "create";
  const groupName = document.querySelector("#onboard-group-name").value.trim() || suggestedTeamName();
  let groupCode = document.querySelector("#onboard-group-code")?.value?.trim() || "";
  const deadline = document.querySelector("#onboard-deadline")?.value || "22:00";
  const feeLabel = document.querySelector("#onboard-fee")?.value || "EUR 10";
  let apiBase = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  const supabaseUrl = normalizeSupabaseUrl(document.querySelector("#onboard-supabase-url")?.value || "");
  const supabaseAnonKey = normalizeSupabaseAnonKey(document.querySelector("#onboard-supabase-anon")?.value || "");
  const hydrated = mode === "join" ? hydrateOnboardingFromInviteText(groupCode) : null;
  if (hydrated?.join) groupCode = hydrated.join;
  apiBase = normalizeApiBase(document.querySelector("#onboard-api-base")?.value || "");
  const invitePayload = hydrated?.groupPayload || state.inviteGroupPayload;

  if (form.getAttribute("aria-busy") === "true") return;
  if (mode === "join" && invitePayload && (typeof invitePayload.id !== "string" ||
      !/^group_[\w-]+$/.test(invitePayload.id) || typeof invitePayload.name !== "string")) {
    showSheet({ title: "Ongeldige uitnodiging", message: "Vraag je vriend om een nieuwe groepslink." });
    return;
  }
  const initialGroup = state.group.id;
  const firstSetup = !state.onboardingComplete;
  setOnboardingSubmitBusy(true);
  try {
    state.user = {
      ...state.user,
      name,
      email,
      initial: initialFromName(name),
    };

    if (state.onboardingMode !== "edit") {
      if (!state.user.id || isLocalSeedUserId(state.user.id)) state.user.id = newId("user");
      if (!state.group.id || isLocalSeedGroupId(state.group.id)) state.group.id = newId("group");
      state.activeGroupId = state.group.id;
    }

    if (mode === "create" && !firstSetup && state.onboardingMode !== "edit") {
      const id = newId("group");
      state.group = { id, joinCode: "" };
      state.activeGroupId = id;
    }
    if (mode === "create") state.group = {
      ...state.group,
      theme: selectedTheme("onboard-theme"),
      routine: selectedRoutine("onboard"),
      joined: state.onboardingMode === "edit" && Boolean(state.group.joined),
      name: groupName,
      deadline,
      feeLabel,
      destinationLabel: "Platform fee, geen cash-out",
    };
    if (apiBase) {
      state.apiBase = apiBase;
      localStorage.setItem(API_BASE_KEY, apiBase);
    } else {
      state.apiBase = "";
      localStorage.removeItem(API_BASE_KEY);
    }

    if (supabaseUrl && supabaseAnonKey) {
      state.supabase.url = supabaseUrl;
      state.supabase.anonKey = supabaseAnonKey;
      localStorage.setItem(SUPABASE_URL_KEY, supabaseUrl);
      localStorage.setItem(SUPABASE_ANON_KEY, supabaseAnonKey);
      await refreshSupabaseSession({ silent: true });
    } else {
      state.supabase.url = supabaseUrl || "";
      state.supabase.anonKey = supabaseAnonKey || "";
      localStorage.removeItem(SUPABASE_URL_KEY);
      localStorage.removeItem(SUPABASE_ANON_KEY);
      state.supabase.sessionActive = false;
      state.supabase.ready = false;
    }
    ensureIds();

    const finalize = async () => {
      if (mode === "join") {
        if (firstSetup && initialGroup !== state.group.id) {
          delete state.groups[initialGroup];
          delete state.membersByGroup[initialGroup];
        }
        const requested = state.groups[state.group.id]?.theme ?? invitePayload?.theme;
        const existing = state.groups[state.group.id];
        state.group.joined = !existing || Boolean(existing.joined);
        if (existing && !existing.joined) state.group.routine = normalizeRoutine(existing.routine);
        const taken = sortedGroups().some(group => group.id !== state.group.id && group.theme === requested);
        state.group.theme = validTheme(requested) && (!taken || state.groups[state.group.id]) ? requested : nextTheme();
      }
      const shouldOfferBillingSetup =
        firstSetup && Boolean(state.apiBase) && Boolean(state.user?.email) && !state.paymentMandateSetup;
      if (state.onboardingGroupMode === "create" && !state.apiBase && !String(state.group.joinCode || "").trim()) {
        state.group.joinCode = localJoinCodeFromGroupId(state.group.id);
      }
      upsertGroup(state.group);
      ensureSelfMemberLocal();
      state.onboardingComplete = true;
      clearOnboardingDraft();
      persistCoreState();
      syncGroupUI();
      syncUserUI();
      syncPaymentModel();
      if (state.onboardingGroupMode === "create") {
        await saveGroupToBackend(state.group, { silent: true });
        await ensureInviteCodeFromBackend(state.group.id, { silent: true });
        syncInviteLinkUI();
        updateInvitePreview();
      }
    if (state.apiBase) {
      await upsertProfileToBackend({ silent: true });
      await upsertMemberToBackend(
        {
          groupId: state.group.id,
            userId: state.user.id,
            displayName: state.user.name || "Jij",
            initial: state.user.initial || "Y",
          },
          { silent: true },
      );
      await syncMembersFromBackend({ silent: true });
    }
    if (state.apiBase) {
      await pushLocalGroupsToBackend({ silent: true });
      await pushLocalMembersToBackend({ silent: true });
      await upsertCheckinToBackend({ silent: true });
      await pushLocalLedgerToBackend({ silent: true });
      await syncLedgerFromBackend({ silent: true });
    }
    if (state.apiBase) {
      await testApiConnection(state.apiBase, { silent: true });
      await checkStripeHealth({ silent: true });
    }
      updateHome();
      updateCamera();
      showScreen(state.onboardingMode === "edit" ? state.onboardingReturnTo || "profile" : "home");

      if (shouldOfferBillingSetup && state.stripeReady && !state.paymentMandateSetup) {
        window.setTimeout(() => {
          showSheet({
            label: "Billing",
            title: "Sla nu een payment method op",
            message:
              "Met een mandate kan de backend later miss fees off-session chargen. Dit opent Stripe setup (test) in een nieuw tabblad.",
            primary: "Open billing",
            secondary: "Later",
            onPrimary: () => showScreen("billing"),
          });
        }, 50);
      }
    };

    if (mode === "join") {
      state.onboardingGroupMode = "join";

      if (!groupCode) {
        showSheet({
          label: "Join",
          title: "Vul een group code in",
          message: "Gebruik een invite code (`code_...`) of een group id (`group_...`).",
        });
        document.querySelector("#onboard-group-code")?.focus();
        return;
      }

      if (!state.apiBase) {
        if (invitePayload?.id) {
          const group = normalizeBackendGroup(invitePayload) || {
            id: invitePayload.id,
            name: invitePayload.name,
            deadline: invitePayload.deadline,
            feeLabel: invitePayload.feeLabel,
            destinationLabel: invitePayload.destinationLabel,
            membersCount: 4,
            joinCode: groupCode,
          };
          state.group = { ...state.group, ...group, id: group.id, joinCode: groupCode };
          state.activeGroupId = group.id;
          await finalize();
          setLiveStatus("Je doet mee met " + state.group.name);
          return;
        }
        const localGroup = findLocalGroupByCode(groupCode);
        if (localGroup?.id) {
          state.group = {
            ...state.group,
            ...localGroup,
            id: localGroup.id,
            joinCode: String(localGroup.joinCode || localGroup.join_code || groupCode).trim(),
          };
          state.activeGroupId = localGroup.id;
          await finalize();
          setLiveStatus("Je doet mee met " + state.group.name);
          return;
        }

        showSheet({
          label: "Join",
          title: "Plak de volledige uitnodiging",
          message: "Deze code is hier niet bekend. Vraag je vriend om de groepslink en plak die in het veld.",
        });
        return;
      }

    try {
      const rawGroup = await fetchBackendGroupByCode({ apiBase: state.apiBase, groupCode });
      const group = normalizeBackendGroup(rawGroup);
      if (!group) throw new Error("group_invalid");
      if (!rawGroup.routine && invitePayload?.id === group.id) group.routine = normalizeRoutine(invitePayload.routine);
      state.group = { ...state.group, ...group, id: group.id, joinCode: group.joinCode || groupCode };
      state.activeGroupId = group.id;
      await finalize();
      setLiveStatus("Je doet mee met " + state.group.name);
    } catch (error) {
      console.warn("join_backend_failed", error);
      showSheet({
        label: "Join",
        title: "Groep niet gevonden",
        message: "Controleer je uitnodigingslink en probeer het opnieuw.",
      });
    }
    return;
  }

  state.onboardingGroupMode = "create";
  await finalize();
  } catch (error) {
    console.warn("onboarding_submit_failed", error);
    showSheet({
      label: "Onboarding",
      title: "Opslaan mislukt",
      message: "Er ging iets mis tijdens setup. Probeer opnieuw of ga tijdelijk door zonder account.",
    });
  } finally {
    setOnboardingSubmitBusy(false);
  }
});

document.querySelectorAll("[data-screen-target]").forEach((button) => {
  button.addEventListener("click", () => showScreen(button.dataset.screenTarget));
});


window.addEventListener("hashchange", () => {
  if (openScoreRoute()) return;
  const { screen } = parseHashRoute();
  if (screen === "onboard") {
    enterOnboarding({ mode: state.onboardingComplete ? "edit" : "setup" });
    return;
  }
  if (screen === "builder") return workoutBuilder.library();
  if (screens[screen]) {
    handleCheckoutReturnFromHash();
    showScreen(screen);
    return;
  }
  showScreen("home");
});

async function bootstrapBackendSync() {
  if (!state.apiBase) return;
  await syncProfileFromBackend({ silent: true });
  const needsStripeRehydrate = Boolean(state.user?.email) && !(state.stripeCustomerId || state.stripeSubscriptionId);
  if (needsStripeRehydrate) {
    await syncStripeIdsFromEmail({ silent: true });
  }
  await syncGroupsFromBackend({ silent: true });
  await syncMembersFromBackend({ silent: true });
  await syncCheckinsFromBackend({ silent: true });
  await syncLedgerFromBackend({ silent: true });
}

const workoutBuilder = setupWorkoutBuilder();
hydrateFromStorage();
const invite = consumeJoinInviteFromUrl();
if (invite) state.pendingInvite = invite;
syncSupabaseStatusPill();
renderGroupSelector();
syncGroupUI();
syncUserUI();
syncPaymentModel();
syncLedgerUI();
renderMemberList();
updateInvitePreview();
updateHome();
updateCamera();
bootstrapBackendSync();

const stored = loadModel();
const { screen: initialScreen } = parseHashRoute();
function bootApp() {
  if (!invite && openScoreRoute()) return;
  const shouldOnboard = Boolean(invite?.join) || !stored?.onboardingComplete || !stored?.user?.name;
  if (shouldOnboard) {
    enterOnboarding({ mode: "setup", returnTo: "home" });
    return;
  }
  if (initialScreen === "onboard") {
    enterOnboarding({ mode: "edit", returnTo: "profile" });
    return;
  }
  if (initialScreen === "builder") return workoutBuilder.library();
  if (screens[initialScreen]) {
    handleCheckoutReturnFromHash();
    showScreen(initialScreen);
    return;
  }
  showScreen("home");
}

bootApp();

window.setInterval(refreshVisibleScores, 15000);
document.addEventListener("visibilitychange", refreshVisibleScores);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    if (activeCameraScreen()) {
      if (isSheetOpen()) closeSheet();
      showScreen("home");
    }
  } else if (workout.day !== localDay()) {
    updateHome();
    updateCamera();
    renderMemberList();
  }
});
