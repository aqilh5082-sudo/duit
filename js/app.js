/* =========================================================
   Duit — app logic
   ========================================================= */

import {
  createDemoStore,
  createCloudStore,
  isCloudConfigured,
  isDemoMode,
  setDemoMode,
  DEMO_EMAIL,
  uid
} from "./store.js";

/* ---------------- tiny helpers ---------------- */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const PALETTE = [
  "#f97316", "#ef4444", "#ec4899", "#a855f7", "#8b5cf6", "#6366f1",
  "#3b82f6", "#0ea5e9", "#14b8a6", "#22c55e", "#84cc16", "#f59e0b", "#64748b"
];

const amountNF = new Intl.NumberFormat("en-MY", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

function pad(n) { return String(n).padStart(2, "0"); }
function money(n) { return "RM " + amountNF.format(Math.abs(Number(n) || 0)); }
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
function initial(name) {
  const s = String(name || "?").trim();
  return s ? s.charAt(0).toUpperCase() : "?";
}
function safeColor(color) {
  return /^#[0-9a-f]{6}$/i.test(String(color)) ? color : "#94a3b8";
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function monthKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}
function parseMonth(key) {
  const [y, m] = key.split("-").map(Number);
  return { y, m: m - 1 };
}
function shiftMonth(key, delta) {
  const { y, m } = parseMonth(key);
  return monthKey(new Date(y, m + delta, 1));
}
function monthLabel(key) {
  const { y, m } = parseMonth(key);
  return new Date(y, m, 1).toLocaleDateString("en-MY", { month: "long", year: "numeric" });
}
function shortMonth(key) {
  const { y, m } = parseMonth(key);
  return new Date(y, m, 1).toLocaleDateString("en-MY", { month: "short" });
}
function formatTxDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return iso;
  const opts = { day: "numeric", month: "short" };
  if (y !== new Date().getFullYear()) opts.year = "numeric";
  return new Date(y, m - 1, d).toLocaleDateString("en-MY", opts);
}
function currentMonthKey() { return monthKey(new Date()); }
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/* ---------------- state ---------------- */

const SPACE_KEY = "duit.space";

const state = {
  store: null,
  user: null,
  spaces: [],
  spaceId: null,
  members: [],
  categories: [],
  transactions: [],
  page: "overview",
  month: currentMonthKey(),
  txMonth: currentMonthKey(),
  txAllTime: false,
  filters: { type: "all", category: "all", search: "" },
  charts: { donut: null, bar: null },
  editingTxId: null,
  editingCategoryId: null,
  confirmAction: null,
  authMode: "signin",
  theme: "light",
  unsubscribe: null,
  readOnly: false,
  shareCode: null
};

/* ---------------- data helpers ---------------- */

function categoryById(id) {
  return state.categories.find((c) => c.id === id) || null;
}
function currentSpace() {
  return state.spaces.find((s) => s.id === state.spaceId) || null;
}
function currentMember() {
  return state.members.find((m) => m.user_id === state.user?.id) || null;
}
function isSpaceOwner() {
  const space = currentSpace();
  return !!space && (space.role === "owner" || space.owner_id === state.user?.id);
}
function isSharedSpace() {
  return state.readOnly || state.members.length > 1;
}
function memberName(userId) {
  const member = state.members.find((m) => (m.user_id || m.id) === userId);
  const name = member?.display_name || (member?.email ? member.email.split("@")[0] : "");
  return name || "Member";
}
function categoryTransactionsCount(id) {
  return state.transactions.filter((t) => t.category_id === id).length;
}
function sortTxList(list) {
  return [...list].sort((a, b) => {
    if (a.occurred_on !== b.occurred_on) return a.occurred_on < b.occurred_on ? 1 : -1;
    return String(b.created_at || "").localeCompare(String(a.created_at || ""));
  });
}
function monthTotals(key) {
  let income = 0, expense = 0;
  for (const t of state.transactions) {
    if (!t.occurred_on || t.occurred_on.slice(0, 7) !== key) continue;
    if (t.kind === "income") income += Number(t.amount) || 0;
    else expense += Number(t.amount) || 0;
  }
  return { income, expense, saved: income - expense };
}
function transactionsInMonth(key) {
  return state.transactions.filter((t) => t.occurred_on && t.occurred_on.slice(0, 7) === key);
}
function compactNumber(v) {
  const abs = Math.abs(v);
  if (abs >= 1000) {
    const k = abs / 1000;
    return (v < 0 ? "-" : "") + (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + "k";
  }
  return String(v);
}

/* ---------------- boot ---------------- */

applyTheme(localStorage.getItem("duit.theme") || "light");
wireStaticEvents();
buildColorSwatches();

boot();

function shareCodeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get("team") || params.get("code") || params.get("share") || "").trim();
}

async function boot() {
  const config = window.APP_CONFIG || {};
  const cloudReady = isCloudConfigured(config);
  const shareCode = shareCodeFromUrl();

  if (!cloudReady) {
    const notice = $("#configNotice");
    if (notice) notice.hidden = false;
  }

  if (isDemoMode()) {
    state.store = createDemoStore();
    if (shareCode) {
      await state.store.init();
      await startSharedWorkspace(shareCode);
    } else {
      await startWorkspace();
    }
    return;
  }

  if (shareCode) {
    if (!cloudReady) {
      showAuth();
      authError("This shared link needs cloud sync to be connected.");
      hideBoot();
      return;
    }
    try {
      state.store = await createCloudStore(config);
      await state.store.init();
      await startSharedWorkspace(shareCode);
    } catch (err) {
      console.error(err);
      showAuth();
      authError("Couldn't open this shared team: " + err.message);
      hideBoot();
    }
    return;
  }

  if (!cloudReady) {
    showAuth();
    hideBoot();
    return;
  }

  try {
    state.store = await createCloudStore(config);
    const user = await state.store.init();
    if (user) {
      await startWorkspace();
    } else {
      showAuth();
      hideBoot();
    }
  } catch (err) {
    console.error(err);
    showAuth();
    authError("Couldn't reach the cloud service. Check your internet connection and the keys in js/config.js.");
    hideBoot();
  }
}

function applyReadOnlyUi() {
  const on = !!state.readOnly;
  document.body.classList.toggle("readonly-mode", on);

  // hide mutation controls
  ["#openAddTxBtn", "#openAddTxBtn2", "#openAddTxBtnMobile", "#openAddTxBtnEmpty",
   "#addCategoryBtn", "#openCategoryInline", "#exportCsvBtn", "#backupBtn", "#restoreBtn",
   "#saveNameBtn", "#createTeamBtn", "#joinTeamBtn", "#teamRenameBtn", "#leaveSpaceBtn",
   "#deleteSpaceBtn", "#signOutBtn", "#signOutSettings", "#manageSpaceBtn", "#inviteBtn", "#inviteBtnMobile",
   "#themeToggle", "#themeToggleMobile"
  ].forEach((sel) => { const el = $(sel); if (el) el.hidden = on ? true : el.hidden; });

  // show theme toggles? keep them usable
  ["#themeToggle", "#themeToggleMobile"].forEach((sel)=>{ const el=$(sel); if(el) el.hidden=false; });

  // disable inputs that shouldn't be used
  ["#displayNameInput", "#teamNameInput", "#newTeamName", "#joinCodeInput"].forEach((sel) => {
    const el = $(sel); if (el) el.disabled = on;
  });

  // nav: hide settings page in read-only (has account actions) but keep categories/transactions view
  const settingsNavs = $$('.nav-item[data-page="settings"]');
  settingsNavs.forEach((el) => { el.hidden = on; });

  // show a banner
  let banner = $("#readonlyBanner");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "readonlyBanner";
    banner.className = "readonly-banner";
    banner.innerHTML = `
      <div class="readonly-banner-inner">
        <span class="readonly-pill"><svg class="icon"><use href="#i-eye"/></svg>Read-only shared view</span>
        <span id="readonlyBannerText" class="readonly-text"></span>
        <span class="readonly-actions">
          <button id="copyShareLinkBtn" class="btn btn-ghost btn-sm" type="button"><svg class="icon"><use href="#i-copy"/></svg>Copy link</button>
          <a id="readonlySignInLink" class="btn btn-primary btn-sm" href="./">Sign in</a>
        </span>
      </div>`;
    const main = document.querySelector(".main");
    const topbar = document.querySelector(".mobile-topbar");
    if (topbar) topbar.insertAdjacentElement("afterend", banner);
    else if (main) main.prepend(banner);
  }
  banner.hidden = !on;
  const txt = $("#readonlyBannerText");
  if (txt) txt.textContent = on ? `You're viewing “${currentSpace()?.name || "this team"}”. You can see records, but you can't edit.` : "";
  const copyBtn = $("#copyShareLinkBtn");
  if (copyBtn && !copyBtn.dataset.wired) {
    copyBtn.dataset.wired = "1";
    copyBtn.addEventListener("click", copyShareLink);
  }
  const signIn = $("#readonlySignInLink");
  if (signIn) signIn.href = window.location.origin + window.location.pathname;
}

