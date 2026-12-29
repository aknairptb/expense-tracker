"use client";

import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CategoryBars, DonutChart, Heatmap, MonthlyBars, TrendChart } from "./charts";
import {
  CATEGORIES,
  CURRENCIES,
  DEFAULT_SETTINGS,
  PAYMENT_METHODS,
  addDays,
  categoryEmoji,
  categoryName,
  categoryTotals,
  expensesForMonth,
  expensesFromCsv,
  expensesToCsv,
  formatDate,
  formatMoney,
  sumExpenses,
  todayISO,
  type Expense,
  type ExpenseInput,
  type Settings,
} from "@/lib/core";

type View = "dashboard" | "add" | "history" | "analytics";
type Mode = "loading" | "auth" | "app" | "demo";
type SortMode = "newest" | "oldest" | "highest" | "lowest";
type Toast = { id: number; message: string; type: "success" | "error" };
type ConfirmState = {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => Promise<void> | void;
};

const PAGE_SIZE = 10;
const DEMO_EXPENSES_KEY = "chilav-book-demo-expenses";
const DEMO_SETTINGS_KEY = "chilav-book-demo-settings";

const NAV: Array<{ id: View; label: string; icon: string }> = [
  { id: "dashboard", label: "Dashboard", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { id: "add", label: "Add Expense", icon: "M12 5v14M5 12h14" },
  { id: "history", label: "History", icon: "M4 6h16M4 12h16M4 18h10" },
  { id: "analytics", label: "Analytics", icon: "M5 20V10M12 20V4M19 20v-7" },
];

function Icon({ path, className = "h-5 w-5" }: { path: string; className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

function sortExpenses(expenses: Expense[]): Expense[] {
  return [...expenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

function demoSeed(): Expense[] {
  const today = todayISO();
  const rows: Array<[number, number, string, string, string, boolean]> = [
    [0, 240, "🍔 Food & Dining", "Lunch", "📱 UPI", false],
    [0, 60, "🚗 Transport", "Metro / bus", "📱 UPI", false],
    [1, 899, "🛒 Groceries", "Weekly groceries", "💳 Card", false],
    [2, 499, "📱 Subscriptions", "Music + cloud", "💳 Card", true],
    [4, 350, "🍔 Food & Dining", "Dinner with friends", "📱 UPI", false],
    [6, 1200, "📚 Education", "Course material", "🏦 Transfer", false],
    [9, 650, "💡 Utilities", "Electricity bill", "📱 UPI", true],
    [13, 1599, "🛍️ Shopping", "Shoes", "💳 Card", false],
    [18, 420, "🎬 Entertainment", "Movie night", "📱 UPI", false],
    [24, 3000, "🏠 Housing", "Room share", "🏦 Transfer", true],
    [35, 780, "🛒 Groceries", "Monthly stock-up", "💳 Card", false],
    [48, 1100, "✈️ Travel", "Train ticket", "💳 Card", false],
    [66, 540, "💊 Health", "Pharmacy", "💵 Cash", false],
  ];
  return rows.map(([daysAgo, amount, category, description, payment, recurring], index) => ({
    id: `demo-${index + 1}`,
    amount,
    category,
    date: addDays(today, -daysAgo),
    description,
    payment,
    recurring,
    createdAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  }));
}

export default function ExpenseApp() {
  const [mode, setMode] = useState<Mode>("loading");
  const [configured, setConfigured] = useState(true);
  const [authError, setAuthError] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<View>("dashboard");
  const [trendDays, setTrendDays] = useState(7);
  const [loadingData, setLoadingData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState("");
  const [currencyDraft, setCurrencyDraft] = useState("₹");
  const [editing, setEditing] = useState<Expense | null>(null);
  const [budgetAlertDismissed, setBudgetAlertDismissed] = useState(false);

  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [payment, setPayment] = useState<string>(PAYMENT_METHODS[0]);
  const [recurring, setRecurring] = useState(false);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("newest");
  const [historyPage, setHistoryPage] = useState(1);

  const supabaseRef = useRef<SupabaseClient | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toast = useCallback((message: string, type: Toast["type"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 3200);
  }, []);

  const apiFetch = useCallback(
    async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
      const token = session?.access_token;
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const response = await fetch(path, {
        ...options,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(options.headers || {}),
        },
      });
      const data = (await response.json().catch(() => ({}))) as T & { error?: string };
      if (!response.ok) throw new Error(data.error || "Request failed. Please try again.");
      return data;
    },
    [session],
  );

  const loadData = useCallback(
    async (activeSession: Session) => {
      setLoadingData(true);
      setLoadError("");
      try {
        const headers = { Authorization: `Bearer ${activeSession.access_token}` };
        const [expensesResponse, settingsResponse] = await Promise.all([
          fetch("/api/expenses", { headers, cache: "no-store" }),
          fetch("/api/settings", { headers, cache: "no-store" }),
        ]);
        const expensesData = await expensesResponse.json().catch(() => ({}));
        const settingsData = await settingsResponse.json().catch(() => ({}));
        if (!expensesResponse.ok) {
          throw new Error(expensesData.error || "Could not load expenses.");
        }
        if (!settingsResponse.ok) {
          throw new Error(settingsData.error || "Could not load settings.");
        }
        setExpenses(sortExpenses(expensesData as Expense[]));
        setSettings({ ...DEFAULT_SETTINGS, ...(settingsData as Settings) });
      } catch (error) {
        setLoadError(error instanceof Error ? error.message : "Could not load your data.");
      } finally {
        setLoadingData(false);
      }
    },
    [],
  );

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    let subscription: { unsubscribe: () => void } | undefined;
    let cancelled = false;

    async function init() {
      try {
        const response = await fetch("/api/config", { cache: "no-store" });
        const config = (await response.json()) as {
          supabaseUrl?: string;
          supabaseAnonKey?: string;
          configured?: boolean;
        };
        if (cancelled) return;
        if (!config.configured || !config.supabaseUrl || !config.supabaseAnonKey) {
          setConfigured(false);
          setMode("auth");
          return;
        }

        const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey);
        supabaseRef.current = supabase;
        const {
          data: { session: initialSession },
        } = await supabase.auth.getSession();
        if (cancelled) return;

        if (initialSession) {
          setSession(initialSession);
          setUser(initialSession.user);
          setMode("app");
          await loadData(initialSession);
        } else {
          setMode("auth");
        }

        const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (cancelled) return;
          setSession(nextSession);
          setUser(nextSession?.user || null);
          if (nextSession) {
            setMode((current) => (current === "demo" ? current : "app"));
            void loadData(nextSession);
          } else {
            setMode((current) => (current === "demo" ? current : "auth"));
            setExpenses([]);
            setSettings(DEFAULT_SETTINGS);
          }
        });
        subscription = data.subscription;
      } catch {
        if (!cancelled) {
          setConfigured(false);
          setMode("auth");
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, [loadData]);

  useEffect(() => {
    if (mode !== "demo") return;
    localStorage.setItem(DEMO_EXPENSES_KEY, JSON.stringify(expenses));
    localStorage.setItem(DEMO_SETTINGS_KEY, JSON.stringify(settings));
  }, [expenses, settings, mode]);

  useEffect(() => {
    setHistoryPage(1);
  }, [search, categoryFilter, sortMode]);

  const monthExpenses = useMemo(() => expensesForMonth(expenses), [expenses]);
  const monthTotal = useMemo(() => sumExpenses(monthExpenses), [monthExpenses]);
  const monthCategoryTotals = useMemo(() => categoryTotals(monthExpenses), [monthExpenses]);
  const todayExpenses = useMemo(
    () => expenses.filter((expense) => expense.date === todayISO()),
    [expenses],
  );
  const todayTotal = useMemo(() => sumExpenses(todayExpenses), [todayExpenses]);
  const budgetPct = settings.budget > 0 ? (monthTotal / settings.budget) * 100 : 0;
  const currency = settings.currency || "₹";

  const filteredExpenses = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = expenses.filter((expense) => {
      const matchesSearch =
        !query ||
        expense.description.toLowerCase().includes(query) ||
        expense.category.toLowerCase().includes(query) ||
        expense.payment.toLowerCase().includes(query);
      const matchesCategory = !categoryFilter || expense.category === categoryFilter;
      return matchesSearch && matchesCategory;
    });
    return filtered.sort((a, b) => {
      if (sortMode === "oldest") return a.date.localeCompare(b.date);
      if (sortMode === "highest") return b.amount - a.amount;
      if (sortMode === "lowest") return a.amount - b.amount;
      return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
    });
  }, [expenses, search, categoryFilter, sortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
  const safePage = Math.min(historyPage, totalPages);
  const pagedExpenses = filteredExpenses.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  async function signInWithGoogle() {
    setAuthError("");
    const supabase = supabaseRef.current;
    if (!supabase) {
      setAuthError("Supabase is not configured yet. You can still try the demo.");
      return;
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin },
    });
    if (error) setAuthError(error.message);
  }

  function startDemo() {
    try {
      const savedExpenses = localStorage.getItem(DEMO_EXPENSES_KEY);
      const savedSettings = localStorage.getItem(DEMO_SETTINGS_KEY);
      setExpenses(savedExpenses ? sortExpenses(JSON.parse(savedExpenses) as Expense[]) : demoSeed());
      setSettings(
        savedSettings
          ? { ...DEFAULT_SETTINGS, ...(JSON.parse(savedSettings) as Settings) }
          : { budget: 10000, currency: "₹" },
      );
    } catch {
      setExpenses(demoSeed());
      setSettings({ budget: 10000, currency: "₹" });
    }
    setMode("demo");
    setView("dashboard");
    toast("Demo mode: data stays in this browser only.");
  }

  async function signOut() {
    if (mode === "demo") {
      setMode("auth");
      setExpenses([]);
      setSettings(DEFAULT_SETTINGS);
      return;
    }
    await supabaseRef.current?.auth.signOut();
    setSession(null);
    setUser(null);
    setExpenses([]);
    setSettings(DEFAULT_SETTINGS);
    setMode("auth");
  }

  async function saveSettings(next: Settings) {
    setSettings(next);
    if (mode === "demo") return;
    const saved = await apiFetch<Settings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(next),
    });
    setSettings({ ...DEFAULT_SETTINGS, ...saved });
  }

  async function changeCurrency(nextCurrency: string) {
    try {
      await saveSettings({ ...settings, currency: nextCurrency });
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save currency.", "error");
    }
  }

  async function addExpense(event: FormEvent) {
    event.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !category || !date) {
      toast("Enter a valid amount, category, and date.", "error");
      return;
    }

    const input: ExpenseInput = {
      id: crypto.randomUUID(),
      amount: parsedAmount,
      category,
      date,
      description: description.trim() || categoryName(category),
      payment,
      recurring,
      createdAt: new Date().toISOString(),
    };

    setBusy(true);
    try {
      const saved =
        mode === "demo"
          ? ({ ...input, description: input.description || category } as Expense)
          : await apiFetch<Expense>("/api/expenses", {
              method: "POST",
              body: JSON.stringify(input),
            });
      setExpenses((current) => sortExpenses([saved, ...current]));
      setAmount("");
      setDescription("");
      setRecurring(false);
      setDate(todayISO());
      toast("Expense added.");
      setView("dashboard");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not add expense.", "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setBusy(true);
    try {
      const saved =
        mode === "demo"
          ? editing
          : await apiFetch<Expense>(`/api/expenses/${encodeURIComponent(editing.id)}`, {
              method: "PUT",
              body: JSON.stringify(editing),
            });
      setExpenses((current) =>
        sortExpenses(current.map((expense) => (expense.id === saved.id ? saved : expense))),
      );
      setEditing(null);
      toast("Expense updated.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update expense.", "error");
    } finally {
      setBusy(false);
    }
  }

  function askDelete(expense: Expense) {
    setConfirm({
      title: "Delete expense?",
      message: `${expense.description} · ${formatMoney(expense.amount, currency)} will be removed.`,
      confirmLabel: "Delete",
      action: async () => {
        if (mode !== "demo") {
          await apiFetch(`/api/expenses/${encodeURIComponent(expense.id)}`, {
            method: "DELETE",
          });
        }
        setExpenses((current) => current.filter((item) => item.id !== expense.id));
        toast("Expense deleted.");
      },
    });
  }

  function exportCsv() {
    if (!expenses.length) {
      toast("No data to export.", "error");
      return;
    }
    const blob = new Blob([expensesToCsv(expenses)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `chilav-book-${todayISO()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast("CSV exported.");
  }

  async function importCsv(file: File) {
    try {
      const imported = expensesFromCsv(await file.text());
      if (!imported.length) {
        toast("No valid expenses found in that CSV.", "error");
        return;
      }
      setBusy(true);
      if (mode === "demo") {
        const rows = imported.map((item) => ({
          ...item,
          id: item.id || crypto.randomUUID(),
          description: item.description || item.category,
          payment: item.payment || "💳 Card",
          recurring: Boolean(item.recurring),
          createdAt: item.createdAt || new Date().toISOString(),
        })) as Expense[];
        setExpenses((current) => sortExpenses([...rows, ...current]));
        toast(`${rows.length} expenses imported into demo.`);
      } else {
        const result = await apiFetch<{ imported: number; skipped: number }>(
          "/api/expenses/bulk",
          { method: "POST", body: JSON.stringify({ expenses: imported }) },
        );
        if (session) await loadData(session);
        toast(
          `${result.imported} expenses imported${result.skipped ? `, ${result.skipped} skipped` : ""}.`,
        );
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "CSV import failed.", "error");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function askClearAll() {
    setConfirm({
      title: "Clear all expenses?",
      message: "This permanently deletes every expense in this account. Export a CSV first if you may need it later.",
      confirmLabel: "Clear all",
      action: async () => {
        if (mode !== "demo") {
          await apiFetch("/api/expenses", { method: "DELETE" });
        }
        setExpenses([]);
        toast("All expenses cleared.");
      },
    });
  }

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    try {
      await confirm.action();
      setConfirm(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Action failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  function openSettings() {
    setBudgetDraft(settings.budget ? String(settings.budget) : "");
    setCurrencyDraft(currency);
    setSettingsOpen(true);
  }

  async function submitSettings(event: FormEvent) {
    event.preventDefault();
    const budget = Number(budgetDraft || 0);
    if (!Number.isFinite(budget) || budget < 0) {
      toast("Budget must be 0 or more.", "error");
      return;
    }
    setBusy(true);
    try {
      await saveSettings({ budget, currency: currencyDraft });
      setSettingsOpen(false);
      setBudgetAlertDismissed(false);
      toast("Settings saved.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save settings.", "error");
    } finally {
      setBusy(false);
    }
  }

  const pageTitle = NAV.find((item) => item.id === view)?.label || "Dashboard";
  const headerDate = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const avatarUrl =
    typeof user?.user_metadata?.avatar_url === "string" ? user.user_metadata.avatar_url : "";
  const displayName =
    mode === "demo"
      ? "Demo"
      : user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Account";

  if (mode === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center px-6">
        <div className="text-center">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-[#c9a96e]/35 bg-[#c9a96e]/12 font-display text-3xl italic text-[#d4b47a]">
            ₹
          </div>
          <h1 className="font-display text-3xl italic">Chilav Book</h1>
          <p className="mt-2 text-sm text-[#9c9893]">Opening your ledger…</p>
        </div>
      </main>
    );
  }

  if (mode === "auth") {
    return (
      <main className="flex min-h-screen items-center justify-center px-5 py-10">
        <section className="card modal-in w-full max-w-md p-7 text-center sm:p-9">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-[#c9a96e]/35 bg-[#c9a96e]/12 font-display text-3xl italic text-[#d4b47a]">
            ₹
          </div>
          <h1 className="font-display text-4xl italic">Chilav Book</h1>
          <p className="mt-3 text-[#9c9893]">Track your expenses. Own your finances.</p>

          {!configured && (
            <div className="mt-6 rounded-2xl border border-[#d4885a]/35 bg-[#d4885a]/10 p-4 text-left text-sm text-[#e8c7ae]">
              Supabase environment variables are not configured in this deployment yet. The demo
              works fully in your browser.
            </div>
          )}

          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={!configured}
            className="btn-secondary mt-7 w-full py-3.5"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white font-bold text-[#4285f4]">
              G
            </span>
            Continue with Google
          </button>
          <button type="button" onClick={startDemo} className="btn-primary mt-3 w-full py-3.5">
            Try demo
          </button>
          {authError && <p className="mt-4 text-sm text-[#e06060]">{authError}</p>}
          <p className="mt-6 text-xs leading-5 text-[#6f6c67]">
            Google sign-in keeps your existing Chilav Book data. Demo data never leaves this
            browser.
          </p>
        </section>
        <Toasts toasts={toasts} />
      </main>
    );
  }

  return (
    <div className="min-h-screen lg:pl-[264px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-white/[0.08] bg-[#121214]/88 p-5 backdrop-blur-2xl lg:flex lg:flex-col">
        <Brand />
        <nav className="mt-9 space-y-1.5" aria-label="Main navigation">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`nav-btn ${view === item.id ? "active" : ""}`}
            >
              <Icon path={item.icon} />
              <span className="font-medium">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.035] p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#9c9893]">Monthly budget</span>
              <strong className="font-mono">
                {settings.budget ? formatMoney(settings.budget, currency) : "Not set"}
              </strong>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className={`h-full rounded-full transition-all ${
                  budgetPct > 90
                    ? "bg-[#e06060]"
                    : budgetPct > 70
                      ? "bg-[#d4885a]"
                      : "bg-gradient-to-r from-[#c9a96e] to-[#4caf89]"
                }`}
                style={{ width: `${Math.min(budgetPct, 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#9c9893]">
              {formatMoney(monthTotal, currency)} spent this month
            </p>
          </div>
          <UserBox
            name={displayName}
            email={mode === "demo" ? "Browser-only demo" : user?.email || ""}
            avatarUrl={avatarUrl}
            onSignOut={signOut}
          />
        </div>
      </aside>

      <header className="sticky top-0 z-20 border-b border-white/[0.07] bg-[#0e0e0f]/82 backdrop-blur-2xl">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4 sm:px-6 lg:px-8">
          <div className="lg:hidden">
            <Brand compact />
          </div>
          <div className="hidden min-w-0 flex-1 lg:block">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{pageTitle}</h1>
            <p className="text-sm text-[#9c9893]">{headerDate}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {mode === "demo" && (
              <span className="hidden rounded-full border border-[#c9a96e]/35 bg-[#c9a96e]/12 px-3 py-1.5 text-xs font-semibold text-[#d4b47a] sm:inline-flex">
                Demo mode
              </span>
            )}
            <select
              aria-label="Currency"
              value={currency}
              onChange={(event) => void changeCurrency(event.target.value)}
              className="input !w-auto !py-2.5 text-sm"
            >
              {CURRENCIES.map((symbol) => (
                <option key={symbol} value={symbol}>
                  {symbol} {symbol === "₹" ? "INR" : symbol === "$" ? "USD" : symbol === "€" ? "EUR" : "GBP"}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={openSettings}
              className="btn-secondary !px-3 !py-2.5"
              aria-label="Settings"
              title="Settings"
            >
              <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.24.6.86 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.65 0-1.27.4-1.51 1Z" />
            </button>
            <button
              type="button"
              onClick={signOut}
              className="btn-secondary !px-3 !py-2.5 lg:hidden"
              aria-label={mode === "demo" ? "Exit demo" : "Sign out"}
              title={mode === "demo" ? "Exit demo" : "Sign out"}
            >
              <Icon path="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
            </button>
          </div>
        </div>
        <div className="px-4 pb-3 lg:hidden">
          <h1 className="text-xl font-semibold">{pageTitle}</h1>
          <p className="text-xs text-[#9c9893]">{headerDate}</p>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-28 sm:px-6 lg:px-8 lg:pb-10">
        {loadError && (
          <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#e06060]/35 bg-[#e06060]/10 p-4 text-sm text-[#f0c2c2] sm:flex-row sm:items-center sm:justify-between">
            <span>{loadError}</span>
            {session && (
              <button type="button" className="btn-secondary shrink-0" onClick={() => loadData(session)}>
                Retry
              </button>
            )}
          </div>
        )}

        {loadingData ? (
          <div className="card p-10 text-center text-[#9c9893]">Loading your expenses…</div>
        ) : view === "dashboard" ? (
          <Dashboard
            expenses={expenses}
            monthExpenses={monthExpenses}
            monthTotal={monthTotal}
            monthCategoryTotals={monthCategoryTotals}
            todayExpenses={todayExpenses}
            todayTotal={todayTotal}
            currency={currency}
            budget={settings.budget}
            budgetPct={budgetPct}
            budgetAlertDismissed={budgetAlertDismissed}
            dismissBudgetAlert={() => setBudgetAlertDismissed(true)}
            trendDays={trendDays}
            setTrendDays={setTrendDays}
            onViewAll={() => setView("history")}
            onAdd={() => setView("add")}
            onEdit={setEditing}
            onDelete={askDelete}
          />
        ) : view === "add" ? (
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
            <section className="card p-5 sm:p-7">
              <h2 className="font-display text-3xl italic">Add New Expense</h2>
              <p className="mt-1 text-sm text-[#9c9893]">Small entries, clear month.</p>
              <form onSubmit={addExpense} className="mt-7 space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="amount">Amount</label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#9c9893]">{currency}</span>
                      <input
                        id="amount"
                        className="input !pl-9 font-mono text-lg"
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="0"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                        required
                      />
                    </div>
                  </div>
                  <div>
                    <label className="label" htmlFor="date">Date</label>
                    <input
                      id="date"
                      className="input"
                      type="date"
                      value={date}
                      onChange={(event) => setDate(event.target.value)}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="label" htmlFor="category">Category</label>
                  <select
                    id="category"
                    className="input"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                  >
                    {CATEGORIES.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="description">Description</label>
                  <input
                    id="description"
                    className="input"
                    type="text"
                    maxLength={200}
                    placeholder="What was this expense for?"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </div>
                <div>
                  <span className="label">Payment Method</span>
                  <div className="flex flex-wrap gap-2">
                    {PAYMENT_METHODS.map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPayment(method)}
                        className={`chip ${payment === method ? "active" : ""}`}
                      >
                        {method}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm">
                  <input
                    type="checkbox"
                    checked={recurring}
                    onChange={(event) => setRecurring(event.target.checked)}
                    className="h-4 w-4 accent-[#c9a96e]"
                  />
                  Recurring monthly expense
                </label>
                <button type="submit" className="btn-primary w-full py-3.5" disabled={busy}>
                  <Icon path="M12 5v14M5 12h14" className="h-5 w-5" />
                  {busy ? "Adding…" : "Add Expense"}
                </button>
              </form>
            </section>
            <TodaySummary
              todayExpenses={todayExpenses}
              todayTotal={todayTotal}
              currency={currency}
            />
          </div>
        ) : view === "history" ? (
          <section className="card p-5 sm:p-7">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-3xl italic">Expense History</h2>
                <p className="mt-1 text-sm text-[#9c9893]">
                  {filteredExpenses.length} matching expense{filteredExpenses.length === 1 ? "" : "s"}
                </p>
              </div>
              <button type="button" className="btn-secondary" onClick={exportCsv}>
                Export CSV
              </button>
            </div>
            <div className="mt-6 grid gap-3 md:grid-cols-[1fr_220px_190px]">
              <input
                className="input"
                type="search"
                placeholder="Search description, category, payment…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label="Search expenses"
              />
              <select
                className="input"
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                aria-label="Filter by category"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
              <select
                className="input"
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value as SortMode)}
                aria-label="Sort expenses"
              >
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="highest">Highest Amount</option>
                <option value="lowest">Lowest Amount</option>
              </select>
            </div>
            <div className="mt-5 divide-y divide-white/[0.07]">
              {pagedExpenses.length ? (
                pagedExpenses.map((expense) => (
                  <ExpenseRow
                    key={expense.id}
                    expense={expense}
                    currency={currency}
                    onEdit={setEditing}
                    onDelete={askDelete}
                  />
                ))
              ) : (
                <EmptyState
                  title="No expenses found"
                  message="Try a different search, or add your first expense."
                  actionLabel="Add expense"
                  onAction={() => setView("add")}
                />
              )}
            </div>
            {totalPages > 1 && (
              <div className="mt-6 flex items-center justify-between gap-3">
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={safePage <= 1}
                  onClick={() => setHistoryPage(safePage - 1)}
                >
                  Previous
                </button>
                <span className="text-sm text-[#9c9893]">Page {safePage} of {totalPages}</span>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setHistoryPage(safePage + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        ) : (
          <div className="space-y-5">
            <section className="card p-5 sm:p-7">
              <h2 className="font-display text-3xl italic">Monthly Comparison</h2>
              <p className="mb-6 mt-1 text-sm text-[#9c9893]">Last six months at a glance.</p>
              <MonthlyBars expenses={expenses} currency={currency} />
            </section>
            <div className="grid gap-5 xl:grid-cols-2">
              <section className="card p-5 sm:p-7">
                <h2 className="mb-6 font-display text-3xl italic">Category Breakdown</h2>
                <CategoryBars totals={monthCategoryTotals} currency={currency} />
              </section>
              <section className="card p-5 sm:p-7">
                <h2 className="mb-6 font-display text-3xl italic">Daily Spending Heatmap</h2>
                <Heatmap expenses={expenses} currency={currency} />
              </section>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed inset-x-3 bottom-3 z-30 grid grid-cols-4 rounded-3xl border border-white/[0.1] bg-[#161618]/92 p-1.5 shadow-2xl backdrop-blur-2xl lg:hidden" aria-label="Mobile navigation">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`flex flex-col items-center gap-1 rounded-2xl px-1 py-2 text-[11px] ${
              view === item.id ? "bg-[#c9a96e]/16 text-[#f0ede8]" : "text-[#9c9893]"
            }`}
          >
            <Icon path={item.icon} className="h-5 w-5" />
            {item.label.replace(" Expense", "")}
          </button>
        ))}
      </nav>

      {settingsOpen && (
        <Modal title="Settings" onClose={() => setSettingsOpen(false)}>
          <form onSubmit={submitSettings} className="space-y-5">
            <div>
              <label className="label" htmlFor="budget">Monthly Budget</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#9c9893]">{currencyDraft}</span>
                <input
                  id="budget"
                  className="input !pl-9 font-mono"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="0 = no budget"
                  value={budgetDraft}
                  onChange={(event) => setBudgetDraft(event.target.value)}
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="settings-currency">Currency</label>
              <select
                id="settings-currency"
                className="input"
                value={currencyDraft}
                onChange={(event) => setCurrencyDraft(event.target.value)}
              >
                <option value="₹">₹ INR</option>
                <option value="$">$ USD</option>
                <option value="€">€ EUR</option>
                <option value="£">£ GBP</option>
              </select>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
              <h3 className="font-semibold">Data Management</h3>
              <p className="mt-1 text-sm text-[#9c9893]">
                Export a backup, import a Chilav Book CSV, or clear this account.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={exportCsv}>Export CSV</button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busy}
                >
                  Import CSV
                </button>
                <button
                  type="button"
                  className="btn-secondary !border-[#e06060]/40 !text-[#f0a3a3]"
                  onClick={askClearAll}
                >
                  Clear all
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void importCsv(file);
                }}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setSettingsOpen(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Saving…" : "Save Settings"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title="Edit Expense" onClose={() => setEditing(null)}>
          <form onSubmit={saveEdit} className="space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="edit-amount">Amount</label>
                <input
                  id="edit-amount"
                  className="input font-mono"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={editing.amount}
                  onChange={(event) =>
                    setEditing({ ...editing, amount: Number(event.target.value) })
                  }
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="edit-date">Date</label>
                <input
                  id="edit-date"
                  className="input"
                  type="date"
                  value={editing.date}
                  onChange={(event) => setEditing({ ...editing, date: event.target.value })}
                  required
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="edit-category">Category</label>
              <select
                id="edit-category"
                className="input"
                value={editing.category}
                onChange={(event) => setEditing({ ...editing, category: event.target.value })}
              >
                {CATEGORIES.map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="edit-description">Description</label>
              <input
                id="edit-description"
                className="input"
                type="text"
                maxLength={200}
                value={editing.description}
                onChange={(event) =>
                  setEditing({ ...editing, description: event.target.value })
                }
              />
            </div>
            <div>
              <span className="label">Payment Method</span>
              <div className="flex flex-wrap gap-2">
                {PAYMENT_METHODS.map((method) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setEditing({ ...editing, payment: method })}
                    className={`chip ${editing.payment === method ? "active" : ""}`}
                  >
                    {method}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm">
              <input
                type="checkbox"
                checked={editing.recurring}
                onChange={(event) =>
                  setEditing({ ...editing, recurring: event.target.checked })
                }
                className="h-4 w-4 accent-[#c9a96e]"
              />
              Recurring monthly expense
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="leading-6 text-[#c9c4bb]">{confirm.message}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary !bg-none !bg-[#e06060] !text-white"
              onClick={runConfirm}
              disabled={busy}
            >
              {busy ? "Working…" : confirm.confirmLabel}
            </button>
          </div>
        </Modal>
      )}

      <Toasts toasts={toasts} />
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#c9a96e]/35 bg-[#c9a96e]/12 font-display text-2xl italic text-[#d4b47a]">
        ₹
      </div>
      {!compact && (
        <div>
          <p className="font-display text-2xl italic leading-none">Chilav Book</p>
          <p className="mt-1 text-xs uppercase tracking-[0.18em] text-[#6f6c67]">Personal ledger</p>
        </div>
      )}
      {compact && <p className="font-display text-xl italic">Chilav Book</p>}
    </div>
  );
}

function UserBox({
  name,
  email,
  avatarUrl,
  onSignOut,
}: {
  name: string;
  email: string;
  avatarUrl: string;
  onSignOut: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#c9a96e]/18 font-semibold text-[#d4b47a]">
          {name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{name}</p>
        <p className="truncate text-xs text-[#9c9893]">{email}</p>
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="rounded-xl p-2 text-[#9c9893] transition hover:bg-white/[0.06] hover:text-white"
        aria-label="Sign out"
        title="Sign out"
      >
        <Icon path="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
      </button>
    </div>
  );
}

function Dashboard(props: {
  expenses: Expense[];
  monthExpenses: Expense[];
  monthTotal: number;
  monthCategoryTotals: Array<{ category: string; amount: number }>;
  todayExpenses: Expense[];
  todayTotal: number;
  currency: string;
  budget: number;
  budgetPct: number;
  budgetAlertDismissed: boolean;
  dismissBudgetAlert: () => void;
  trendDays: number;
  setTrendDays: (days: number) => void;
  onViewAll: () => void;
  onAdd: () => void;
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
}) {
  const dayOfMonth = new Date().getDate();
  const topCategory = props.monthCategoryTotals[0];
  const stats = [
    { label: "Total Spent", value: formatMoney(props.monthTotal, props.currency), note: "This month" },
    {
      label: "Daily Average",
      value: formatMoney(dayOfMonth ? props.monthTotal / dayOfMonth : 0, props.currency),
      note: "This month",
    },
    { label: "Transactions", value: String(props.monthExpenses.length), note: "This month" },
    {
      label: "Top Category",
      value: topCategory ? categoryName(topCategory.category) : "—",
      note: topCategory ? formatMoney(topCategory.amount, props.currency) : "No spending yet",
    },
  ];

  return (
    <div className="space-y-5">
      {props.budget > 0 && props.budgetPct >= 80 && !props.budgetAlertDismissed && (
        <div
          className={`flex items-start justify-between gap-4 rounded-2xl border p-4 text-sm ${
            props.budgetPct > 100
              ? "border-[#e06060]/40 bg-[#e06060]/10 text-[#f3caca]"
              : "border-[#d4885a]/40 bg-[#d4885a]/10 text-[#ecd0ba]"
          }`}
        >
          <p>
            {props.budgetPct > 100
              ? `You've exceeded your monthly budget by ${formatMoney(props.monthTotal - props.budget, props.currency)}.`
              : `You've used ${props.budgetPct.toFixed(0)}% of your monthly budget. ${formatMoney(props.budget - props.monthTotal, props.currency)} remaining.`}
          </p>
          <button type="button" onClick={props.dismissBudgetAlert} aria-label="Dismiss budget alert" className="text-lg leading-none">
            ×
          </button>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((stat) => (
          <article key={stat.label} className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9c9893]">{stat.label}</p>
            <p className="mt-3 truncate font-mono text-3xl font-medium tracking-tight">{stat.value}</p>
            <p className="mt-2 text-sm text-[#9c9893]">{stat.note}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        <section className="card p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl italic">Spending Trend</h2>
              <p className="mt-1 text-sm text-[#9c9893]">Daily totals, ending today.</p>
            </div>
            <div className="flex gap-2">
              {[7, 30, 90].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => props.setTrendDays(days)}
                  className={`chip ${props.trendDays === days ? "active" : ""}`}
                >
                  {days}D
                </button>
              ))}
            </div>
          </div>
          <TrendChart expenses={props.expenses} days={props.trendDays} currency={props.currency} />
        </section>

        <section className="card p-5 sm:p-7">
          <h2 className="mb-5 font-display text-3xl italic">By Category</h2>
          <DonutChart totals={props.monthCategoryTotals} currency={props.currency} />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        <section className="card p-5 sm:p-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="font-display text-3xl italic">Recent Expenses</h2>
            <button type="button" onClick={props.onViewAll} className="text-sm font-semibold text-[#d4b47a] hover:text-[#e6c98f]">
              View All →
            </button>
          </div>
          <div className="divide-y divide-white/[0.07]">
            {props.expenses.length ? (
              props.expenses.slice(0, 5).map((expense) => (
                <ExpenseRow
                  key={expense.id}
                  expense={expense}
                  currency={props.currency}
                  onEdit={props.onEdit}
                  onDelete={props.onDelete}
                />
              ))
            ) : (
              <EmptyState
                title="No expenses yet"
                message="Add the first one and your dashboard will come alive."
                actionLabel="Add expense"
                onAction={props.onAdd}
              />
            )}
          </div>
        </section>
        <TodaySummary
          todayExpenses={props.todayExpenses}
          todayTotal={props.todayTotal}
          currency={props.currency}
        />
      </div>
    </div>
  );
}

function TodaySummary({
  todayExpenses,
  todayTotal,
  currency,
}: {
  todayExpenses: Expense[];
  todayTotal: number;
  currency: string;
}) {
  const top = categoryTotals(todayExpenses)[0];
  return (
    <section className="card h-fit p-5 sm:p-7">
      <h2 className="font-display text-3xl italic">Today&apos;s Summary</h2>
      <div className="mt-6 space-y-4">
        <SummaryRow label="Spent today" value={formatMoney(todayTotal, currency)} />
        <SummaryRow label="Transactions" value={String(todayExpenses.length)} />
        <SummaryRow label="Top category" value={top ? top.category : "—"} />
      </div>
      <div className="mt-6 rounded-2xl border border-[#c9a96e]/25 bg-[#c9a96e]/[0.07] p-4 text-sm leading-6 text-[#ddd4c3]">
        {todayExpenses.length
          ? "Logged for today. Future-you says thanks."
          : "Nothing logged today yet. Even a ₹20 chai counts."}
      </div>
    </section>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] pb-4 last:border-0 last:pb-0">
      <span className="text-sm text-[#9c9893]">{label}</span>
      <strong className="truncate text-right font-mono font-medium">{value}</strong>
    </div>
  );
}

function ExpenseRow({
  expense,
  currency,
  onEdit,
  onDelete,
}: {
  expense: Expense;
  currency: string;
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
}) {
  return (
    <article className="flex items-center gap-3 py-4 sm:gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/[0.055] text-xl">
        {categoryEmoji(expense.category)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {expense.description || categoryName(expense.category)}
          {expense.recurring && (
            <span className="ml-2 rounded-full bg-[#c9a96e]/15 px-2 py-0.5 text-[11px] font-semibold text-[#d4b47a]">
              ↻ Monthly
            </span>
          )}
        </p>
        <p className="mt-0.5 truncate text-sm text-[#9c9893]">
          {categoryName(expense.category)} · {formatDate(expense.date)}
          {expense.payment ? ` · ${expense.payment}` : ""}
        </p>
      </div>
      <strong className="shrink-0 font-mono font-medium">{formatMoney(expense.amount, currency)}</strong>
      <div className="flex shrink-0 gap-1">
        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="rounded-xl p-2 text-[#9c9893] transition hover:bg-white/[0.06] hover:text-white"
          aria-label={`Edit ${expense.description}`}
          title="Edit"
        >
          <Icon path="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(expense)}
          className="rounded-xl p-2 text-[#9c9893] transition hover:bg-[#e06060]/12 hover:text-[#f0a3a3]"
          aria-label={`Delete ${expense.description}`}
          title="Delete"
        >
          <Icon path="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" className="h-4 w-4" />
        </button>
      </div>
    </article>
  );
}

function EmptyState({
  title,
  message,
  actionLabel,
  onAction,
}: {
  title: string;
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="py-12 text-center">
      <p className="font-display text-2xl italic">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#9c9893]">{message}</p>
      <button type="button" className="btn-primary mt-5" onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/72 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="card modal-in max-h-[92vh] w-full max-w-lg overflow-y-auto bg-[#1b1b1e] p-5 sm:p-7">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 className="font-display text-3xl italic">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-2xl leading-none text-[#9c9893] transition hover:bg-white/[0.06] hover:text-white"
            aria-label={`Close ${title}`}
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  );
}

function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-in w-full rounded-2xl border px-4 py-3 text-center text-sm shadow-2xl backdrop-blur-xl ${
            toast.type === "error"
              ? "border-[#e06060]/45 bg-[#3a1d1d]/92 text-[#f3caca]"
              : "border-[#4caf89]/40 bg-[#173128]/92 text-[#c9ecd9]"
          }`}
          role="status"
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
