/* =========================================================
   Duit data layer
   - Cloud mode: Supabase (auth + Postgres, row-level security)
   - Demo mode: browser localStorage seeded with sample data
   A "space" is a set of money records. A personal space belongs
   to one account; a shared space is visible to every member.
   ========================================================= */

export const DEFAULT_CATEGORIES = [
  { name: "Food & drinks", kind: "expense", color: "#f97316" },
  { name: "Groceries", kind: "expense", color: "#22c55e" },
  { name: "Transport", kind: "expense", color: "#3b82f6" },
  { name: "Bills & utilities", kind: "expense", color: "#8b5cf6" },
  { name: "Rent & housing", kind: "expense", color: "#ef4444" },
  { name: "Shopping", kind: "expense", color: "#ec4899" },
  { name: "Health", kind: "expense", color: "#14b8a6" },
  { name: "Entertainment", kind: "expense", color: "#f59e0b" },
  { name: "Other", kind: "expense", color: "#64748b" },
  { name: "Salary", kind: "income", color: "#059669" },
  { name: "Freelance", kind: "income", color: "#0ea5e9" },
  { name: "Gifts", kind: "income", color: "#a855f7" },
  { name: "Other income", kind: "income", color: "#94a3b8" }
];

const DEMO_KEY = "duit.demo.data.v2";
const DEMO_MODE_KEY = "duit.mode";
export const DEMO_EMAIL = "demo@duit.app";

/* ---------------- helpers ---------------- */

export function uid() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

function pad(n) { return String(n).padStart(2, "0"); }

export function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function sortTransactions(list) {
  return [...list].sort((a, b) => {
    if (a.occurred_on !== b.occurred_on) return a.occurred_on < b.occurred_on ? 1 : -1;
    return String(b.created_at).localeCompare(String(a.created_at));
  });
}

function normalizeTransaction(t) {
  return { ...t, amount: Number(t.amount) };
}

function normalizeSpace(row) {
  const space = Array.isArray(row.spaces) ? row.spaces[0] : row.spaces;
  return {
    ...(space || {}),
    role: row.role,
    joined_at: row.joined_at
  };
}

function sortSpaces(list) {
  return [...list].sort((a, b) => {
    const ownerDiff = (a.role === "owner" ? 0 : 1) - (b.role === "owner" ? 0 : 1);
    if (ownerDiff) return ownerDiff;
    return String(a.joined_at || "").localeCompare(String(b.joined_at || ""));
  });
}

function randomCode() {
  return Array.from({ length: 8 }, () =>
    "abcdef0123456789".charAt(Math.floor(Math.random() * 16))
  ).join("");
}

/* ---------------- demo data ---------------- */