function shareLinkForCurrentSpace() {
  const space = currentSpace();
  const code = (state.readOnly ? state.shareCode : (space?.view_code || space?.invite_code)) || "";
  const url = new URL(window.location.origin + window.location.pathname);
  if (code) url.searchParams.set("team", code);
  return url.toString();
}

async function rotateCurrentViewLink() {
  if (state.readOnly) return;
  const space = currentSpace();
  if (!space) return;
  try {
    const code = await state.store.rotateViewCode(space.id);
    space.view_code = code;
    const linkEl = $("#inviteDialogLink");
    if (linkEl) linkEl.textContent = shareLinkForCurrentSpace();
    toast("Old view links no longer work. Copy the new link.");
  } catch (err) {
    toast(err.message, "error");
  }
}

async function copyShareLink() {
  const link = shareLinkForCurrentSpace();
  try {
    await navigator.clipboard.writeText(link);
    toast("Share link copied.");
  } catch (err) {
    const area = document.createElement("textarea");
    area.value = link; area.setAttribute("readonly",""); area.style.position="fixed"; area.style.opacity="0";
    document.body.appendChild(area); area.select();
    try { document.execCommand("copy"); toast("Share link copied."); }
    catch (e) { toast("Could not copy automatically: " + link, "error"); }
    area.remove();
  }
}

async function startSharedWorkspace(code) {
  state.readOnly = true;
  state.shareCode = code.trim();
  state.user = { email: "Shared view" };
  const data = await state.store.getSharedSpace(state.shareCode);
  state.spaceId = data.space?.id || null;
  state.spaces = [{
    id: state.spaceId,
    name: data.space?.name || "Shared team",
    role: "viewer",
    invite_code: state.shareCode,
    view_code: state.shareCode
  }];
  state.members = data.members || [];
  state.categories = data.categories || [];
  state.transactions = data.transactions || [];

  state.month = currentMonthKey();
  state.txMonth = currentMonthKey();
  state.txAllTime = false;
  state.filters = { type: "all", category: "all", search: "" };
  const searchInput = $("#filterSearch");
  if (searchInput) searchInput.value = "";

  applyReadOnlyUi();
  goToPage("overview", { silent: true });
  renderEverything();
  applyReadOnlyUi();
  showApp();
  requestAnimationFrame(() => renderCharts());
  toast("Viewing a shared team (read-only).");
}

function refreshCurrentView() {
  if (!state.store) return;
  if (state.readOnly) { refreshSharedSpace(); return; }
  if (state.spaceId) refreshFromServer(state.spaceId);
}

async function refreshSharedSpace() {
  if (!state.shareCode) return;
  try {
    const data = await state.store.getSharedSpace(state.shareCode);
    state.spaces = [{
      id: data.space?.id || state.spaceId,
      name: data.space?.name || "Shared team",
      role: "viewer",
      invite_code: state.shareCode,
      view_code: state.shareCode
    }];
    state.members = data.members || [];
    state.categories = data.categories || [];
    state.transactions = data.transactions || [];
    renderEverything();
    applyReadOnlyUi();
  } catch (err) {
    console.warn("Couldn't refresh shared team:", err);
  }
}

function hideBoot() {
  const boot = $("#bootScreen");
  if (boot) boot.hidden = true;
}
function showAuth() {
  $("#mainApp").hidden = true;
  $("#authScreen").hidden = false;
  hideBoot();
}
function showApp() {
  $("#authScreen").hidden = true;
  $("#mainApp").hidden = false;
  hideBoot();
}

async function startWorkspace() {
  state.user = state.store.getUser();
  try {
    if (state.store.mode === "cloud" && typeof state.store.ensurePersonalSpace === "function") {
      await state.store.ensurePersonalSpace();
    }
    state.spaces = await state.store.loadSpaces();
    const saved = localStorage.getItem(SPACE_KEY);
    const startId = state.spaces.some((s) => s.id === saved) ? saved : state.spaces[0]?.id;
    if (!startId) throw new Error("No space was found for this account.");
    await loadSpaceData(startId);
  } catch (err) {
    console.error(err);
    toast("Could not load your records: " + err.message, "error");
  }

  state.month = currentMonthKey();
  state.txMonth = currentMonthKey();
  state.txAllTime = false;
  state.filters = { type: "all", category: "all", search: "" };
  const searchInput = $("#filterSearch");
  if (searchInput) searchInput.value = "";
  goToPage("overview", { silent: true });
  renderEverything();
  showApp();
  requestAnimationFrame(() => renderCharts());
  startRealtime();
}

async function loadSpaceData(spaceId) {
  const store = state.store;
  if (typeof store.ensureSeedCategories === "function") {
    await store.ensureSeedCategories(spaceId);
  }
  const [data, members] = await Promise.all([
    store.loadAll(spaceId),
    typeof store.loadMembers === "function" ? store.loadMembers(spaceId) : Promise.resolve([])
  ]);
  state.spaceId = spaceId;
  localStorage.setItem(SPACE_KEY, spaceId);
  state.categories = data.categories || [];
  state.transactions = data.transactions || [];
  state.members = members || [];
}

async function switchSpace(spaceId) {
  if (state.readOnly) return;
  if (!spaceId || spaceId === state.spaceId) return;
  try {
    await loadSpaceData(spaceId);
    state.filters = { ...state.filters, category: "all" };
    const catSelect = $("#filterCategory");
    if (catSelect) catSelect.value = "all";
    renderEverything();
    requestAnimationFrame(() => renderCharts());
    startRealtime();
  } catch (err) {
    toast("Could not open that space: " + err.message, "error");
  }
}

async function refreshSpaces(preferredId) {
  state.spaces = await state.store.loadSpaces();
  if (!state.spaces.length) {
    await state.store.createSpace("My money");
    state.spaces = await state.store.loadSpaces();
  }
  const exists = (id) => id && state.spaces.some((s) => s.id === id);
  const target = exists(preferredId) ? preferredId : exists(state.spaceId) ? state.spaceId : state.spaces[0].id;
  await loadSpaceData(target);
  renderEverything();
  requestAnimationFrame(() => renderCharts());
  startRealtime();
}

/* ---------------- live updates ---------------- */

let refreshTimer = null;
let refreshing = false;

function startRealtime() {
  if (state.unsubscribe) {
    try { state.unsubscribe(); } catch (err) { /* already closed */ }
    state.unsubscribe = null;
  }
  if (!state.store || typeof state.store.subscribe !== "function" || !state.spaceId) return;
  const spaceId = state.spaceId;
  state.unsubscribe = state.store.subscribe(spaceId, () => {
    if (spaceId !== state.spaceId) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refreshFromServer(spaceId), 650);
  });
}

