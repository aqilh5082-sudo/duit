/* =========================================================
   Duit data layer
   - Cloud mode: Supabase (auth + Postgres, row-level security)
   - Demo mode: browser localStorage seeded with sample data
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

const DEMO_KEY = "duit.demo.data.v1";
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

/* ---------------- demo data ---------------- */

function buildDemoSeed() {
  const categories = DEFAULT_CATEGORIES.map((c) => ({
    id: uid(),
    user_id: "demo",
    name: c.name,
    kind: c.kind,
    color: c.color,
    created_at: new Date().toISOString()
  }));

  const byName = Object.fromEntries(categories.map((c) => [c.name, c]));
  const transactions = [];
  const today = new Date();
  const todayIso = isoDate(today);

  const rnd = (min, max) => Math.round((min + Math.random() * (max - min)) * 100) / 100;

  function add(monthsAgo, day, categoryName, amount, note) {
    const base = new Date(today.getFullYear(), today.getMonth() - monthsAgo, 1);
    const date = isoDate(new Date(base.getFullYear(), base.getMonth(), Math.min(day, daysInMonth(base.getFullYear(), base.getMonth()))));
    if (date > todayIso) return;
    const cat = byName[categoryName];
    transactions.push({
      id: uid(),
      user_id: "demo",
      category_id: cat ? cat.id : null,
      kind: cat ? cat.kind : "expense",
      amount: Math.round(amount * 100) / 100,
      note,
      occurred_on: date,
      created_at: new Date(date + "T09:00:00").toISOString()
    });
  }

  for (let m = 5; m >= 0; m--) {
    add(m, 1, "Salary", 5200, "Monthly salary");
    add(m, 3, "Rent & housing", 1500, "Room rental");
    add(m, 5, "Groceries", rnd(180, 260), "Weekly groceries");
    add(m, 8, "Bills & utilities", rnd(155, 240), "Electricity & water");
    add(m, 19, "Groceries", rnd(120, 210), "Groceries & household");
    add(m, 4, "Food & drinks", rnd(16, 38), "Lunch");
    add(m, 12, "Food & drinks", rnd(22, 55), "Dinner out");
    add(m, 22, "Food & drinks", rnd(12, 30), "Coffee & snacks");
    add(m, 7, "Transport", rnd(55, 105), "Petrol");
    add(m, 21, "Transport", rnd(35, 85), "Grab rides");
    add(m, 15, "Shopping", rnd(75, 320), "Online shopping");
    add(m, 17, "Entertainment", rnd(38, 92), "Streaming & cinema");
    if (m % 2 === 1) add(m, 24, "Health", rnd(35, 120), "Pharmacy");
    if (m % 2 === 1) add(m, 12, "Freelance", rnd(380, 900), "Side project");
  }

  return { categories, transactions: sortTransactions(transactions) };
}

/* ---------------- demo store ---------------- */