function buildDemoSeed() {
  const now = new Date().toISOString();

  const profiles = {
    demo: { id: "demo", email: DEMO_EMAIL, display_name: "You" },
    "demo-ali": { id: "demo-ali", email: "ali@duit.app", display_name: "Ali" },
    "demo-maya": { id: "demo-maya", email: "maya@duit.app", display_name: "Maya" }
  };

  const spaces = [
    { id: "demo-personal", name: "My money", owner_id: "demo", invite_code: "DEMO1234", view_code: "viewdemo01", created_at: now },
    { id: "demo-family", name: "Family budget", owner_id: "demo-ali", invite_code: "FAMILY88", view_code: "viewdemo88", created_at: now }
  ];

  const members = {
    "demo-personal": [{ user_id: "demo", role: "owner", joined_at: now }],
    "demo-family": [
      { user_id: "demo-ali", role: "owner", joined_at: now },
      { user_id: "demo-maya", role: "member", joined_at: now },
      { user_id: "demo", role: "member", joined_at: now }
    ]
  };

  const categories = [];

  function makeCats(spaceId, userId) {
    return DEFAULT_CATEGORIES.map((c) => ({
      id: uid(),
      user_id: userId,
      created_by: userId,
      space_id: spaceId,
      name: c.name,
      kind: c.kind,
      color: c.color,
      created_at: now
    }));
  }

  const personalCats = makeCats("demo-personal", "demo");
  const familyCats = makeCats("demo-family", "demo-ali");
  categories.push(...personalCats, ...familyCats);

  const personalByName = Object.fromEntries(personalCats.map((c) => [c.name, c]));
  const familyByName = Object.fromEntries(familyCats.map((c) => [c.name, c]));

  const transactions = [];
  const today = new Date();
  const todayIso = isoDate(today);
  const rnd = (min, max) => Math.round((min + Math.random() * (max - min)) * 100) / 100;

  function add(spaceId, by, byNameMap, monthsAgo, day, categoryName, amount, note) {
    const base = new Date(today.getFullYear(), today.getMonth() - monthsAgo, 1);
    const date = isoDate(new Date(base.getFullYear(), base.getMonth(), Math.min(day, daysInMonth(base.getFullYear(), base.getMonth()))));
    if (date > todayIso) return;
    const cat = byNameMap[categoryName];
    transactions.push({
      id: uid(),
      user_id: by,
      created_by: by,
      space_id: spaceId,
      category_id: cat ? cat.id : null,
      kind: cat ? cat.kind : "expense",
      amount: Math.round(amount * 100) / 100,
      note,
      occurred_on: date,
      created_at: new Date(date + "T09:00:00").toISOString()
    });
  }

  // personal records
  for (let m = 5; m >= 0; m--) {
    add("demo-personal", "demo", personalByName, m, 1, "Salary", 5200, "Monthly salary");
    add("demo-personal", "demo", personalByName, m, 3, "Rent & housing", 1500, "Room rental");
    add("demo-personal", "demo", personalByName, m, 5, "Groceries", rnd(180, 260), "Weekly groceries");
    add("demo-personal", "demo", personalByName, m, 8, "Bills & utilities", rnd(155, 240), "Electricity & water");
    add("demo-personal", "demo", personalByName, m, 19, "Groceries", rnd(120, 210), "Groceries & household");
    add("demo-personal", "demo", personalByName, m, 4, "Food & drinks", rnd(16, 38), "Lunch");
    add("demo-personal", "demo", personalByName, m, 12, "Food & drinks", rnd(22, 55), "Dinner out");
    add("demo-personal", "demo", personalByName, m, 22, "Food & drinks", rnd(12, 30), "Coffee & snacks");
    add("demo-personal", "demo", personalByName, m, 7, "Transport", rnd(55, 105), "Petrol");
    add("demo-personal", "demo", personalByName, m, 21, "Transport", rnd(35, 85), "Grab rides");
    add("demo-personal", "demo", personalByName, m, 15, "Shopping", rnd(75, 320), "Online shopping");
    add("demo-personal", "demo", personalByName, m, 17, "Entertainment", rnd(38, 92), "Streaming & cinema");
    if (m % 2 === 1) add("demo-personal", "demo", personalByName, m, 24, "Health", rnd(35, 120), "Pharmacy");
    if (m % 2 === 1) add("demo-personal", "demo", personalByName, m, 12, "Freelance", rnd(380, 900), "Side project");
  }

  // shared family records, entered by different people
  for (let m = 2; m >= 0; m--) {
    add("demo-family", "demo-ali", familyByName, m, 1, "Salary", 4800, "Ali's salary");
    add("demo-family", "demo-ali", familyByName, m, 3, "Rent & housing", 1200, "House rent");
    add("demo-family", "demo-maya", familyByName, m, 5, "Groceries", rnd(150, 240), "Weekly groceries");
    add("demo-family", "demo-maya", familyByName, m, 14, "Bills & utilities", rnd(120, 200), "Utilities");
    add("demo-family", "demo", familyByName, m, 12, "Food & drinks", rnd(30, 80), "Family dinner");
    add("demo-family", "demo-maya", familyByName, m, 20, "Shopping", rnd(60, 200), "Household shopping");
    if (m === 0) add("demo-family", "demo", familyByName, m, 18, "Entertainment", rnd(40, 90), "Movie night");
  }

  return { profiles, spaces, members, categories, transactions: sortTransactions(transactions) };
}

/* ---------------- demo store ---------------- */

function readDemoData() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        Array.isArray(parsed.categories) &&
        Array.isArray(parsed.transactions) &&
        Array.isArray(parsed.spaces) &&
        parsed.profiles
      ) {
        return {
          profiles: parsed.profiles,
          spaces: parsed.spaces,
          members: parsed.members || {},
          categories: parsed.categories,
          transactions: parsed.transactions.map(normalizeTransaction)
        };
      }
    }
  } catch (err) {
    console.warn("Demo data could not be read, starting fresh.", err);
  }
  const seed = buildDemoSeed();
  writeDemoData(seed);
  return seed;
}

function writeDemoData(data) {
  localStorage.setItem(DEMO_KEY, JSON.stringify({
    profiles: data.profiles,
    spaces: data.spaces,
    members: data.members,
    categories: data.categories,
    transactions: data.transactions
  }));
}