async function refreshFromServer(spaceId) {
  if (state.readOnly) return;
  if (refreshing || !state.store || spaceId !== state.spaceId) return;
  refreshing = true;
  try {
    const [data, members] = await Promise.all([
      state.store.loadAll(spaceId),
      typeof state.store.loadMembers === "function" ? state.store.loadMembers(spaceId) : Promise.resolve(state.members)
    ]);
    if (spaceId !== state.spaceId) return;
    state.categories = data.categories || [];
    state.transactions = data.transactions || [];
    state.members = members || [];
    renderEverything();
    if (state.page === "overview") requestAnimationFrame(() => renderCharts());
  } catch (err) {
    console.warn("Could not refresh records:", err);
  } finally {
    refreshing = false;
  }
}

/* ---------------- auth ---------------- */

function switchAuthMode(mode) {
  state.authMode = mode;
  $$(".auth-tab").forEach((tab) => {
    const active = tab.dataset.authTab === mode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  });
  if (mode === "signup") {
    $("#authTitle").textContent = "Create your account";
    $("#authSubtitle").textContent = "A minute to set up. Free, forever.";
    $("#authSubmit").textContent = "Create account";
    $("#authPassword").setAttribute("autocomplete", "new-password");
  } else {
    $("#authTitle").textContent = "Welcome back";
    $("#authSubtitle").textContent = "Sign in to pick up where you left off.";
    $("#authSubmit").textContent = "Sign in";
    $("#authPassword").setAttribute("autocomplete", "current-password");
  }
  authError("");
  hideAuthInfo();
}

function authError(message) {
  const el = $("#authError");
  el.textContent = message;
  el.hidden = !message;
  if (message) hideAuthInfo();
}
function hideAuthInfo() {
  const el = $("#authInfo");
  el.hidden = true;
  el.textContent = "";
}
function showAuthInfo(message) {
  const el = $("#authInfo");
  el.textContent = message;
  el.hidden = false;
  authError("");
}
function setAuthBusy(busy) {
  const btn = $("#authSubmit");
  btn.disabled = busy;
  btn.textContent = busy
    ? (state.authMode === "signup" ? "Creating account…" : "Signing in…")
    : (state.authMode === "signup" ? "Create account" : "Sign in");
}
function friendlyAuthError(message) {
  const m = String(message).toLowerCase();
  if (m.includes("invalid login")) return "Email or password is incorrect.";
  if (m.includes("email not confirmed")) return "Please confirm your email first — check your inbox.";
  if (m.includes("already registered") || m.includes("already exists")) return "That email already has an account. Try signing in.";
  if (m.includes("password should be")) return "Password must be at least 6 characters.";
  if (m.includes("rate limit")) return "Too many attempts. Please wait a minute and try again.";
  if (m.includes("signups not allowed")) return "New sign-ups are turned off in your Supabase project. Enable them under Authentication → Providers → Email.";
  return message;
}

async function ensureCloudStore() {
  if (state.store && state.store.mode === "cloud") return state.store;
  const config = window.APP_CONFIG || {};
  if (!isCloudConfigured(config)) {
    throw new Error("Cloud sync isn't set up yet. Add your Supabase URL and anon key in js/config.js — or use the demo.");
  }
  state.store = await createCloudStore(config);
  await state.store.init();
  return state.store;
}

/* ---------------- theme ---------------- */

function applyTheme(theme) {
  state.theme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = state.theme;
  localStorage.setItem("duit.theme", state.theme);
  $$(".theme-seg button").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.themeSet === state.theme);
  });
  if (state.store) requestAnimationFrame(() => renderCharts());
}
function toggleTheme() {
  applyTheme(state.theme === "dark" ? "light" : "dark");
}

/* ---------------- navigation ---------------- */

function goToPage(page, opts = {}) {
  state.page = page;
  $$(".page").forEach((el) => {
    el.hidden = el.id !== "page-" + page;
  });
  $$(".nav-item[data-page]").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.page === page);
  });
  if (page === "overview") {
    requestAnimationFrame(() => renderCharts());
  }
  if (!opts.silent) window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------------- render everything ---------------- */

function renderEverything() {
  renderHeader();
  renderFilterOptions();
  renderOverview();
  renderTransactions();
  renderCategories();
  renderSettings();
}

function renderHeader() {
  renderSpaces();
  const email = state.user?.email || "—";
  $("#userEmail").textContent = email;
  $("#userInitial").textContent = initial(email);
  $("#settingsEmail").textContent = email;
  $("#settingsAvatar").textContent = initial(email);
  $("#settingsMode").textContent = state.store?.demo
    ? "Demo mode — data stays in this browser"
    : "Cloud sync — available on all your devices";

  $("#monthLabel").textContent = monthLabel(state.month);
  $("#monthThis").hidden = state.month === currentMonthKey();
  $("#txMonthLabel").textContent = state.txAllTime ? "All time" : monthLabel(state.txMonth);
  $("#txAllTime").classList.toggle("is-active", state.txAllTime);
}