function readDemoData() {
  try {
    const raw = localStorage.getItem(DEMO_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.categories) && Array.isArray(parsed.transactions)) {
        return {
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

  return {
    mode: "demo",
    demo: true,
    user: { id: "demo", email: DEMO_EMAIL },

    async init() {
      data = readDemoData();
      return this.user;
    },
    getUser() { return this.user; },

    async signIn() { return this.user; },
    async signUp() { return { user: this.user, needsConfirm: false }; },
    async signOut() { setDemoMode(false); },

    async loadAll() {
      if (!data) data = readDemoData();
      return {
        categories: [...data.categories],
        transactions: sortTransactions(data.transactions).map(normalizeTransaction)
      };
    },

    async addCategory(input) {
      const category = { ...input, id: uid(), user_id: "demo", created_at: new Date().toISOString() };
      data.categories.push(category);
      writeDemoData(data);
      return category;
    },

    async updateCategory(id, patch) {
      const category = data.categories.find((c) => c.id === id);
      if (!category) throw new Error("Category not found.");
      Object.assign(category, patch);
      writeDemoData(data);
      return category;
    },

    async deleteCategory(id) {
      data.categories = data.categories.filter((c) => c.id !== id);
      data.transactions.forEach((t) => { if (t.category_id === id) t.category_id = null; });
      writeDemoData(data);
    },

    async addTransaction(input) {
      const tx = {
        ...input,
        amount: Number(input.amount),
        id: uid(),
        user_id: "demo",
        created_at: new Date().toISOString()
      };
      data.transactions.push(tx);
      writeDemoData(data);
      return tx;
    },

    async updateTransaction(id, patch) {
      const tx = data.transactions.find((t) => t.id === id);
      if (!tx) throw new Error("Transaction not found.");
      Object.assign(tx, patch, { amount: Number(patch.amount ?? tx.amount) });
      writeDemoData(data);
      return tx;
    },

    async deleteTransaction(id) {
      data.transactions = data.transactions.filter((t) => t.id !== id);
      writeDemoData(data);
    },

    async replaceAll({ categories, transactions }) {
      data = {
        categories: categories.map((c) => ({ ...c, user_id: "demo" })),
        transactions: transactions.map((t) => ({ ...t, user_id: "demo" }))
      };
      writeDemoData(data);
    }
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

    async loadAll() {
      const [categoriesRes, transactionsRes] = await Promise.all([
        client.from("categories").select("*").order("created_at", { ascending: true }),
        client.from("transactions").select("*").order("occurred_on", { ascending: false }).order("created_at", { ascending: false })
      ]);
      if (categoriesRes.error) throw new Error(categoriesRes.error.message);
      if (transactionsRes.error) throw new Error(transactionsRes.error.message);
      return {
        categories: categoriesRes.data || [],
        transactions: (transactionsRes.data || []).map(normalizeTransaction)
      };
    },

    async ensureSeedCategories() {
      const current = requireUser();
      const { count, error } = await client
        .from("categories")
        .select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      if ((count || 0) > 0) return false;
      const rows = DEFAULT_CATEGORIES.map((c) => ({ ...c, user_id: current.id }));
      const { error: insertError } = await client.from("categories").insert(rows);
      if (insertError) throw new Error(insertError.message);
      return true;
    },

    async addCategory(input) {
      const current = requireUser();
      const { data, error } = await client
        .from("categories")
        .insert({ ...input, user_id: current.id })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    },

    async updateCategory(id, patch) {
      const { data, error } = await client
        .from("categories")
        .update(patch)
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return data;
    },

    async deleteCategory(id) {
      const { error } = await client.from("categories").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },

    async addTransaction(input) {
      const current = requireUser();
      const { data, error } = await client
        .from("transactions")
        .insert({ ...input, amount: Number(input.amount), user_id: current.id })
        .select()
        .single();
      if (error) throw new Error(error.message);
      return normalizeTransaction(data);
    },

    async updateTransaction(id, patch) {
      const { data, error } = await client
        .from("transactions")
        .update({ ...patch, amount: Number(patch.amount) })
        .eq("id", id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return normalizeTransaction(data);
    },

    async deleteTransaction(id) {
      const { error } = await client.from("transactions").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },

    async replaceAll({ categories, transactions }) {
      const current = requireUser();
      const delTx = await client.from("transactions").delete().eq("user_id", current.id);
      if (delTx.error) throw new Error(delTx.error.message);
      const delCats = await client.from("categories").delete().eq("user_id", current.id);
      if (delCats.error) throw new Error(delCats.error.message);
      if (categories.length) {
        const { error } = await client.from("categories").insert(
          categories.map((c) => ({ ...c, user_id: current.id }))
        );
        if (error) throw new Error(error.message);
      }
      if (transactions.length) {
        const { error } = await client.from("transactions").insert(
          transactions.map((t) => ({ ...t, user_id: current.id }))
        );
        if (error) throw new Error(error.message);
      }
    }
  };
}