export function isDemoMode() {
  return localStorage.getItem(DEMO_MODE_KEY) === "demo";
}

export function setDemoMode(on) {
  if (on) localStorage.setItem(DEMO_MODE_KEY, "demo");
  else localStorage.removeItem(DEMO_MODE_KEY);
}

export function resetDemoData() {
  localStorage.removeItem(DEMO_KEY);
}

export function createDemoStore() {
  let data = null;
  const me = { id: "demo", email: DEMO_EMAIL };
  const ensure = () => {
    if (!data) data = readDemoData();
    return data;
  };
  const save = () => writeDemoData(data);

  function findSpace(id) {
    return ensure().spaces.find((s) => s.id === id) || null;
  }

  function membership(spaceId) {
    return (ensure().members[spaceId] || []).find((m) => m.user_id === me.id) || null;
  }

  async function loadSpaces() {
    const d = ensure();
    return sortSpaces(
      d.spaces
        .map((s) => ({ ...s, ...(membership(s.id) || {}) }))
        .filter((s) => s.role)
    );
  }

  async function createSpace(name) {
    const d = ensure();
    const space = {
      id: uid(),
      name: String(name || "").trim().slice(0, 40) || "New team",
      owner_id: me.id,
      invite_code: randomCode(),
      created_at: new Date().toISOString()
    };
    d.spaces.push(space);
    d.members[space.id] = [{ user_id: me.id, role: "owner", joined_at: space.created_at }];
    save();
    return { ...space, role: "owner" };
  }

  async function joinSpace(code) {
    const d = ensure();
    const wanted = String(code || "").trim().toLowerCase();
    if (!wanted) throw new Error("Enter the invite code you were given.");
    const space = d.spaces.find((s) => String(s.invite_code || "").toLowerCase() === wanted);
    if (!space) throw new Error("That invite code does not match any team.");
    d.members[space.id] = d.members[space.id] || [];
    if (!d.members[space.id].some((m) => m.user_id === me.id)) {
      d.members[space.id].push({ user_id: me.id, role: "member", joined_at: new Date().toISOString() });
      save();
    }
    return { ...space, role: "member" };
  }

  async function leaveSpace(id) {
    const space = findSpace(id);
    if (!space) throw new Error("Team not found.");
    if (space.owner_id === me.id) throw new Error("The team owner cannot leave. Delete the team instead.");
    data.members[id] = (data.members[id] || []).filter((m) => m.user_id !== me.id);
    save();
  }

  async function renameSpace(id, name) {
    const space = findSpace(id);
    if (!space) throw new Error("Team not found.");
    if (space.owner_id !== me.id) throw new Error("Only the team owner can rename it.");
    space.name = String(name || "").trim().slice(0, 40) || space.name;
    save();
    return space;
  }

  async function deleteSpace(id) {
    const space = findSpace(id);
    if (!space) throw new Error("Team not found.");
    if (space.owner_id !== me.id) throw new Error("Only the team owner can delete it.");
    data.spaces = data.spaces.filter((s) => s.id !== id);
    delete data.members[id];
    data.categories = data.categories.filter((c) => c.space_id !== id);
    data.transactions = data.transactions.filter((t) => t.space_id !== id);
    save();
  }

  async function removeMember(spaceId, userId) {
    const space = findSpace(spaceId);
    if (!space) throw new Error("Team not found.");
    if (space.owner_id !== me.id) throw new Error("Only the team owner can remove people.");
    data.members[spaceId] = (data.members[spaceId] || []).filter((m) => m.user_id !== userId);
    save();
  }

  async function loadMembers(spaceId) {
    const d = ensure();
    return (d.members[spaceId] || []).map((m) => {
      const profile = d.profiles[m.user_id] || {};
      return {
        ...m,
        email: profile.email || null,
        display_name: profile.display_name || null
      };
    });
  }

  async function updateProfile(name) {
    const d = ensure();
    d.profiles[me.id] = {
      ...(d.profiles[me.id] || {}),
      id: me.id,
      email: me.email,
      display_name: String(name || "").trim().slice(0, 40)
    };
    save();
    return d.profiles[me.id];
  }

  async function loadAll(spaceId) {
    const d = ensure();
    return {
      categories: d.categories.filter((c) => c.space_id === spaceId),
      transactions: sortTransactions(d.transactions.filter((t) => t.space_id === spaceId)).map(normalizeTransaction)
    };
  }

  async function ensureSeedCategories(spaceId) {
    const d = ensure();
    if (d.categories.some((c) => c.space_id === spaceId)) return false;
    const now = new Date().toISOString();
    const rows = DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      id: uid(),
      user_id: me.id,
      created_by: me.id,
      space_id: spaceId,
      created_at: now
    }));
    d.categories.push(...rows);
    save();
    return true;
  }

  async function addCategory(input) {
    const d = ensure();
    const category = {
      ...input,
      id: uid(),
      user_id: me.id,
      created_by: me.id,
      created_at: new Date().toISOString()
    };
    d.categories.push(category);
    save();
    return category;
  }

  async function updateCategory(id, patch) {
    const d = ensure();
    const category = d.categories.find((c) => c.id === id);
    if (!category) throw new Error("Category not found.");
    Object.assign(category, patch);
    save();
    return category;
  }

  async function deleteCategory(id) {
    const d = ensure();
    d.categories = d.categories.filter((c) => c.id !== id);
    d.transactions.forEach((t) => { if (t.category_id === id) t.category_id = null; });
    save();
  }

  async function addTransaction(input) {
    const d = ensure();
    const tx = {
      ...input,
      amount: Number(input.amount),
      id: uid(),
      user_id: me.id,
      created_by: me.id,
      created_at: new Date().toISOString()
    };
    d.transactions.push(tx);
    save();
    return tx;
  }

  async function updateTransaction(id, patch) {
    const d = ensure();
    const tx = d.transactions.find((t) => t.id === id);
    if (!tx) throw new Error("Transaction not found.");
    Object.assign(tx, patch, { amount: Number(patch.amount ?? tx.amount) });
    save();
    return tx;
  }

  async function deleteTransaction(id) {
    const d = ensure();
    d.transactions = d.transactions.filter((t) => t.id !== id);
    save();
  }

  async function replaceAll(spaceId, { categories, transactions }) {
    const d = ensure();
    d.categories = d.categories.filter((c) => c.space_id !== spaceId);
    d.transactions = d.transactions.filter((t) => t.space_id !== spaceId);
    d.categories.push(...categories.map((c) => ({
      ...c,
      user_id: me.id,
      created_by: me.id,
      space_id: spaceId
    })));
    d.transactions.push(...transactions.map((t) => ({
      ...t,
      user_id: me.id,
      created_by: me.id,
      space_id: spaceId
    })));
    save();
  }

  async function getSharedSpace(code) {
    const d = ensure();
    const clean = String(code || "").trim().toLowerCase();
    const space = d.spaces.find((s) => String(s.view_code || "").toLowerCase() === clean);
    if (!space) throw new Error("That view code does not match any team.");
    return {
      space: { id: space.id, name: space.name },
      members: (d.members[space.id] || []).map((m) => ({
        user_id: m.user_id,
        display_name: d.profiles[m.user_id]?.display_name || "Member",
        role: m.role
      })),
      categories: d.categories.filter((c) => c.space_id === space.id),
      transactions: d.transactions.filter((t) => t.space_id === space.id).map(normalizeTransaction)
    };
  }

  async function rotateViewCode(spaceId) {
    const d = ensure();
    const space = d.spaces.find((s) => s.id === spaceId && s.owner_id === me.id);
    if (!space) throw new Error("Only the team owner can change the view link.");
    space.view_code = randomCode();
    save();
    return space.view_code;
  }

  return {
    mode: "demo",
    demo: true,
    user: me,

    async init() {
      data = readDemoData();
      return me;
    },
    getUser() { return me; },

    async signIn() { return me; },
    async signUp() { return { user: me, needsConfirm: false }; },
    async signOut() { setDemoMode(false); },

    loadSpaces,
    createSpace,
    joinSpace,
    leaveSpace,
    renameSpace,
    deleteSpace,
    removeMember,
    loadMembers,
    updateProfile,
    loadAll,
    ensureSeedCategories,

    addCategory,
    updateCategory,
    deleteCategory,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    replaceAll,
    getSharedSpace,
    rotateViewCode,

    subscribe() { return () => {}; }
  };
}