function renderSpaces() {
  const options = state.spaces
    .map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`)
    .join("");
  $$("#spaceSelect, #spaceSelectMobile").forEach((sel) => {
    sel.innerHTML = options;
    sel.value = state.spaceId || "";
  });
  const badge = $("#spaceMemberBadge");
  if (badge) badge.textContent = isSharedSpace() ? `${state.members.length} people` : "Just you";
}

function renderOverview() {
  const totals = monthTotals(state.month);
  const prevKey = shiftMonth(state.month, -1);
  const prev = monthTotals(prevKey);
  const prevShort = shortMonth(prevKey);

  $("#statIncome").textContent = money(totals.income);
  $("#statExpense").textContent = money(totals.expense);
  $("#statSaved").textContent = (totals.saved < 0 ? "− " : "") + money(totals.saved);

  const rate = totals.income > 0 ? (totals.saved / totals.income) * 100 : 0;
  $("#statRate").textContent = `${Math.round(rate)}%`;

  setDelta($("#statIncomeDelta"), totals.income, prev.income, true, prevShort);
  setDelta($("#statExpenseDelta"), totals.expense, prev.expense, false, prevShort);
  setDelta($("#statSavedDelta"), totals.saved, prev.saved, true, prevShort);

  const rateEl = $("#statRateSub");
  if (totals.income > 0 && prev.income > 0) {
    const prevRate = (prev.saved / prev.income) * 100;
    const diff = rate - prevRate;
    if (Math.abs(diff) < 0.5) {
      rateEl.textContent = "Same rate as last month";
      rateEl.className = "stat-delta neutral";
    } else {
      rateEl.textContent = `${diff > 0 ? "↑" : "↓"} ${Math.abs(diff).toFixed(0)} pts vs ${prevShort}`;
      rateEl.className = "stat-delta " + (diff > 0 ? "good" : "bad");
    }
  } else {
    rateEl.textContent = "of money in kept";
    rateEl.className = "stat-delta neutral";
  }

  const donut = donutItems();
  const txCount = transactionsInMonth(state.month).length;
  $("#donutSub").textContent = `${monthLabel(state.month)} · ${txCount} transaction${txCount === 1 ? "" : "s"}`;
  $("#donutTotal").textContent = money(donut.total);

  const recent = transactionsInMonth(state.month).slice(0, 5);
  const recentSub = $("#recentSub");
  recentSub.textContent = monthLabel(state.month) + (isSharedSpace() ? ` · shared with ${state.members.length} people` : "");
  const recentList = $("#recentList");
  const recentEmpty = $("#recentEmpty");
  if (recent.length) {
    recentEmpty.hidden = true;
    recentList.hidden = false;
    recentList.innerHTML = recent.map(txItemHTML).join("");
  } else {
    recentEmpty.hidden = false;
    recentList.hidden = true;
    recentList.innerHTML = "";
  }

  if (state.page === "overview") renderCharts();
}

function setDelta(el, current, previous, goodWhenUp, prevShort) {
  if (!el) return;
  if (previous === 0 && current === 0) {
    el.textContent = "No activity last month";
    el.className = "stat-delta neutral";
    return;
  }
  if (previous === 0) {
    el.textContent = "New this month";
    el.className = "stat-delta neutral";
    return;
  }
  const diff = current - previous;
  if (Math.abs(diff) < 0.005) {
    el.textContent = `Same as ${prevShort}`;
    el.className = "stat-delta neutral";
    return;
  }
  const up = diff > 0;
  const pct = Math.round((Math.abs(diff) / Math.abs(previous)) * 100);
  const cls = up === goodWhenUp ? "good" : "bad";
  el.textContent = `${up ? "↑" : "↓"} ${money(Math.abs(diff))} (${pct}%) vs ${prevShort}`;
  el.className = "stat-delta " + cls;
}

function donutItems() {
  const byCategory = new Map();
  for (const t of state.transactions) {
    if (t.kind !== "expense") continue;
    if (!t.occurred_on || t.occurred_on.slice(0, 7) !== state.month) continue;
    const key = t.category_id || "__none__";
    byCategory.set(key, (byCategory.get(key) || 0) + (Number(t.amount) || 0));
  }
  const items = Array.from(byCategory.entries()).map(([id, value]) => {
    const cat = id === "__none__" ? null : categoryById(id);
    return {
      id,
      name: cat?.name || "Uncategorized",
      color: safeColor(cat?.color),
      value
    };
  }).sort((a, b) => b.value - a.value);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  return { items, total };
}

function txItemHTML(t) {
  const cat = categoryById(t.category_id);
  const color = safeColor(cat?.color);
  const name = cat?.name || "Uncategorized";
  const isIncome = t.kind === "income";
  const byName = isSharedSpace() && t.created_by
    ? (t.created_by === state.user?.id ? "You" : memberName(t.created_by))
    : "";
  return `<div class="tx-item" data-tx-id="${esc(t.id)}">
    <div class="tx-main">
      <span class="tx-badge ${isIncome ? "is-income" : "is-expense"}" style="background:color-mix(in srgb, ${color} 15%, transparent);color:${color}">${esc(initial(name))}</span>
      <div class="tx-info">
        <span class="tx-title">${esc(name)}</span>
        <span class="tx-sub">${esc(formatTxDate(t.occurred_on))}${t.note ? `<span class="sep">·</span>${esc(t.note)}` : ""}${byName ? `<span class="sep">·</span><span class="tx-by">by ${esc(byName)}</span>` : ""}</span>
      </div>
    </div>
    <span class="tx-amount ${isIncome ? "is-income" : "is-expense"}">${isIncome ? "+" : "−"} ${money(t.amount)}</span>
    <div class="tx-actions">
      <button class="icon-btn" type="button" data-edit-tx="${esc(t.id)}" title="Edit" aria-label="Edit transaction"><svg class="icon"><use href="#i-pencil"/></svg></button>
      <button class="icon-btn danger" type="button" data-delete-tx="${esc(t.id)}" title="Delete" aria-label="Delete transaction"><svg class="icon"><use href="#i-trash"/></svg></button>
    </div>
  </div>`;
}

/* ---------------- charts ---------------- */

function renderCharts() {
  if (!window.Chart) return;
  if (!state.store) return;

  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 11;
  Chart.defaults.color = cssVar("--muted");

  renderDonutChart();
  renderBarChart();
}

function renderDonutChart() {
  const canvas = $("#donutCanvas");
  const empty = $("#donutEmpty");
  const center = $(".donut-center");
  const legend = $("#categoryLegend");
  const { items, total } = donutItems();

  if (state.charts.donut) {
    state.charts.donut.destroy();
    state.charts.donut = null;
  }

  if (!items.length) {
    canvas.hidden = true;
    center.hidden = true;
    empty.hidden = false;
    legend.innerHTML = "";
    return;
  }

  canvas.hidden = false;
  center.hidden = false;
  empty.hidden = true;

  const surface = cssVar("--surface");
  state.charts.donut = new Chart(canvas, {
    type: "doughnut",
    data: {
      labels: items.map((i) => i.name),
      datasets: [{
        data: items.map((i) => i.value),
        backgroundColor: items.map((i) => i.color),
        borderColor: surface,
        borderWidth: 3,
        hoverOffset: 5,
        borderRadius: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "68%",
      animation: { duration: 500 },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) {
              const value = ctx.parsed || 0;
              const pct = total ? Math.round((value / total) * 100) : 0;
              return ` ${ctx.label}: ${money(value)} (${pct}%)`;
            }
          }
        }
      }
    }
  });

  const shown = items.slice(0, 6);
  legend.innerHTML = shown.map((item) => `<li>
      <span class="dot" style="background:${item.color}"></span>
      <span class="legend-name" title="${esc(item.name)}">${esc(item.name)}</span>
      <span class="legend-val">${money(item.value)}</span>
    </li>`).join("") +
    (items.length > 6 ? `<li class="legend-more">+ ${items.length - 6} more categor${items.length - 6 === 1 ? "y" : "ies"}</li>` : "");
}

function renderBarChart() {
  const canvas = $("#barCanvas");
  const empty = $("#barEmpty");

  if (state.charts.bar) {
    state.charts.bar.destroy();
    state.charts.bar = null;
  }

  const months = [];
  for (let i = 5; i >= 0; i--) months.push(shiftMonth(state.month, -i));
  const incomes = months.map((m) => monthTotals(m).income);
  const expenses = months.map((m) => monthTotals(m).expense);
  const hasData = incomes.some((v) => v > 0) || expenses.some((v) => v > 0);

  if (!hasData) {
    canvas.hidden = true;
    empty.hidden = false;
    return;
  }

  canvas.hidden = false;
  empty.hidden = true;

  const grid = cssVar("--border");
  const muted = cssVar("--muted");

  state.charts.bar = new Chart(canvas, {
    type: "bar",
    data: {
      labels: months.map(shortMonth),
      datasets: [
        {
          label: "Money in",
          data: incomes,
          backgroundColor: cssVar("--income"),
          borderRadius: 6,
          maxBarThickness: 26,
          categoryPercentage: 0.62,
          barPercentage: 0.85
        },
        {
          label: "Money out",
          data: expenses,
          backgroundColor: cssVar("--expense"),
          borderRadius: 6,
          maxBarThickness: 26,
          categoryPercentage: 0.62,
          barPercentage: 0.85
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 500 },
      interaction: { mode: "index", intersect: false },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { color: muted, font: { size: 11 } }
        },
        y: {
          beginAtZero: true,
          grid: { color: grid, drawTicks: false },
          border: { display: false },
          ticks: {
            color: muted,
            padding: 8,
            callback: (value) => compactNumber(value)
          }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label(ctx) { return ` ${ctx.dataset.label}: ${money(ctx.parsed.y)}`; }
          }
        }
      }
    }
  });
}

/* ---------------- transactions page ---------------- */

function filteredTransactions() {
  const f = state.filters;
  const q = f.search.toLowerCase();
  return state.transactions.filter((t) => {
    if (!state.txAllTime && (!t.occurred_on || t.occurred_on.slice(0, 7) !== state.txMonth)) return false;
    if (f.type !== "all" && t.kind !== f.type) return false;
    if (f.category !== "all") {
      if (f.category === "none") { if (t.category_id) return false; }
      else if (t.category_id !== f.category) return false;
    }
    if (q) {
      const catName = categoryById(t.category_id)?.name || "uncategorized";
      if (!String(t.note || "").toLowerCase().includes(q) && !catName.toLowerCase().includes(q)) return false;
    }
    return true;
  });
}

function renderTransactions() {
  const list = filteredTransactions();
  const listEl = $("#txList");
  const emptyEl = $("#txEmpty");

  if (list.length) {
    emptyEl.hidden = true;
    listEl.hidden = false;
    listEl.innerHTML = list.map(txItemHTML).join("");
  } else {
    emptyEl.hidden = false;
    listEl.hidden = true;
    listEl.innerHTML = "";
  }

  const totalIn = list.filter((t) => t.kind === "income").reduce((s, t) => s + Number(t.amount), 0);
  const totalOut = list.filter((t) => t.kind === "expense").reduce((s, t) => s + Number(t.amount), 0);
  $("#txCount").textContent = `${list.length} transaction${list.length === 1 ? "" : "s"}`;
  $("#txTotalIn").textContent = money(totalIn);
  $("#txTotalOut").textContent = money(totalOut);

  $("#txMonthLabel").textContent = state.txAllTime ? "All time" : monthLabel(state.txMonth);
  $("#txAllTime").classList.toggle("is-active", state.txAllTime);
}

function renderFilterOptions() {
  const sel = $("#filterCategory");
  const current = state.filters.category;
  const opts = ['<option value="all">All categories</option>'];
  if (state.transactions.some((t) => !t.category_id)) {
    opts.push('<option value="none">Uncategorized</option>');
  }
  for (const kind of ["expense", "income"]) {
    const cats = state.categories.filter((c) => c.kind === kind);
    if (!cats.length) continue;
    opts.push(`<optgroup label="${kind === "expense" ? "Money out" : "Money in"}">`);
    for (const c of cats) {
      opts.push(`<option value="${esc(c.id)}">${esc(c.name)}</option>`);
    }
    opts.push("</optgroup>");
  }
  sel.innerHTML = opts.join("");
  sel.value = current;
  if (!sel.value) {
    state.filters.category = "all";
    sel.value = "all";
  }
  $("#filterType").value = state.filters.type;
}

/* ---------------- categories page ---------------- */

function renderCategories() {
  const expense = state.categories.filter((c) => c.kind === "expense");
  const income = state.categories.filter((c) => c.kind === "income");

  $("#expenseCatCount").textContent = expense.length;
  $("#incomeCatCount").textContent = income.length;
  $("#expenseCatGrid").innerHTML = expense.map(categoryCardHTML).join("");
  $("#incomeCatGrid").innerHTML = income.map(categoryCardHTML).join("");
  $("#categoryEmpty").hidden = state.categories.length > 0;
}

function categoryCardHTML(c) {
  const count = categoryTransactionsCount(c.id);
  const color = safeColor(c.color);
  return `<div class="cat-card" style="border-color:color-mix(in srgb, ${color} 22%, var(--border))">
    <span class="cat-color" style="background:${color}">${esc(initial(c.name))}</span>
    <div class="cat-info">
      <span class="cat-name">${esc(c.name)}</span>
      <span class="cat-meta">${count} transaction${count === 1 ? "" : "s"}</span>
    </div>
    <div class="cat-actions">
      <button class="icon-btn" type="button" data-edit-cat="${esc(c.id)}" title="Edit" aria-label="Edit category"><svg class="icon"><use href="#i-pencil"/></svg></button>
      <button class="icon-btn danger" type="button" data-delete-cat="${esc(c.id)}" title="Delete" aria-label="Delete category"><svg class="icon"><use href="#i-trash"/></svg></button>
    </div>
  </div>`;
}

/* ---------------- settings ---------------- */

function renderSettings() {
  $$(".theme-seg button").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.themeSet === state.theme);
  });
  const mode = $("#settingsMode");
  if (mode) {
    mode.textContent = state.store?.demo
      ? "Demo mode — data stays in this browser"
      : "Cloud sync — available on all your devices";
  }
  const dataSpace = $("#dataSpaceName");
  if (dataSpace) dataSpace.textContent = currentSpace()?.name || "this space";
  renderTeam();
}

function renderTeam() {
  const space = currentSpace();
  const card = $("#teamCard");
  if (card) card.hidden = !space;
  if (!space) return;

  const owner = isSpaceOwner();
  const nameInput = $("#teamNameInput");
  if (nameInput && document.activeElement !== nameInput) nameInput.value = space.name;

  const role = $("#teamRoleBadge");
  if (role) {
    role.textContent = owner ? "Owner" : "Member";
    role.classList.toggle("is-owner", owner);
  }

  const code = space.invite_code || "—";
  const codeEl = $("#inviteCode");
  if (codeEl) codeEl.textContent = code;
  const dialogCode = $("#inviteDialogCode");
  if (dialogCode) dialogCode.textContent = code;
  const dialogName = $("#inviteSpaceName");
  if (dialogName) dialogName.textContent = space.name;

  const count = $("#memberCount");
  if (count) count.textContent = state.members.length;
  const list = $("#teamMembers");
  if (list) list.innerHTML = state.members.map(memberRowHTML).join("");

  if (nameInput) nameInput.disabled = !owner;
  const renameBtn = $("#teamRenameBtn");
  if (renameBtn) renameBtn.hidden = !owner;
  const leaveBtn = $("#leaveSpaceBtn");
  if (leaveBtn) leaveBtn.hidden = owner;
  const deleteBtn = $("#deleteSpaceBtn");
  if (deleteBtn) deleteBtn.hidden = !owner;

  const me = currentMember();
  const nameField = $("#displayNameInput");
  if (nameField && document.activeElement !== nameField) {
    nameField.value = me?.display_name || "";
  }
}

function memberRowHTML(m) {
  const space = currentSpace();
  const isMe = m.user_id === state.user?.id;
  const owner = space?.owner_id === m.user_id;
  const name = m.display_name || (m.email ? m.email.split("@")[0] : "Member");
  const canRemove = isSpaceOwner() && !owner && !isMe;
  return `<div class="member-row">
    <span class="avatar">${esc(initial(name))}</span>
    <div class="member-meta">
      <strong>${esc(name)}${isMe && name !== "You" ? `<span class="you-tag">you</span>` : ""}</strong>
      <span>${esc(m.email || "")}</span>
    </div>
    <span class="role-badge${owner ? " is-owner" : ""}">${owner ? "Owner" : "Member"}</span>
    ${canRemove ? `<button class="icon-btn danger" type="button" data-remove-member="${esc(m.user_id)}" title="Remove from team" aria-label="Remove ${esc(name)}"><svg class="icon"><use href="#i-x"/></svg></button>` : ""}
  </div>`;
}

/* ---------------- transaction dialog ---------------- */

function currentTxKind() {
  return $('input[name="txType"]:checked')?.value || "expense";
}

function populateTxCategories(kind, selectedId) {
  const sel = $("#txCategory");
  const cats = state.categories.filter((c) => c.kind === kind);
  sel.innerHTML = ['<option value="">Uncategorized</option>']
    .concat(cats.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`))
    .join("");
  if (selectedId && cats.some((c) => c.id === selectedId)) sel.value = selectedId;
  else sel.value = cats.length && selectedId === undefined ? cats[0].id : "";
}

function defaultTxDate() {
  const today = todayISO();
  const current = currentMonthKey();
  if (state.page === "transactions" && !state.txAllTime && state.txMonth !== current) {
    return state.txMonth + "-01";
  }
  if (state.page === "overview" && state.month !== current) {
    return state.month + "-01";
  }
  return today;
}

function openTxDialog(tx = null) {
  if (state.readOnly) return;
  state.editingTxId = tx?.id || null;
  $("#txModalTitle").textContent = tx ? "Edit transaction" : "Add transaction";
  $("#txSave").textContent = tx ? "Save changes" : "Save transaction";
  $("#txError").hidden = true;

  const kind = tx?.kind || (state.filters.type === "income" && state.page === "transactions" ? "income" : "expense");
  $$('input[name="txType"]').forEach((r) => { r.checked = r.value === kind; });
  $("#txAmount").value = tx ? Number(tx.amount).toFixed(2) : "";
  $("#txDate").value = tx?.occurred_on || defaultTxDate();
  $("#txNote").value = tx?.note || "";
  populateTxCategories(kind, tx ? (tx.category_id || "") : undefined);

  $("#txDialog").showModal();
  setTimeout(() => $("#txAmount").focus(), 60);
}

async function saveTransaction(event) {
  if (state.readOnly) return;
  event.preventDefault();
  const errEl = $("#txError");
  errEl.hidden = true;

  const kind = currentTxKind();
  const amount = Number($("#txAmount").value);
  const date = $("#txDate").value;
  const categoryId = $("#txCategory").value || null;
  const note = $("#txNote").value.trim();

  if (!(amount > 0)) {
    errEl.textContent = "Enter an amount greater than zero.";
    errEl.hidden = false;
    return;
  }
  if (!date) {
    errEl.textContent = "Choose a date for this transaction.";
    errEl.hidden = false;
    return;
  }

  const payload = {
    amount: Math.round(amount * 100) / 100,
    kind,
    category_id: categoryId,
    note,
    occurred_on: date
  };

  const saveBtn = $("#txSave");
  saveBtn.disabled = true;
  try {
    if (state.editingTxId) {
      const updated = await state.store.updateTransaction(state.editingTxId, payload);
      state.transactions = sortTxList(state.transactions.map((t) => (t.id === updated.id ? updated : t)));
      toast("Transaction updated.");
    } else {
      const created = await state.store.addTransaction({ ...payload, space_id: state.spaceId });
      state.transactions = sortTxList([...state.transactions, created]);
      toast("Transaction added.");
    }
    $("#txDialog").close();
    renderEverything();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    saveBtn.disabled = false;
  }
}