/* ---------------- cloud store ---------------- */

export function isCloudConfigured(config = window.APP_CONFIG || {}) {
  const url = (config.SUPABASE_URL || "").trim();
  const key = (config.SUPABASE_ANON_KEY || "").trim();
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(url) && key.length > 20;
}

export async function createCloudStore(config) {
  const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
  const client = createClient(config.SUPABASE_URL.trim(), config.SUPABASE_ANON_KEY.trim(), {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  let user = null;
  const requireUser = () => {
    if (!user) throw new Error("You need to sign in first.");
    return user;
  };

  async function loadSpaces() {
    const current = requireUser();
    const { data, error } = await client
      .from("space_members")
      .select("role, joined_at, spaces!inner(id, name, owner_id, invite_code, view_code, created_at)")
      .eq("user_id", current.id)
      .order("joined_at", { ascending: true });
    if (error) throw new Error(error.message);
    return sortSpaces((data || []).map(normalizeSpace).filter((s) => s.id));
  }

  async function createSpace(name) {
    requireUser();
    const clean = String(name || "").trim().slice(0, 40) || "New team";
    const { data, error } = await client.rpc("create_space", { p_name: clean });
    if (error) throw new Error(error.message);
    return data;
  }

  async function joinSpace(code) {
    requireUser();
    const clean = String(code || "").trim();
    if (!clean) throw new Error("Enter the invite code you were given.");
    const { data, error } = await client.rpc("join_space", { p_code: clean });
    if (error) throw new Error(error.message);
    return data;
  }

  async function leaveSpace(spaceId) {
    requireUser();
    const { error } = await client.rpc("leave_space", { p_space: spaceId });
    if (error) throw new Error(error.message);
  }

  async function renameSpace(spaceId, name) {
    requireUser();
    const clean = String(name || "").trim().slice(0, 40);
    if (!clean) throw new Error("Give the space a name.");
    const { data, error } = await client
      .from("spaces")
      .update({ name: clean })
      .eq("id", spaceId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async function deleteSpace(spaceId) {
    requireUser();
    const { error } = await client.from("spaces").delete().eq("id", spaceId);
    if (error) throw new Error(error.message);
  }

  async function removeMember(spaceId, userId) {
    requireUser();
    const { error } = await client
      .from("space_members")
      .delete()
      .eq("space_id", spaceId)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
  }

  async function loadMembers(spaceId) {
    const { data: rows, error } = await client
      .from("space_members")
      .select("user_id, role, joined_at")
      .eq("space_id", spaceId)
      .order("joined_at", { ascending: true });
    if (error) throw new Error(error.message);

    const ids = (rows || []).map((r) => r.user_id);
    let profiles = [];
    if (ids.length) {
      const { data, error: profileError } = await client
        .from("profiles")
        .select("id, email, display_name")
        .in("id", ids);
      if (profileError) throw new Error(profileError.message);
      profiles = data || [];
    }
    const byId = Object.fromEntries(profiles.map((p) => [p.id, p]));
    return (rows || []).map((r) => ({
      ...r,
      email: byId[r.user_id]?.email || null,
      display_name: byId[r.user_id]?.display_name || null
    }));
  }

  async function updateProfile(name) {
    const current = requireUser();
    const clean = String(name || "").trim().slice(0, 40);
    if (!clean) throw new Error("Enter a display name.");
    const { data, error } = await client
      .from("profiles")
      .upsert({ id: current.id, email: current.email, display_name: clean }, { onConflict: "id" })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async function ensurePersonalSpace() {
    const spaces = await loadSpaces();
    if (!spaces.length) await createSpace("My money");
    return spaces;
  }

  async function loadAll(spaceId) {
    requireUser();
    const [categoriesRes, transactionsRes] = await Promise.all([
      client.from("categories").select("*").eq("space_id", spaceId).order("created_at", { ascending: true }),
      client.from("transactions").select("*").eq("space_id", spaceId).order("occurred_on", { ascending: false }).order("created_at", { ascending: false })
    ]);
    if (categoriesRes.error) throw new Error(categoriesRes.error.message);
    if (transactionsRes.error) throw new Error(transactionsRes.error.message);
    return {
      categories: categoriesRes.data || [],
      transactions: (transactionsRes.data || []).map(normalizeTransaction)
    };
  }

  async function ensureSeedCategories(spaceId) {
    const current = requireUser();
    const { count, error } = await client
      .from("categories")
      .select("id", { count: "exact", head: true })
      .eq("space_id", spaceId);
    if (error) throw new Error(error.message);
    if ((count || 0) > 0) return false;
    const rows = DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      user_id: current.id,
      created_by: current.id,
      space_id: spaceId
    }));
    const { error: insertError } = await client.from("categories").insert(rows);
    if (insertError) throw new Error(insertError.message);
    return true;
  }

  async function addCategory(input) {
    const current = requireUser();
    const { space_id, ...rest } = input;
    if (!space_id) throw new Error("Choose a space first.");
    const { data, error } = await client
      .from("categories")
      .insert({ ...rest, space_id, user_id: current.id, created_by: current.id })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async function updateCategory(id, patch) {
    requireUser();
    const { data, error } = await client
      .from("categories")
      .update(patch)
      .eq("id", id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return data;
  }

  async function deleteCategory(id) {
    requireUser();
    const { error } = await client.from("categories").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async function addTransaction(input) {
    const current = requireUser();
    const { space_id, ...rest } = input;
    if (!space_id) throw new Error("Choose a space first.");
    const { data, error } = await client
      .from("transactions")
      .insert({ ...rest, amount: Number(rest.amount), space_id, user_id: current.id, created_by: current.id })
      .select()
      .single();
    if (error) throw new Error(error.message);
    return normalizeTransaction(data);
  }

  async function updateTransaction(id, patch) {
    requireUser();
    const { data, error } = await client
      .from("transactions")
      .update({ ...patch, amount: Number(patch.amount) })
      .eq("id", id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return normalizeTransaction(data);
  }

  async function deleteTransaction(id) {
    requireUser();
    const { error } = await client.from("transactions").delete().eq("id", id);
    if (error) throw new Error(error.message);
  }

  async function replaceAll(spaceId, { categories, transactions }) {
    const current = requireUser();
    const delTx = await client.from("transactions").delete().eq("space_id", spaceId);
    if (delTx.error) throw new Error(delTx.error.message);
    const delCats = await client.from("categories").delete().eq("space_id", spaceId);
    if (delCats.error) throw new Error(delCats.error.message);
    if (categories.length) {
      const { error } = await client.from("categories").insert(
        categories.map((c) => ({ ...c, space_id: spaceId, user_id: current.id, created_by: current.id }))
      );
      if (error) throw new Error(error.message);
    }
    if (transactions.length) {
      const { error } = await client.from("transactions").insert(
        transactions.map((t) => ({ ...t, space_id: spaceId, user_id: current.id, created_by: current.id }))
      );
      if (error) throw new Error(error.message);
    }
  }

  function subscribe(spaceId, onChange) {
    try {
      const channel = client
        .channel(`space-${spaceId}-${Math.random().toString(36).slice(2, 8)}`)
        .on("postgres_changes", {
          event: "*", schema: "public", table: "transactions",
          filter: `space_id=eq.${spaceId}`
        }, onChange)
        .on("postgres_changes", {
          event: "*", schema: "public", table: "categories",
          filter: `space_id=eq.${spaceId}`
        }, onChange)
        .subscribe();
      return () => {
        try { client.removeChannel(channel); } catch (err) { /* already gone */ }
      };
    } catch (err) {
      console.warn("Live updates unavailable:", err);
      return () => {};
    }
  }

  async function getSharedSpace(code) {
    const clean = String(code || "").trim();
    if (!clean) throw new Error("Enter the view code.");
    const { data, error } = await client.rpc("get_shared_space", { p_code: clean });
    if (error) throw new Error(error.message);
    if (!data || !data.space) throw new Error("That view code does not match any team.");
    return {
      space: data.space,
      members: data.members || [],
      categories: data.categories || [],
      transactions: (data.transactions || []).map(normalizeTransaction)
    };
  }

  async function rotateViewCode(spaceId) {
    requireUser();
    const { data, error } = await client.rpc("rotate_view_code", { p_space: spaceId });
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Could not create a new view link.");
    return String(data);
  }

  return {
    mode: "cloud",
    demo: false,
    get user() { return user; },

    async init() {
      const { data } = await client.auth.getSession();
      user = data.session?.user ?? null;
      return user;
    },
    getUser() { return user; },

    async signIn(email, password) {
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      user = data.user;
      return user;
    },

    async signUp(email, password) {
      const { data, error } = await client.auth.signUp({ email, password });
      if (error) throw new Error(error.message);
      user = data.user;
      return { user: data.user, needsConfirm: !data.session };
    },

    async signOut() {
      await client.auth.signOut();
      user = null;
    },

    loadSpaces,
    createSpace,
    joinSpace,
    leaveSpace,
    renameSpace,
    deleteSpace,
    removeMember,
    loadMembers,
    updateProfile,
    ensurePersonalSpace,
    loadAll,
    ensureSeedCategories,

    addCategory,
    updateCategory,
    deleteCategory,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    replaceAll,
    subscribe,
    getSharedSpace,
    rotateViewCode
  };
}