function askDeleteTransaction(id) {
  if (state.readOnly) return;
  const tx = state.transactions.find((t) => t.id === id);
  if (!tx) return;
  const cat = categoryById(tx.category_id)?.name || "Uncategorized";
  const by = isSharedSpace() && tx.created_by && tx.created_by !== state.user?.id
    ? ` Added by ${memberName(tx.created_by)}.`
    : "";
  askConfirm({
    title: "Delete this transaction?",
    text: `${cat} · ${money(tx.amount)} on ${formatTxDate(tx.occurred_on)}.${by} This cannot be undone.`,
    okText: "Delete",
    onOk: async () => {
      await state.store.deleteTransaction(id);
      state.transactions = state.transactions.filter((t) => t.id !== id);
      renderEverything();
      toast("Transaction deleted.");
    }
  });
}

/* ---------------- category dialog ---------------- */

function buildColorSwatches() {
  const wrap = $("#colorSwatches");
  if (!wrap) return;
  wrap.innerHTML = PALETTE.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("");
}

function setSelectedColor(hex) {
  const input = $("#catColor");
  if (input) input.value = hex;
  $$("#colorSwatches .swatch").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.color.toLowerCase() === String(hex).toLowerCase());
  });
}

function openCategoryDialog(category = null, defaultKind = "expense") {
  if (state.readOnly) return;
  state.editingCategoryId = category?.id || null;
  $("#catModalTitle").textContent = category ? "Edit category" : "New category";
  $("#catSave").textContent = category ? "Save changes" : "Save category";
  $("#catError").hidden = true;
  $("#catName").value = category?.name || "";

  const kind = category?.kind || defaultKind;
  $$('input[name="catKind"]').forEach((r) => { r.checked = r.value === kind; });
  setSelectedColor(category?.color || PALETTE[0]);
  $("#catDialog").showModal();
  setTimeout(() => $("#catName").focus(), 60);
}

async function saveCategory(event) {
  if (state.readOnly) return;
  event.preventDefault();
  const errEl = $("#catError");
  errEl.hidden = true;

  const name = $("#catName").value.trim();
  const kind = $('input[name="catKind"]:checked')?.value || "expense";
  const color = $("#catColor").value || "#64748b";

  if (!name) {
    errEl.textContent = "Give this category a name.";
    errEl.hidden = false;
    return;
  }
  const duplicate = state.categories.find(
    (c) => c.id !== state.editingCategoryId && c.kind === kind && c.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    errEl.textContent = "You already have a category with that name.";
    errEl.hidden = false;
    return;
  }

  const saveBtn = $("#catSave");
  saveBtn.disabled = true;
  try {
    let saved = null;
    if (state.editingCategoryId) {
      const updated = await state.store.updateCategory(state.editingCategoryId, { name, kind, color });
      state.categories = state.categories.map((c) => (c.id === updated.id ? updated : c));
      saved = updated;
      toast("Category updated.");
    } else {
      const created = await state.store.addCategory({ name, kind, color, space_id: state.spaceId });
      state.categories = [...state.categories, created];
      saved = created;
      toast("Category added.");
    }
    $("#catDialog").close();
    renderEverything();
    if ($("#txDialog").open && saved) {
      populateTxCategories(currentTxKind(), saved.kind === currentTxKind() ? saved.id : undefined);
    }
  } catch (err) {
    errEl.textContent = err.message;
    errEl.hidden = false;
  } finally {
    saveBtn.disabled = false;
  }
}

function askDeleteCategory(id) {
  if (state.readOnly) return;
  const category = categoryById(id);
  if (!category) return;
  const count = categoryTransactionsCount(id);
  askConfirm({
    title: `Delete “${category.name}”?`,
    text: (count
      ? `${count} transaction${count === 1 ? "" : "s"} will become Uncategorized. Your records won't be deleted.`
      : "This category isn't used by any transactions.") + (isSharedSpace() ? " Everyone in this team uses this category." : ""),
    okText: "Delete",
    onOk: async () => {
      await state.store.deleteCategory(id);
      state.categories = state.categories.filter((c) => c.id !== id);
      state.transactions = state.transactions.map((t) => (t.category_id === id ? { ...t, category_id: null } : t));
      renderEverything();
      toast("Category deleted.");
    }
  });
}

/* ---------------- confirm dialog ---------------- */

function askConfirm({ title, text, okText = "Delete", okClass = "btn-danger", onOk }) {
  $("#confirmTitle").textContent = title;
  $("#confirmText").textContent = text;
  const okBtn = $("#confirmOk");
  okBtn.textContent = okText;
  okBtn.className = "btn " + okClass;
  state.confirmAction = onOk;
  $("#confirmDialog").showModal();
}

/* ---------------- data export / import ---------------- */

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function csvCell(value) {
  const s = String(value ?? "");
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function exportCsv() {
  if (state.readOnly) return;
  if (!state.transactions.length) {
    toast("There are no transactions to export yet.", "error");
    return;
  }
  const shared = isSharedSpace();
  const rows = [shared
    ? ["Date", "Type", "Category", "Amount (MYR)", "Note", "Added by"]
    : ["Date", "Type", "Category", "Amount (MYR)", "Note"]];
  [...state.transactions]
    .sort((a, b) => a.occurred_on.localeCompare(b.occurred_on))
    .forEach((t) => {
      const row = [
        t.occurred_on,
        t.kind === "income" ? "Income" : "Expense",
        categoryById(t.category_id)?.name || "Uncategorized",
        Number(t.amount).toFixed(2),
        t.note || ""
      ];
      if (shared) row.push(t.created_by === state.user?.id ? "You" : memberName(t.created_by));
      rows.push(row);
    });
  const csv = "\uFEFF" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const space = (currentSpace()?.name || "space").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "space";
  downloadFile(`duit-${space}-transactions-${todayISO()}.csv`, csv, "text/csv;charset=utf-8");
  toast("CSV exported.");
}

function backupJson() {
  if (state.readOnly) return;
  const space = currentSpace();
  const payload = {
    app: "duit",
    version: 2,
    exportedAt: new Date().toISOString(),
    space: space ? { id: space.id, name: space.name } : null,
    categories: state.categories,
    transactions: state.transactions
  };
  const slug = (space?.name || "space").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "space";
  downloadFile(`duit-${slug}-backup-${todayISO()}.json`, JSON.stringify(payload, null, 2), "application/json");
  toast("Backup downloaded.");
}

function validateBackup(parsed) {
  if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.transactions)) {
    throw new Error("This file doesn't look like a Duit backup.");
  }
  const categoryIdMap = new Map();
  const categories = parsed.categories.map((c) => {
    if (!c || typeof c.name !== "string" || !c.name.trim()) throw new Error("A category in the backup is invalid.");
    const id = uid();
    if (typeof c.id === "string" && c.id) categoryIdMap.set(c.id, id);
    return {
      id,
      name: c.name.trim().slice(0, 40),
      kind: c.kind === "income" ? "income" : "expense",
      color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : "#64748b",
      created_at: c.created_at || new Date().toISOString()
    };
  });
  const transactions = parsed.transactions.map((t) => {
    if (!t || !(Number(t.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(t.occurred_on))) {
      throw new Error("A transaction in the backup is invalid.");
    }
    return {
      id: uid(),
      amount: Math.round(Number(t.amount) * 100) / 100,
      kind: t.kind === "income" ? "income" : "expense",
      category_id: categoryIdMap.get(t.category_id) || null,
      note: String(t.note || "").slice(0, 140),
      occurred_on: t.occurred_on,
      created_at: t.created_at || new Date().toISOString()
    };
  });
  return { categories, transactions };
}

async function restoreBackup(file) {
  if (state.readOnly) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const { categories, transactions } = validateBackup(parsed);
    const spaceName = currentSpace()?.name || "this space";
    askConfirm({
      title: "Restore this backup?",
      text: `This replaces the data in “${spaceName}” with ${categories.length} categories and ${transactions.length} transactions. Your other spaces won’t be affected. This cannot be undone.`,
      okText: "Restore",
      onOk: async () => {
        await state.store.replaceAll(state.spaceId, { categories, transactions });
        await refreshFromServer(state.spaceId);
        renderEverything();
        toast("Backup restored.");
      }
    });
  } catch (err) {
    toast("Could not restore: " + err.message, "error");
  }
}

/* ---------------- toast ---------------- */

function toast(message, type = "success") {
  const host = $("#toastHost");
  if (!host) return;
  const el = document.createElement("div");
  el.className = `toast is-${type}`;
  el.innerHTML = `<svg class="icon"><use href="#i-${type === "error" ? "alert" : "check"}"/></svg><span></span>`;
  el.querySelector("span").textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

/* ---------------- spaces & team ---------------- */

function openInviteDialog() {
  const space = currentSpace();
  if (!space) return;
  $("#inviteSpaceName").textContent = space.name;
  $("#inviteDialogCode").textContent = space.invite_code || "—";
  const linkEl = $("#inviteDialogLink");
  if (linkEl) linkEl.textContent = shareLinkForCurrentSpace();
  const rotateBtn = $("#rotateViewLinkBtn");
  if (rotateBtn) rotateBtn.hidden = !isSpaceOwner();
  const dialog = $("#inviteDialog");
  if (!dialog.open) dialog.showModal();
}

async function copyInviteCode() {
  if (state.readOnly) return;
  const code = currentSpace()?.invite_code;
  if (!code) {
    toast("This space has no invite code yet.", "error");
    return;
  }
  try {
    await navigator.clipboard.writeText(code);
    toast("Invite code copied.");
  } catch (err) {
    const area = document.createElement("textarea");
    area.value = code;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      toast("Invite code copied.");
    } catch (fallbackErr) {
      toast("Could not copy automatically. The code is " + code, "error");
    }
    area.remove();
  }
}

async function createTeam() {
  if (state.readOnly) return;
  const input = $("#newTeamName");
  const name = input.value.trim();
  if (!name) {
    toast("Give your new team a name.", "error");
    input.focus();
    return;
  }
  const btn = $("#createTeamBtn");
  btn.disabled = true;
  try {
    const space = await state.store.createSpace(name);
    await refreshSpaces(space?.id || null);
    input.value = "";
    toast(`“${name}” is ready. Share its invite code to add people.`);
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function joinTeam() {
  if (state.readOnly) return;
  const input = $("#joinCodeInput");
  const code = input.value.trim();
  if (!code) {
    toast("Enter the invite code you were given.", "error");
    input.focus();
    return;
  }
  const btn = $("#joinTeamBtn");
  btn.disabled = true;
  try {
    const space = await state.store.joinSpace(code);
    await refreshSpaces(space?.id || null);
    input.value = "";
    toast(`You joined ${space?.name || "the team"}.`);
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

async function renameCurrentSpace() {
  if (state.readOnly) return;
  const space = currentSpace();
  const name = $("#teamNameInput").value.trim();
  if (!space) return;
  if (!name) {
    toast("Give the space a name.", "error");
    return;
  }
  if (!isSpaceOwner()) {
    toast("Only the owner can rename this team.", "error");
    return;
  }
  try {
    await state.store.renameSpace(space.id, name);
    await refreshSpaces(space.id);
    toast("Space renamed.");
  } catch (err) {
    toast(err.message, "error");
  }
}

function leaveCurrentSpace() {
  if (state.readOnly) return;
  const space = currentSpace();
  if (!space || isSpaceOwner()) return;
  askConfirm({
    title: `Leave “${space.name}”?`,
    text: "You will stop seeing this team's records. Entries you added stay with the team.",
    okText: "Leave",
    okClass: "btn-danger",
    onOk: async () => {
      await state.store.leaveSpace(space.id);
      await refreshSpaces(null);
      toast("You left the team.");
    }
  });
}

function deleteCurrentSpace() {
  if (state.readOnly) return;
  const space = currentSpace();
  if (!space || !isSpaceOwner()) return;
  askConfirm({
    title: `Delete “${space.name}”?`,
    text: isSharedSpace()
      ? `This permanently deletes the space and every record inside it for all ${state.members.length} members. This cannot be undone.`
      : "This permanently deletes the space and every record inside it. This cannot be undone.",
    okText: "Delete space",
    okClass: "btn-danger",
    onOk: async () => {
      await state.store.deleteSpace(space.id);
      if (state.spaceId === space.id) state.spaceId = null;
      await refreshSpaces(null);
      toast("Space deleted.");
    }
  });
}

function askRemoveMember(userId) {
  if (state.readOnly) return;
  const space = currentSpace();
  if (!space || !isSpaceOwner()) return;
  const name = memberName(userId);
  askConfirm({
    title: `Remove ${name}?`,
    text: "They will lose access to this space. Their past entries stay in the records.",
    okText: "Remove",
    okClass: "btn-danger",
    onOk: async () => {
      await state.store.removeMember(space.id, userId);
      await refreshSpaces(space.id);
      toast(`${name} was removed.`);
    }
  });
}

async function saveDisplayName() {
  if (state.readOnly) return;
  const input = $("#displayNameInput");
  const name = input.value.trim();
  if (!name) {
    toast("Enter your display name.", "error");
    input.focus();
    return;
  }
  const btn = $("#saveNameBtn");
  btn.disabled = true;
  try {
    await state.store.updateProfile(name);
    const me = currentMember();
    if (me) me.display_name = name;
    renderEverything();
    toast("Display name saved.");
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

/* ---------------- sign out ---------------- */

async function signOut() {
  if (state.readOnly) return;
  try {
    if (state.store) await state.store.signOut();
  } catch (err) {
    console.warn(err);
  }
  setDemoMode(false);
  if (state.unsubscribe) {
    try { state.unsubscribe(); } catch (err) { /* already closed */ }
    state.unsubscribe = null;
  }
  if (state.charts.donut) { state.charts.donut.destroy(); state.charts.donut = null; }
  if (state.charts.bar) { state.charts.bar.destroy(); state.charts.bar = null; }
  clearTimeout(refreshTimer);
  state.store = null;
  state.user = null;
  state.spaces = [];
  state.spaceId = null;
  state.members = [];
  state.categories = [];
  state.transactions = [];
  state.page = "overview";
  state.editingTxId = null;
  state.editingCategoryId = null;
  state.filters = { type: "all", category: "all", search: "" };
  $("#filterSearch").value = "";
  $("#displayNameInput").value = "";
  $("#authPassword").value = "";
  $$("dialog[open]").forEach((d) => d.close());
  showAuth();
  switchAuthMode("signin");
}

/* ---------------- events ---------------- */

function wireStaticEvents() {
  // auth
  $$(".auth-tab").forEach((tab) => {
    tab.addEventListener("click", () => switchAuthMode(tab.dataset.authTab));
  });

  $("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = $("#authEmail").value.trim();
    const password = $("#authPassword").value;
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      authError("Enter a valid email address.");
      return;
    }
    if (password.length < 6) {
      authError("Password must be at least 6 characters.");
      return;
    }

    authError("");
    hideAuthInfo();
    setAuthBusy(true);
    try {
      const store = await ensureCloudStore();
      if (state.authMode === "signup") {
        const result = await store.signUp(email, password);
        if (result.needsConfirm) {
          switchAuthMode("signin");
          showAuthInfo("Account created. Open the confirmation link in your email, then sign in here.");
        } else {
          await startWorkspace();
        }
      } else {
        await store.signIn(email, password);
        await startWorkspace();
      }
    } catch (err) {
      authError(friendlyAuthError(err.message));
    } finally {
      setAuthBusy(false);
    }
  });

  $("#togglePassword").addEventListener("click", () => {
    const input = $("#authPassword");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    const use = $("#togglePassword use");
    use.setAttribute("href", show ? "#i-eye-off" : "#i-eye");
    $("#togglePassword").setAttribute("aria-label", show ? "Hide password" : "Show password");
  });

  $("#demoBtn").addEventListener("click", async () => {
    setDemoMode(true);
    state.store = createDemoStore();
    await startWorkspace();
    toast("This is a demo. Add transactions and explore freely.");
  });

  $("#signOutBtn").addEventListener("click", signOut);
  $("#signOutSettings").addEventListener("click", signOut);

  // spaces & team
  $$("#spaceSelect, #spaceSelectMobile").forEach((sel) => {
    sel.addEventListener("change", () => switchSpace(sel.value));
  });
  $("#inviteBtn").addEventListener("click", openInviteDialog);
  $("#inviteBtnMobile").addEventListener("click", openInviteDialog);
  $("#manageSpaceBtn").addEventListener("click", () => {
    goToPage("settings");
    requestAnimationFrame(() => $("#teamCard").scrollIntoView({ behavior: "smooth", block: "start" }));
  });
  $("#copyInviteBtn").addEventListener("click", copyInviteCode);
  $("#copyInviteCodeBtn").addEventListener("click", copyInviteCode);
  const copyShareDlg = $("#copyShareLinkBtnDialog");
  if (copyShareDlg) copyShareDlg.addEventListener("click", copyShareLink);
  const rotateLinkBtn = $("#rotateViewLinkBtn");
  if (rotateLinkBtn) rotateLinkBtn.addEventListener("click", rotateCurrentViewLink);
  $("#createTeamBtn").addEventListener("click", createTeam);
  $("#joinTeamBtn").addEventListener("click", joinTeam);
  $("#teamRenameBtn").addEventListener("click", renameCurrentSpace);
  $("#leaveSpaceBtn").addEventListener("click", leaveCurrentSpace);
  $("#deleteSpaceBtn").addEventListener("click", deleteCurrentSpace);
  $("#saveNameBtn").addEventListener("click", saveDisplayName);
  $("#teamNameInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); renameCurrentSpace(); }
  });
  $("#newTeamName").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); createTeam(); }
  });
  $("#joinCodeInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); joinTeam(); }
  });
  $("#displayNameInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); saveDisplayName(); }
  });

  // theme
  $("#themeToggle").addEventListener("click", toggleTheme);
  $("#themeToggleMobile").addEventListener("click", toggleTheme);
  $$(".theme-seg button").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.themeSet));
  });

  // month switchers
  $("#monthPrev").addEventListener("click", () => {
    state.month = shiftMonth(state.month, -1);
    renderHeader();
    renderOverview();
  });
  $("#monthNext").addEventListener("click", () => {
    state.month = shiftMonth(state.month, 1);
    renderHeader();
    renderOverview();
  });
  $("#monthThis").addEventListener("click", () => {
    state.month = currentMonthKey();
    renderHeader();
    renderOverview();
  });

  $("#txMonthPrev").addEventListener("click", () => {
    state.txAllTime = false;
    state.txMonth = shiftMonth(state.txMonth, -1);
    renderTransactions();
    renderHeader();
  });
  $("#txMonthNext").addEventListener("click", () => {
    state.txAllTime = false;
    state.txMonth = shiftMonth(state.txMonth, 1);
    renderTransactions();
    renderHeader();
  });
  $("#txAllTime").addEventListener("click", () => {
    state.txAllTime = !state.txAllTime;
    renderTransactions();
    renderHeader();
  });

  // add buttons
  $("#addTxBtn").addEventListener("click", () => openTxDialog());
  $("#addTxBtnMobile").addEventListener("click", () => openTxDialog());
  $("#addCategoryBtn").addEventListener("click", () => openCategoryDialog());
  $("#txAddCategoryLink").addEventListener("click", () => openCategoryDialog(null, currentTxKind()));
  $("#viewAllBtn").addEventListener("click", () => {
    state.txAllTime = false;
    state.txMonth = state.month;
    renderTransactions();
    renderHeader();
    goToPage("transactions");
  });

  // filters
  $("#filterType").addEventListener("change", (e) => {
    state.filters.type = e.target.value;
    renderTransactions();
  });
  $("#filterCategory").addEventListener("change", (e) => {
    state.filters.category = e.target.value;
    renderTransactions();
  });
  $("#filterSearch").addEventListener("input", (e) => {
    state.filters.search = e.target.value.trim();
    renderTransactions();
  });

  // dialogs
  $("#txForm").addEventListener("submit", saveTransaction);
  $("#catForm").addEventListener("submit", saveCategory);
  $$('input[name="txType"]').forEach((radio) => {
    radio.addEventListener("change", () => populateTxCategories(currentTxKind()));
  });

  $("#colorSwatches").addEventListener("click", (e) => {
    const swatch = e.target.closest(".swatch");
    if (swatch) setSelectedColor(swatch.dataset.color);
  });
  $("#catColor").addEventListener("input", (e) => setSelectedColor(e.target.value));

  $("#confirmOk").addEventListener("click", async () => {
    const action = state.confirmAction;
    if (!action) return;
    const btn = $("#confirmOk");
    btn.disabled = true;
    try {
      await action();
      $("#confirmDialog").close();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      state.confirmAction = null;
    }
  });

  $$("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) dialog.close();
    });
    dialog.addEventListener("close", () => {
      if (dialog.id === "confirmDialog") state.confirmAction = null;
    });
  });

  // data
  $("#exportCsvBtn").addEventListener("click", exportCsv);
  $("#backupBtn").addEventListener("click", backupJson);
  $("#restoreBtn").addEventListener("click", () => $("#restoreInput").click());
  $("#restoreInput").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) restoreBackup(file);
  });

  // delegated clicks (lists + nav + empty states)
  document.addEventListener("click", (e) => {
    if (state.readOnly && e.target.closest("[data-open-add], [data-open-category], [data-edit-tx], [data-delete-tx], [data-edit-cat], [data-delete-cat], [data-remove-member]")) {
      return;
    }
    const nav = e.target.closest(".nav-item[data-page]");
    if (nav) {
      goToPage(nav.dataset.page);
      return;
    }
    const openAdd = e.target.closest("[data-open-add]");
    if (openAdd) { openTxDialog(); return; }
    const openCat = e.target.closest("[data-open-category]");
    if (openCat) { openCategoryDialog(); return; }

    const editTx = e.target.closest("[data-edit-tx]");
    if (editTx) {
      const tx = state.transactions.find((t) => t.id === editTx.dataset.editTx);
      if (tx) openTxDialog(tx);
      return;
    }
    const delTx = e.target.closest("[data-delete-tx]");
    if (delTx) { askDeleteTransaction(delTx.dataset.deleteTx); return; }

    const editCat = e.target.closest("[data-edit-cat]");
    if (editCat) {
      const cat = categoryById(editCat.dataset.editCat);
      if (cat) openCategoryDialog(cat);
      return;
    }
    const delCat = e.target.closest("[data-delete-cat]");
    if (delCat) { askDeleteCategory(delCat.dataset.deleteCat); return; }

    const removeMember = e.target.closest("[data-remove-member]");
    if (removeMember) { askRemoveMember(removeMember.dataset.removeMember); return; }

    const closeBtn = e.target.closest("[data-close-dialog]");
    if (closeBtn) {
      closeBtn.closest("dialog")?.close();
    }
  });

  // chart loading fallback
  window.addEventListener("load", () => {
    if (state.store) renderCharts();
  });

  // catch up when the tab comes back
  window.addEventListener("focus", refreshCurrentView);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshCurrentView();
  });
}
