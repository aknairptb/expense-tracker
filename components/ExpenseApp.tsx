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
  computeBalances,
  equalShares,
  expensesForMonth,
  expensesFromCsv,
  expensesToCsv,
  formatDate,
  formatMoney,
  mergeSplitPeople,
  parseParticipants,
  sumExpenses,
  todayISO,
  validateSettlementInput,
  validateSplitInput,
  type Expense,
  type ExpenseInput,
  type PersonBalance,
  type Settings,
  type Settlement,
  type SettlementInput,
  type Split,
  type SplitInput,
} from "@/lib/core";

type View = "dashboard" | "add" | "history" | "splits" | "analytics";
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
const DEMO_SPLITS_KEY = "chilav-book-demo-splits-v3";
const DEMO_SETTLEMENTS_KEY = "chilav-book-demo-settlements-v2";

const NAV: Array<{ id: View; label: string; short: string; icon: string }> = [
  { id: "dashboard", label: "Dashboard", short: "Home", icon: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" },
  { id: "add", label: "Add Expense", short: "Add", icon: "M12 5v14M5 12h14" },
  { id: "history", label: "History", short: "History", icon: "M4 6h16M4 12h16M4 18h10" },
  {
    id: "splits",
    label: "Splits",
    short: "Splits",
    icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
  },
  { id: "analytics", label: "Analytics", short: "Stats", icon: "M5 20V10M12 20V4M19 20v-7" },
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

function demoSeedSplits(): Split[] {
  const today = todayISO();
  const rows: Array<[number, string, number, string, string[], number[] | null]> = [
    // Custom split: my share, then Meera's and Arun's.
    [4, "Dinner with friends", 1500, "me", ["Meera", "Arun"], [500, 600, 400]],
    [2, "Cab to the airport", 900, "Arun", ["Arun", "Meera"], null],
    [9, "Movie tickets", 600, "Meera", ["Meera"], null],
  ];
  return rows.map(([daysAgo, title, totalAmount, paidBy, participants, shares], index) => ({
    id: `demo-split-${index + 1}`,
    title,
    totalAmount,
    paidBy,
    participants,
    shares,
    date: addDays(today, -daysAgo),
    expenseId: null,
    createdAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString(),
  }));
}

function demoSeedSettlements(): Settlement[] {
  const today = todayISO();
  return [
    {
      id: "demo-settlement-1",
      person: "Meera",
      amount: 100,
      direction: "received",
      date: addDays(today, -1),
      createdAt: new Date(Date.now() - 86_400_000).toISOString(),
    },
  ];
}

function sortSplits(splits: Split[]): Split[] {
  return [...splits].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

function sortSettlements(settlements: Settlement[]): Settlement[] {
  return [...settlements].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
  );
}

type SplitMode = "equal" | "custom";

/** Shared Equal|Custom split state used by Add Expense and the Splits tab. */
function useSplitShares(totalAmount: number, participants: string[]) {
  const [mode, setMode] = useState<SplitMode>("equal");
  const [customShares, setCustomShares] = useState<string[]>([]);
  const people = ["You", ...participants];
  const values = people.map((_, index) => customShares[index] ?? "");
  const allocatedPaise = values.reduce((sum, value) => {
    const amount = Number(value);
    return sum + (Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) : 0);
  }, 0);
  const remainingPaise = Math.round(totalAmount * 100) - allocatedPaise;
  const ready =
    totalAmount > 0 &&
    participants.length > 0 &&
    remainingPaise === 0 &&
    values.every((value) => value.trim() !== "" && Number(value) >= 0);

  function switchMode(next: SplitMode) {
    if (next === "custom" && mode !== "custom") {
      // Prefill with equal shares, keeping any amounts already typed.
      const equal = equalShares(totalAmount, participants.length + 1);
      setCustomShares((current) =>
        people.map((_, index) =>
          current[index] !== undefined && current[index] !== ""
            ? current[index]
            : String(equal[index] ?? 0),
        ),
      );
    }
    setMode(next);
  }

  function setShare(index: number, value: string) {
    setCustomShares((current) => {
      const next = people.map((_, i) => current[i] ?? "");
      next[index] = value;
      return next;
    });
  }

  function reset() {
    setMode("equal");
    setCustomShares([]);
  }

  return { mode, people, values, remainingPaise, ready, switchMode, setShare, reset };
}

function SplitModeToggle(props: { mode: SplitMode; onSwitch: (mode: SplitMode) => void }) {
  return (
    <div>
      <span className="label">Split type</span>
      <div className="segmented grid w-full grid-cols-2" role="group" aria-label="Split type">
        <button
          type="button"
          className={props.mode === "equal" ? "active" : ""}
          aria-pressed={props.mode === "equal"}
          onClick={() => props.onSwitch("equal")}
        >
          Equal
        </button>
        <button
          type="button"
          className={props.mode === "custom" ? "active" : ""}
          aria-pressed={props.mode === "custom"}
          onClick={() => props.onSwitch("custom")}
        >
          Custom
        </button>
      </div>
    </div>
  );
}

function CustomShareRows(props: {
  people: string[];
  values: string[];
  currency: string;
  totalAmount: number;
  remainingPaise: number;
  onChange: (index: number, value: string) => void;
}) {
  return (
    <div className="space-y-3">
      {props.people.map((person, index) => (
        <div key={`${person}-${index}`} className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#332a1a] font-semibold text-[#e3c98a]">
            {person.slice(0, 1).toUpperCase()}
          </div>
          <span className="min-w-0 flex-1 truncate font-medium">{person}</span>
          <div className="relative w-32 shrink-0">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#b8b2a7]">
              {props.currency}
            </span>
            <input
              className="input amount !min-h-[2.75rem] !pl-8 text-right"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="0"
              aria-label={`${person} share amount`}
              value={props.values[index]}
              onChange={(event) => props.onChange(index, event.target.value)}
            />
          </div>
        </div>
      ))}
      {props.people.length <= 1 ? (
        <p className="text-sm text-[#b8b2a7]">Add participant names above to set their amounts.</p>
      ) : props.totalAmount <= 0 ? (
        <p className="text-sm text-[#b8b2a7]">Enter the total amount first.</p>
      ) : props.remainingPaise === 0 ? (
        <p className="text-sm font-medium text-[#6fce9f]">Fully allocated ✓</p>
      ) : props.remainingPaise > 0 ? (
        <p className="text-sm font-medium text-[#eda45c]">
          {formatMoney(props.remainingPaise / 100, props.currency)} left to allocate
        </p>
      ) : (
        <p className="text-sm font-medium text-[#eda45c]">
          {formatMoney(Math.abs(props.remainingPaise) / 100, props.currency)} over the total
        </p>
      )}
    </div>
  );
}

/**
 * Saved split people as tappable chips, synced both ways with the
 * comma-separated participants field. Tap a chip to add/remove that person;
 * × removes them from the saved list; "+ Add" saves a new name manually.
 * New participant names are also auto-saved when a split is created.
 */
function SavedPeoplePicker(props: {
  savedPeople: string[];
  participantsText: string;
  onParticipantsTextChange: (text: string) => void;
  onAddPerson: (name: string) => boolean;
  onRemovePerson: (name: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const selected = parseParticipants(props.participantsText);
  const selectedKeys = new Set(selected.map((name) => name.toLowerCase()));

  function toggle(name: string) {
    const next = selectedKeys.has(name.toLowerCase())
      ? selected.filter((person) => person.toLowerCase() !== name.toLowerCase())
      : [...selected, name];
    props.onParticipantsTextChange(next.join(", "));
  }

  function submitDraft() {
    const name = draft.trim();
    if (!name) return;
    if (props.onAddPerson(name)) {
      if (!selectedKeys.has(name.toLowerCase())) {
        props.onParticipantsTextChange([...selected, name].join(", "));
      }
      setDraft("");
      setAdding(false);
    }
  }

  return (
    <div>
      <span className="label">Saved people</span>
      {props.savedPeople.length === 0 && !adding && (
        <p className="mb-2 text-sm text-[#b8b2a7]">
          Names you split with will be saved here for one-tap adding.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {props.savedPeople.map((name) => {
          const isSelected = selectedKeys.has(name.toLowerCase());
          return (
            <span key={name} className={`chip !py-1.5 !pl-2 !pr-1.5 ${isSelected ? "active" : ""}`}>
              <button
                type="button"
                className="flex items-center gap-2"
                aria-pressed={isSelected}
                aria-label={`${isSelected ? "Remove" : "Add"} ${name} ${isSelected ? "from" : "to"} this split`}
                onClick={() => toggle(name)}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#332a1a] text-xs font-semibold text-[#e3c98a]">
                  {name.slice(0, 1).toUpperCase()}
                </span>
                {name}
              </button>
              <button
                type="button"
                className="flex h-6 w-6 items-center justify-center rounded-full text-[#9c968c] transition hover:bg-[#2a2a30] hover:text-[#f5f1e8]"
                aria-label={`Remove ${name} from saved people`}
                title={`Remove ${name} from saved people`}
                onClick={() => props.onRemovePerson(name)}
              >
                ×
              </button>
            </span>
          );
        })}
        {!adding && (
          <button type="button" className="chip !py-1.5" onClick={() => setAdding(true)}>
            + Add
          </button>
        )}
      </div>
      {adding && (
        <div className="mt-2 flex gap-2">
          <input
            className="input !min-h-[2.75rem] flex-1"
            type="text"
            maxLength={40}
            placeholder="Name to save"
            aria-label="Name to save"
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                submitDraft();
              }
              if (event.key === "Escape") {
                setDraft("");
                setAdding(false);
              }
            }}
          />
          <button type="button" className="btn-secondary shrink-0 !min-h-[2.75rem]" onClick={submitDraft}>
            Save
          </button>
          <button
            type="button"
            className="btn-secondary shrink-0 !min-h-[2.75rem]"
            onClick={() => {
              setDraft("");
              setAdding(false);
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

export default function ExpenseApp() {
  const [mode, setMode] = useState<Mode>("loading");
  const [configured, setConfigured] = useState(true);
  const [authError, setAuthError] = useState("");
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [splits, setSplits] = useState<Split[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<View>("dashboard");

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view]);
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
  const [splitEnabled, setSplitEnabled] = useState(false);
  const [splitParticipantsText, setSplitParticipantsText] = useState("");
  const [splitPaidBy, setSplitPaidBy] = useState("me");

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
        const [expensesResponse, settingsResponse, splitsResponse] = await Promise.all([
          fetch("/api/expenses", { headers, cache: "no-store" }),
          fetch("/api/settings", { headers, cache: "no-store" }),
          fetch("/api/splits", { headers, cache: "no-store" }),
        ]);
        const expensesData = await expensesResponse.json().catch(() => ({}));
        const settingsData = await settingsResponse.json().catch(() => ({}));
        const splitsData = await splitsResponse.json().catch(() => ({}));
        if (!expensesResponse.ok) {
          throw new Error(expensesData.error || "Could not load expenses.");
        }
        if (!settingsResponse.ok) {
          throw new Error(settingsData.error || "Could not load settings.");
        }
        if (!splitsResponse.ok) {
          throw new Error(splitsData.error || "Could not load splits.");
        }
        setExpenses(sortExpenses(expensesData as Expense[]));
        setSettings({ ...DEFAULT_SETTINGS, ...(settingsData as Settings) });
        setSplits(sortSplits((splitsData.splits || []) as Split[]));
        setSettlements(sortSettlements((splitsData.settlements || []) as Settlement[]));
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
            setSplits([]);
            setSettlements([]);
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
    localStorage.setItem(DEMO_SPLITS_KEY, JSON.stringify(splits));
    localStorage.setItem(DEMO_SETTLEMENTS_KEY, JSON.stringify(settlements));
  }, [expenses, settings, splits, settlements, mode]);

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
  const balances = useMemo(
    () => computeBalances(splits, settlements),
    [splits, settlements],
  );
  const addSplitParticipants = useMemo(
    () => parseParticipants(splitParticipantsText),
    [splitParticipantsText],
  );
  const effectiveSplitPaidBy =
    splitPaidBy === "me" || addSplitParticipants.includes(splitPaidBy) ? splitPaidBy : "me";
  const expenseSplit = useSplitShares(Number(amount) || 0, addSplitParticipants);
  const addMyCustomShare = Number(expenseSplit.values[0]) || 0;
  const addCustomZeroShare =
    splitEnabled && expenseSplit.mode === "custom" && expenseSplit.ready && addMyCustomShare <= 0;
  const addSplitBlocked =
    splitEnabled && expenseSplit.mode === "custom" && (!expenseSplit.ready || addMyCustomShare <= 0);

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
      const savedSplits = localStorage.getItem(DEMO_SPLITS_KEY);
      const savedSettlements = localStorage.getItem(DEMO_SETTLEMENTS_KEY);
      setExpenses(savedExpenses ? sortExpenses(JSON.parse(savedExpenses) as Expense[]) : demoSeed());
      const parsedSettings = savedSettings
        ? (JSON.parse(savedSettings) as Settings)
        : null;
      setSettings(
        parsedSettings
          ? {
              ...DEFAULT_SETTINGS,
              ...parsedSettings,
              splitPeople: Array.isArray(parsedSettings.splitPeople)
                ? parsedSettings.splitPeople
                : ["Meera", "Arun"],
            }
          : { budget: 10000, currency: "₹", splitPeople: ["Meera", "Arun"] },
      );
      setSplits(
        savedSplits ? sortSplits(JSON.parse(savedSplits) as Split[]) : demoSeedSplits(),
      );
      setSettlements(
        savedSettlements
          ? sortSettlements(JSON.parse(savedSettlements) as Settlement[])
          : demoSeedSettlements(),
      );
    } catch {
      setExpenses(demoSeed());
      setSettings({ budget: 10000, currency: "₹", splitPeople: ["Meera", "Arun"] });
      setSplits(demoSeedSplits());
      setSettlements(demoSeedSettlements());
    }
    setMode("demo");
    setView("dashboard");
    toast("Demo mode: data stays in this browser only.");
  }

  async function signOut() {
    if (mode === "demo") {
      setMode("auth");
      setExpenses([]);
      setSplits([]);
      setSettlements([]);
      setSettings(DEFAULT_SETTINGS);
      return;
    }
    await supabaseRef.current?.auth.signOut();
    setSession(null);
    setUser(null);
    setExpenses([]);
    setSplits([]);
    setSettlements([]);
    setSettings(DEFAULT_SETTINGS);
    setMode("auth");
  }

  async function saveSettings(partial: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...partial }));
    if (mode === "demo") return;
    const saved = await apiFetch<Settings>("/api/settings", {
      method: "PUT",
      body: JSON.stringify(partial),
    });
    setSettings({ ...DEFAULT_SETTINGS, ...saved });
  }

  async function changeCurrency(nextCurrency: string) {
    try {
      await saveSettings({ currency: nextCurrency });
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not save currency.", "error");
    }
  }

  /** Auto-save participant names so they appear as one-tap chips next time. */
  async function rememberSplitPeople(names: string[]) {
    const merged = mergeSplitPeople(settings.splitPeople, names);
    if (merged.length === settings.splitPeople.length) return;
    try {
      await saveSettings({ splitPeople: merged });
    } catch {
      toast("Split saved, but the names could not be saved for next time.", "error");
    }
  }

  function addSavedPerson(name: string): boolean {
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 40 || trimmed.toLowerCase() === "me") {
      toast("Names must be 1-40 characters and not \"me\".", "error");
      return false;
    }
    if (settings.splitPeople.some((person) => person.toLowerCase() === trimmed.toLowerCase())) {
      toast(`${trimmed} is already saved.`);
      return true;
    }
    if (settings.splitPeople.length >= 50) {
      toast("Saved people is full (50 names). Remove one first.", "error");
      return false;
    }
    void saveSettings({ splitPeople: [...settings.splitPeople, trimmed] }).catch((error) =>
      toast(error instanceof Error ? error.message : "Could not save name.", "error"),
    );
    toast(`${trimmed} saved for next time.`);
    return true;
  }

  function removeSavedPerson(name: string) {
    void saveSettings({
      splitPeople: settings.splitPeople.filter((person) => person !== name),
    }).catch((error) =>
      toast(error instanceof Error ? error.message : "Could not remove name.", "error"),
    );
    toast(`${name} removed from saved people.`);
  }

  async function createSplitRecord(input: SplitInput): Promise<Split> {
    const saved: Split =
      mode === "demo"
        ? {
            id: crypto.randomUUID(),
            title: input.title,
            totalAmount: input.totalAmount,
            paidBy: input.paidBy,
            participants: input.participants,
            shares: input.shares ?? null,
            date: input.date,
            expenseId: input.expenseId || null,
            createdAt: new Date().toISOString(),
          }
        : await apiFetch<Split>("/api/splits", {
            method: "POST",
            body: JSON.stringify(input),
          });
    setSplits((current) => sortSplits([saved, ...current]));
    await rememberSplitPeople(saved.participants);
    return saved;
  }

  async function addSplit(input: SplitInput): Promise<boolean> {
    setBusy(true);
    try {
      await createSplitRecord(input);
      toast("Split added.");
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not add split.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function askDeleteSplit(split: Split) {
    setConfirm({
      title: "Delete split?",
      message: `${split.title} · ${formatMoney(split.totalAmount, currency)} will be removed and balances will change.`,
      confirmLabel: "Delete",
      action: async () => {
        if (mode !== "demo") {
          await apiFetch(`/api/splits/${encodeURIComponent(split.id)}`, {
            method: "DELETE",
          });
        }
        setSplits((current) => current.filter((item) => item.id !== split.id));
        toast("Split deleted.");
      },
    });
  }

  async function recordSettlement(input: SettlementInput): Promise<boolean> {
    setBusy(true);
    try {
      const saved: Settlement =
        mode === "demo"
          ? {
              id: crypto.randomUUID(),
              person: input.person,
              amount: input.amount,
              direction: input.direction,
              date: input.date,
              createdAt: new Date().toISOString(),
            }
          : await apiFetch<Settlement>("/api/settlements", {
              method: "POST",
              body: JSON.stringify(input),
            });
      setSettlements((current) => sortSettlements([saved, ...current]));
      toast("Settlement recorded.");
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not record settlement.", "error");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function askDeleteSettlement(settlement: Settlement) {
    setConfirm({
      title: "Delete settlement?",
      message: `${formatMoney(settlement.amount, currency)} ${
        settlement.direction === "received"
          ? `received from ${settlement.person}`
          : `paid to ${settlement.person}`
      } will be removed and balances will change.`,
      confirmLabel: "Delete",
      action: async () => {
        if (mode !== "demo") {
          await apiFetch(`/api/settlements/${encodeURIComponent(settlement.id)}`, {
            method: "DELETE",
          });
        }
        setSettlements((current) => current.filter((item) => item.id !== settlement.id));
        toast("Settlement deleted.");
      },
    });
  }

  async function addExpense(event: FormEvent) {
    event.preventDefault();
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !category || !date) {
      toast("Enter a valid amount, category, and date.", "error");
      return;
    }

    let splitInput: SplitInput | null = null;
    let myShare = parsedAmount;
    if (splitEnabled) {
      if (expenseSplit.mode === "custom" && !expenseSplit.ready) {
        toast("Custom shares must add up exactly to the total amount.", "error");
        return;
      }
      if (expenseSplit.mode === "custom" && addMyCustomShare <= 0) {
        toast(
          `Your share is ${formatMoney(0, currency)} — add it from the Splits tab instead.`,
          "error",
        );
        return;
      }
      const validated = validateSplitInput({
        title: description.trim() || categoryName(category),
        totalAmount: parsedAmount,
        paidBy: effectiveSplitPaidBy,
        participants: addSplitParticipants,
        shares:
          expenseSplit.mode === "custom"
            ? expenseSplit.values.map((value) => Number(value))
            : null,
        date,
      });
      if (!validated.ok) {
        toast(validated.error, "error");
        return;
      }
      splitInput = validated.value;
      // Only my share (equal or custom) counts as my spending.
      myShare =
        splitInput.shares?.[0] ??
        equalShares(splitInput.totalAmount, splitInput.participants.length + 1)[0];
    }

    const baseDescription = description.trim() || categoryName(category);
    const input: ExpenseInput = {
      id: crypto.randomUUID(),
      amount: myShare,
      category,
      date,
      description: splitInput ? `${baseDescription} (split)` : baseDescription,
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
      if (splitInput) {
        try {
          await createSplitRecord({ ...splitInput, expenseId: saved.id });
          setSplitEnabled(false);
          setSplitParticipantsText("");
          setSplitPaidBy("me");
          expenseSplit.reset();
          toast(
            `Expense added — your share is ${formatMoney(myShare, currency)}, split recorded.`,
          );
          setView("splits");
        } catch (error) {
          toast(
            `Expense saved, but the split could not be created: ${
              error instanceof Error ? error.message : "please add it from the Splits tab."
            }`,
            "error",
          );
          setView("splits");
        }
      } else {
        toast("Expense added.");
        setView("dashboard");
      }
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
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-[#d4b47a]/35 bg-[#2a2113] text-[1.65rem] font-semibold tracking-tight text-[#e3c98a] shadow-lg">
            ₹
          </div>
          <h1 className="font-display text-3xl font-semibold">Chilav Book</h1>
          <p className="mt-2 text-sm text-[#b8b2a7]">Opening your ledger…</p>
        </div>
      </main>
    );
  }

  if (mode === "auth") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[radial-gradient(circle_at_50%_-10%,rgba(212,180,122,0.16),transparent_55%)] px-5 py-10">
        <section className="card modal-in w-full max-w-md p-7 text-center sm:p-9">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl border border-[#d4b47a]/35 bg-[#2a2113] text-[1.65rem] font-semibold tracking-tight text-[#e3c98a] shadow-lg">
            ₹
          </div>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Chilav Book</h1>
          <p className="mt-3 text-[#b8b2a7]">Track your expenses. Own your finances.</p>

          {!configured && (
            <div className="mt-6 rounded-2xl border border-[#5a4630] bg-[#38271a] p-4 text-left text-sm text-[#f0c08a]">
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
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#2a2a30] bg-white font-bold text-[#4285f4]">
              G
            </span>
            Continue with Google
          </button>
          <button type="button" onClick={startDemo} className="btn-primary btn-gold mt-3 w-full py-3.5">
            Try demo
          </button>
          {authError && <p className="mt-4 text-sm text-[#f08a80]">{authError}</p>}
          <p className="mt-6 text-xs leading-5 text-[#a39d92]">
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
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[264px] border-r border-[#2a2a30] bg-[#141416] p-5 lg:flex lg:flex-col">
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
          <div className="rounded-2xl border border-[#2a2a30] bg-[#141416] p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-[#b8b2a7]">Monthly budget</span>
              <strong className="amount">
                {settings.budget ? formatMoney(settings.budget, currency) : "Not set"}
              </strong>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#232328]">
              <div
                className={`h-full rounded-full transition-all ${
                  budgetPct > 90
                    ? "bg-[#e0655c]"
                    : budgetPct > 70
                      ? "bg-[#eda45c]"
                      : "bg-gradient-to-r from-[#d4b47a] to-[#5fc98e]"
                }`}
                style={{ width: `${Math.min(budgetPct, 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[#b8b2a7]">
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

      <header className="sticky top-0 z-20 border-b border-[#2a2a30] bg-[#0e0e10]/95 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-4 sm:px-6 lg:px-8">
          <div className="lg:hidden">
            <Brand compact />
          </div>
          <div className="hidden min-w-0 flex-1 lg:block">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{pageTitle}</h1>
            <p className="text-sm text-[#b8b2a7]">{headerDate}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {mode === "demo" && (
              <span className="hidden rounded-full border border-[#4a4232] bg-[#332a1a] px-3 py-1.5 text-xs font-semibold text-[#e3c98a] sm:inline-flex">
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
          <p className="text-xs text-[#b8b2a7]">{headerDate}</p>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 pb-32 sm:px-6 lg:px-10 lg:py-9 lg:pb-12">
        {loadError && (
          <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-[#5c322e] bg-[#3a1f1d] p-4 text-sm text-[#f5a49c] sm:flex-row sm:items-center sm:justify-between">
            <span>{loadError}</span>
            {session && (
              <button type="button" className="btn-secondary shrink-0" onClick={() => loadData(session)}>
                Retry
              </button>
            )}
          </div>
        )}

        {loadingData ? (
          <div className="card p-10 text-center text-[#b8b2a7]">Loading your expenses…</div>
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
              <h2 className="text-[1.65rem] font-semibold tracking-tight">Add New Expense</h2>
              <p className="mt-1 text-sm text-[#b8b2a7]">Small entries, clear month.</p>
              <form onSubmit={addExpense} className="mt-7 space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor="amount">Amount</label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#b8b2a7]">{currency}</span>
                      <input
                        id="amount"
                        className="input !pl-9 amount text-lg"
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
                  <span className="label">Category</span>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                    {CATEGORIES.map((item) => (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setCategory(item)}
                        className={`chip ${category === item ? "active" : ""}`}
                        aria-pressed={category === item}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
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
                <label className="flex min-h-[3.5rem] cursor-pointer items-center gap-3 rounded-2xl border border-[#2a2a30] bg-[#141416] p-4 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={recurring}
                    onChange={(event) => setRecurring(event.target.checked)}
                    className="h-5 w-5 shrink-0 accent-[#d4b47a]"
                  />
                  Recurring monthly expense
                </label>
                <div className="rounded-2xl border border-[#2a2a30] bg-[#141416] p-4">
                  <label className="flex cursor-pointer items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={splitEnabled}
                      onChange={(event) => setSplitEnabled(event.target.checked)}
                      className="h-5 w-5 shrink-0 accent-[#d4b47a]"
                    />
                    🤝 Split this expense
                  </label>
                  {splitEnabled && (
                    <div className="mt-4 space-y-4">
                      <div>
                        <label className="label" htmlFor="split-participants">
                          Split with (comma-separated names)
                        </label>
                        <input
                          id="split-participants"
                          className="input"
                          type="text"
                          placeholder="Meera, Arun"
                          value={splitParticipantsText}
                          onChange={(event) => setSplitParticipantsText(event.target.value)}
                        />
                      </div>
                      <SavedPeoplePicker
                        savedPeople={settings.splitPeople}
                        participantsText={splitParticipantsText}
                        onParticipantsTextChange={setSplitParticipantsText}
                        onAddPerson={addSavedPerson}
                        onRemovePerson={removeSavedPerson}
                      />
                      <div>
                        <label className="label" htmlFor="split-paid-by">Paid by</label>
                        <select
                          id="split-paid-by"
                          className="input"
                          value={effectiveSplitPaidBy}
                          onChange={(event) => setSplitPaidBy(event.target.value)}
                        >
                          <option value="me">Me</option>
                          {addSplitParticipants.map((name) => (
                            <option key={name} value={name}>{name}</option>
                          ))}
                        </select>
                      </div>
                      <SplitModeToggle mode={expenseSplit.mode} onSwitch={expenseSplit.switchMode} />
                      {expenseSplit.mode === "custom" && (
                        <CustomShareRows
                          people={expenseSplit.people}
                          values={expenseSplit.values}
                          currency={currency}
                          totalAmount={Number(amount) || 0}
                          remainingPaise={expenseSplit.remainingPaise}
                          onChange={expenseSplit.setShare}
                        />
                      )}
                      {addCustomZeroShare ? (
                        <p className="text-sm font-medium text-[#eda45c]">
                          Your share is {formatMoney(0, currency)} — add it from the Splits
                          tab instead.
                        </p>
                      ) : (
                        <p className="text-sm leading-6 text-[#b8b2a7]">
                          {addSplitParticipants.length && Number(amount) > 0
                            ? expenseSplit.mode === "custom"
                              ? `Split by custom amounts between you and ${addSplitParticipants.join(", ")}. Only your share (${formatMoney(
                                  addMyCustomShare,
                                  currency,
                                )}) counts as your spending.`
                              : `Split equally between you and ${addSplitParticipants.join(", ")}. Only your share (${formatMoney(
                                  equalShares(Number(amount), addSplitParticipants.length + 1)[0],
                                  currency,
                                )}) counts as your spending.`
                            : "Enter the total amount and names — only your share counts as your spending."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  className="btn-primary w-full py-3.5"
                  disabled={busy || addSplitBlocked}
                >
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
                <h2 className="text-[1.65rem] font-semibold tracking-tight">Expense History</h2>
                <p className="mt-1 text-sm text-[#b8b2a7]">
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
            <div className="mt-5 divide-y divide-[#232328]">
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
                <span className="text-sm text-[#b8b2a7]">Page {safePage} of {totalPages}</span>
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
        ) : view === "splits" ? (
          <SplitsView
            splits={splits}
            settlements={settlements}
            balances={balances}
            currency={currency}
            busy={busy}
            onAddSplit={addSplit}
            onDeleteSplit={askDeleteSplit}
            onRecordSettlement={recordSettlement}
            onDeleteSettlement={askDeleteSettlement}
            savedPeople={settings.splitPeople}
            onAddSavedPerson={addSavedPerson}
            onRemoveSavedPerson={removeSavedPerson}
          />
        ) : (
          <div className="space-y-5">
            <section className="card p-5 sm:p-7">
              <h2 className="text-[1.65rem] font-semibold tracking-tight">Monthly Comparison</h2>
              <p className="mb-6 mt-1 text-sm text-[#b8b2a7]">Last six months at a glance.</p>
              <MonthlyBars expenses={expenses} currency={currency} />
            </section>
            <div className="grid items-start gap-5 xl:grid-cols-2">
              <section className="card h-fit p-5 sm:p-7">
                <h2 className="mb-6 text-[1.65rem] font-semibold tracking-tight">Category Breakdown</h2>
                <CategoryBars totals={monthCategoryTotals} currency={currency} />
              </section>
              <section className="card h-fit p-5 sm:p-7">
                <h2 className="mb-6 text-[1.65rem] font-semibold tracking-tight">Daily Spending Heatmap</h2>
                <Heatmap expenses={expenses} currency={currency} />
              </section>
            </div>
          </div>
        )}
      </main>

      <nav className="fixed inset-x-3 bottom-3 z-30 mx-auto grid max-w-md grid-cols-5 rounded-full border border-[#2f2f35] bg-[#1c1c1f]/95 p-1.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl lg:hidden" aria-label="Mobile navigation">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setView(item.id)}
            className={`flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1.5 text-[11px] font-medium ${
              view === item.id ? "bg-[#d4b47a] text-[#211806]" : "text-[#b8b2a7]"
            }`}
          >
            <Icon path={item.icon} className="h-5 w-5" />
            {item.short}
          </button>
        ))}
      </nav>

      {settingsOpen && (
        <Modal title="Settings" onClose={() => setSettingsOpen(false)}>
          <form onSubmit={submitSettings} className="space-y-5">
            <div>
              <label className="label" htmlFor="budget">Monthly Budget</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#b8b2a7]">{currencyDraft}</span>
                <input
                  id="budget"
                  className="input !pl-9 amount"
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
            <div className="rounded-2xl border border-[#2a2a30] bg-[#141416] p-4">
              <h3 className="font-semibold">Data Management</h3>
              <p className="mt-1 text-sm text-[#b8b2a7]">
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
                  className="btn-secondary !border-[#5c322e] !text-[#f08a80] hover:!bg-[#3a1f1d]"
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
                  className="input amount"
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
              <span className="label">Category</span>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
                {CATEGORIES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setEditing({ ...editing, category: item })}
                    className={`chip ${editing.category === item ? "active" : ""}`}
                    aria-pressed={editing.category === item}
                  >
                    {item}
                  </button>
                ))}
              </div>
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
            <label className="flex min-h-[3.5rem] cursor-pointer items-center gap-3 rounded-2xl border border-[#2a2a30] bg-[#141416] p-4 text-sm font-medium">
              <input
                type="checkbox"
                checked={editing.recurring}
                onChange={(event) =>
                  setEditing({ ...editing, recurring: event.target.checked })
                }
                className="h-5 w-5 shrink-0 accent-[#d4b47a]"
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
          <p className="leading-6 text-[#d6d0c4]">{confirm.message}</p>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary !bg-[#b03a34] !text-white hover:!bg-[#c0453e]"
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

function SplitsView(props: {
  splits: Split[];
  settlements: Settlement[];
  balances: PersonBalance[];
  currency: string;
  busy: boolean;
  onAddSplit: (input: SplitInput) => Promise<boolean>;
  onDeleteSplit: (split: Split) => void;
  onRecordSettlement: (input: SettlementInput) => Promise<boolean>;
  onDeleteSettlement: (settlement: Settlement) => void;
  savedPeople: string[];
  onAddSavedPerson: (name: string) => boolean;
  onRemoveSavedPerson: (name: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState("");
  const [splitDate, setSplitDate] = useState(todayISO());
  const [participantsText, setParticipantsText] = useState("");
  const [paidBy, setPaidBy] = useState("me");
  const [formError, setFormError] = useState("");
  const [settling, setSettling] = useState<PersonBalance | null>(null);
  const [settleAmount, setSettleAmount] = useState("");
  const [settleDate, setSettleDate] = useState(todayISO());
  const [settleError, setSettleError] = useState("");

  const participants = useMemo(
    () => parseParticipants(participantsText),
    [participantsText],
  );
  const effectivePaidBy =
    paidBy === "me" || participants.includes(paidBy) ? paidBy : "me";
  const totalAmount = Number(total) || 0;
  const splitSharesState = useSplitShares(totalAmount, participants);
  const splitMode = splitSharesState.mode;
  const people = splitSharesState.people;
  const customValues = splitSharesState.values;
  const remainingPaise = splitSharesState.remainingPaise;
  const customReady = splitSharesState.ready;
  const switchSplitMode = splitSharesState.switchMode;
  const setCustomShare = splitSharesState.setShare;

  const owedToMe = props.balances
    .filter((balance) => balance.net > 0)
    .reduce((sum, balance) => sum + balance.net, 0);
  const iOwe = props.balances
    .filter((balance) => balance.net < 0)
    .reduce((sum, balance) => sum - balance.net, 0);
  const net = owedToMe - iOwe;

  async function submitSplit(event: FormEvent) {
    event.preventDefault();
    const validated = validateSplitInput({
      title,
      totalAmount: Number(total),
      paidBy: effectivePaidBy,
      participants,
      shares:
        splitMode === "custom" ? customValues.map((value) => Number(value)) : null,
      date: splitDate,
    });
    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }
    setFormError("");
    if (await props.onAddSplit(validated.value)) {
      setTitle("");
      setTotal("");
      setParticipantsText("");
      setPaidBy("me");
      splitSharesState.reset();
      setSplitDate(todayISO());
    }
  }

  function openSettle(balance: PersonBalance) {
    setSettling(balance);
    setSettleAmount(String(Math.abs(balance.net)));
    setSettleDate(todayISO());
    setSettleError("");
  }

  async function submitSettle(event: FormEvent) {
    event.preventDefault();
    if (!settling) return;
    const validated = validateSettlementInput({
      person: settling.person,
      amount: Number(settleAmount),
      direction: settling.net > 0 ? "received" : "paid",
      date: settleDate,
    });
    if (!validated.ok) {
      setSettleError(validated.error);
      return;
    }
    if (await props.onRecordSettlement(validated.value)) {
      setSettling(null);
    }
  }

  const summary = [
    {
      label: "You are owed",
      value: formatMoney(owedToMe, props.currency),
      note: "From friends",
      cardClass: "border-[#2c4a38] bg-[#14291c]",
      labelClass: "text-[#6fce9f]",
      valueClass: "text-[#8fe0b4]",
    },
    {
      label: "You owe",
      value: formatMoney(iOwe, props.currency),
      note: "To friends",
      cardClass: "border-[#5c322e] bg-[#2e1a18]",
      labelClass: "text-[#f08a80]",
      valueClass: "text-[#f5a49c]",
    },
    {
      label: "Net balance",
      value: `${net < 0 ? "−" : ""}${formatMoney(Math.abs(net), props.currency)}`,
      note: net > 0 ? "In your favour" : net < 0 ? "You are behind" : "All settled",
      cardClass: "border-[#d4b47a]/35 bg-[linear-gradient(135deg,#2e2413,#1c1710)] text-[#f5f1e8]",
      labelClass: "text-[#cbb98f]",
      valueClass: "text-[#f5f1e8]",
    },
  ];

  return (
    <div className="space-y-5">
      <section className="grid gap-4 sm:grid-cols-3">
        {summary.map((stat) => (
          <article
            key={stat.label}
            className={`rounded-[1.5rem] border p-5 shadow-[0_1px_2px_rgba(0,0,0,0.35)] ${stat.cardClass}`}
          >
            <p className={`text-xs font-semibold uppercase tracking-[0.16em] ${stat.labelClass}`}>
              {stat.label}
            </p>
            <p className={`amount mt-3 truncate text-3xl font-semibold tracking-tight ${stat.valueClass}`}>
              {stat.value}
            </p>
            <p className="mt-2 text-sm opacity-70">{stat.note}</p>
          </article>
        ))}
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <section className="card h-fit p-5 sm:p-7">
          <h2 className="text-[1.65rem] font-semibold tracking-tight">🤝 Who Owes Whom</h2>
          <p className="mt-1 text-sm text-[#b8b2a7]">Equal or custom splits, netted per person.</p>
          <div className="mt-4 divide-y divide-[#232328]">
            {props.balances.length ? (
              props.balances.map((balance) => (
                <article key={balance.person} className="flex items-center gap-3 py-4 sm:gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#332a1a] font-semibold text-[#e3c98a]">
                    {balance.person.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{balance.person}</p>
                    <p className={`mt-0.5 text-sm ${balance.net > 0 ? "text-[#6fce9f]" : "text-[#f08a80]"}`}>
                      {balance.net > 0
                        ? `Owes you ${formatMoney(balance.net, props.currency)}`
                        : `You owe ${formatMoney(Math.abs(balance.net), props.currency)}`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary shrink-0 !min-h-[2.75rem] !rounded-full !px-4 text-sm"
                    onClick={() => openSettle(balance)}
                  >
                    Settle
                  </button>
                </article>
              ))
            ) : (
              <div className="py-10 text-center">
                <p className="text-xl font-semibold tracking-tight">All settled 🎉</p>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#b8b2a7]">
                  Nobody owes anybody. Add a split and balances will show up here.
                </p>
              </div>
            )}
          </div>

          {props.settlements.length > 0 && (
            <>
              <h3 className="mt-6 text-xl font-semibold tracking-tight">Settlements</h3>
              <div className="mt-2 divide-y divide-[#232328]">
                {props.settlements.map((settlement) => (
                  <article key={settlement.id} className="flex items-center gap-3 py-3.5 sm:gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#222227] text-base">
                      {settlement.direction === "received" ? "⬇️" : "⬆️"}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">
                        {settlement.direction === "received"
                          ? `${settlement.person} paid you`
                          : `You paid ${settlement.person}`}
                      </p>
                      <p className="mt-0.5 text-sm text-[#b8b2a7]">{formatDate(settlement.date)}</p>
                    </div>
                    <strong className="shrink-0 amount font-medium">
                      {formatMoney(settlement.amount, props.currency)}
                    </strong>
                    <button
                      type="button"
                      onClick={() => props.onDeleteSettlement(settlement)}
                      className="icon-btn danger shrink-0"
                      aria-label={`Delete settlement with ${settlement.person}`}
                      title="Delete"
                    >
                      <Icon path="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" className="h-4 w-4" />
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>

        <section className="card h-fit p-5 sm:p-7">
          <h2 className="text-[1.65rem] font-semibold tracking-tight">Add a Split</h2>
          <p className="mt-1 text-sm text-[#b8b2a7]">Split equally or by custom amounts, including you.</p>
          <form onSubmit={submitSplit} className="mt-6 space-y-5">
            <div>
              <label className="label" htmlFor="new-split-title">Title</label>
              <input
                id="new-split-title"
                className="input"
                type="text"
                maxLength={120}
                placeholder="Dinner, cab, tickets…"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
              <div>
                <label className="label" htmlFor="new-split-total">Total amount</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#b8b2a7]">{props.currency}</span>
                  <input
                    id="new-split-total"
                    className="input !pl-9 amount text-lg"
                    type="number"
                    min="0.01"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0"
                    value={total}
                    onChange={(event) => setTotal(event.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="new-split-date">Date</label>
                <input
                  id="new-split-date"
                  className="input min-w-0"
                  type="date"
                  value={splitDate}
                  onChange={(event) => setSplitDate(event.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="new-split-participants">
                Split with (comma-separated names)
              </label>
              <input
                id="new-split-participants"
                className="input"
                type="text"
                placeholder="Meera, Arun"
                value={participantsText}
                onChange={(event) => setParticipantsText(event.target.value)}
              />
            </div>
            <SavedPeoplePicker
              savedPeople={props.savedPeople}
              participantsText={participantsText}
              onParticipantsTextChange={setParticipantsText}
              onAddPerson={props.onAddSavedPerson}
              onRemovePerson={props.onRemoveSavedPerson}
            />
            <div>
              <label className="label" htmlFor="new-split-paid-by">Paid by</label>
              <select
                id="new-split-paid-by"
                className="input"
                value={effectivePaidBy}
                onChange={(event) => setPaidBy(event.target.value)}
              >
                <option value="me">Me</option>
                {participants.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
            <SplitModeToggle mode={splitMode} onSwitch={switchSplitMode} />
            {splitMode === "equal" && participants.length > 0 && totalAmount > 0 && (
              <p className="text-sm leading-6 text-[#b8b2a7]">
                Each person&apos;s share:{" "}
                {formatMoney(
                  equalShares(totalAmount, participants.length + 1)[0],
                  props.currency,
                )}
              </p>
            )}
            {splitMode === "custom" && (
              <CustomShareRows
                people={people}
                values={customValues}
                currency={props.currency}
                totalAmount={totalAmount}
                remainingPaise={remainingPaise}
                onChange={setCustomShare}
              />
            )}
            {formError && <p className="text-sm text-[#f08a80]">{formError}</p>}
            <button
              type="submit"
              className="btn-primary w-full py-3.5"
              disabled={props.busy || (splitMode === "custom" && !customReady)}
            >
              {props.busy ? "Adding…" : "Add Split"}
            </button>
          </form>
        </section>
      </div>

      <section className="card p-5 sm:p-7">
        <h2 className="text-[1.65rem] font-semibold tracking-tight">Split History</h2>
        <p className="mt-1 text-sm text-[#b8b2a7]">
          {props.splits.length} split{props.splits.length === 1 ? "" : "s"} recorded
        </p>
        <div className="mt-4 divide-y divide-[#232328]">
          {props.splits.length ? (
            props.splits.map((split) => {
              const isCustom =
                Array.isArray(split.shares) &&
                split.shares.length === split.participants.length + 1;
              const share = equalShares(split.totalAmount, split.participants.length + 1)[0];
              const breakdown = isCustom
                ? ["You", ...split.participants]
                    .map(
                      (person, index) =>
                        `${person} ${formatMoney(split.shares![index], props.currency)}`,
                    )
                    .join(" · ")
                : `${formatMoney(share, props.currency)} each`;
              return (
                <article key={split.id} className="flex items-center gap-3 py-4 sm:gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#332a1a] text-lg">
                    🤝
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-medium">
                      <span className="truncate">{split.title}</span>
                      {isCustom && (
                        <span className="shrink-0 rounded-full border border-[#4a4232] bg-[#332a1a] px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-[#e3c98a]">
                          Custom
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-[#b8b2a7]">
                      {formatDate(split.date)} · Paid by{" "}
                      {split.paidBy === "me" ? "you" : split.paidBy} · With{" "}
                      {split.participants.join(", ")} · {breakdown}
                    </p>
                  </div>
                  <strong className="shrink-0 amount font-medium">
                    {formatMoney(split.totalAmount, props.currency)}
                  </strong>
                  <button
                    type="button"
                    onClick={() => props.onDeleteSplit(split)}
                    className="icon-btn danger shrink-0"
                    aria-label={`Delete split ${split.title}`}
                    title="Delete"
                  >
                    <Icon path="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" className="h-4 w-4" />
                  </button>
                </article>
              );
            })
          ) : (
            <div className="py-10 text-center">
              <p className="text-xl font-semibold tracking-tight">No splits yet</p>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#b8b2a7]">
                Add your first split above, or tick “Split this expense” while adding an
                expense.
              </p>
            </div>
          )}
        </div>
      </section>

      {settling && (
        <Modal title={`Settle with ${settling.person}`} onClose={() => setSettling(null)}>
          <form onSubmit={submitSettle} className="space-y-5">
            <p className="leading-6 text-[#d6d0c4]">
              {settling.net > 0
                ? `${settling.person} owes you ${formatMoney(settling.net, props.currency)}. Record what they paid you.`
                : `You owe ${settling.person} ${formatMoney(Math.abs(settling.net), props.currency)}. Record what you paid them.`}
            </p>
            <div>
              <label className="label" htmlFor="settle-amount">Amount</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#b8b2a7]">{props.currency}</span>
                <input
                  id="settle-amount"
                  className="input !pl-9 amount text-lg"
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  value={settleAmount}
                  onChange={(event) => setSettleAmount(event.target.value)}
                  required
                />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="settle-date">Date</label>
              <input
                id="settle-date"
                className="input"
                type="date"
                value={settleDate}
                onChange={(event) => setSettleDate(event.target.value)}
                required
              />
            </div>
            {settleError && <p className="text-sm text-[#f08a80]">{settleError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setSettling(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={props.busy}>
                {props.busy ? "Saving…" : "Record Settlement"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#d4b47a]/35 bg-[#2a2113] text-xl font-semibold tracking-tight text-[#e3c98a]">
        ₹
      </div>
      {!compact && (
        <div>
          <p className="font-display text-[1.35rem] font-semibold leading-none">Chilav Book</p>
          <p className="mt-1 text-xs uppercase tracking-[0.18em] text-[#a39d92]">Personal ledger</p>
        </div>
      )}
      {compact && <p className="font-display text-[1.35rem] font-semibold tracking-tight">Chilav Book</p>}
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
    <div className="flex items-center gap-3 rounded-2xl border border-[#2a2a30] bg-[#141416] p-3">
      {avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatarUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
      ) : (
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#332a1a] font-semibold text-[#e3c98a]">
          {name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{name}</p>
        <p className="break-words text-xs leading-snug text-[#b8b2a7]">{email}</p>
      </div>
      <button
        type="button"
        onClick={onSignOut}
        className="icon-btn"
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
              ? "border-[#5c322e] bg-[#3a1f1d] text-[#f5a49c]"
              : "border-[#5a4630] bg-[#38271a] text-[#f0c08a]"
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

      <section className="overflow-hidden rounded-[1.75rem] border border-[#d4b47a]/25 bg-[linear-gradient(135deg,#2e2413_0%,#201a10_52%,#171512_100%)] p-6 text-[#f5f1e8] shadow-[0_24px_48px_-20px_rgba(0,0,0,0.8)] sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#cbb98f]">
              Spent this month
            </p>
            <p className="amount font-display mt-2 text-5xl font-medium tracking-tight sm:text-6xl">
              {formatMoney(props.monthTotal, props.currency)}
            </p>
          </div>
          <button
            type="button"
            onClick={props.onAdd}
            className="btn-primary btn-gold shrink-0 !rounded-full"
          >
            <Icon path="M12 5v14M5 12h14" className="h-5 w-5" />
            Add expense
          </button>
        </div>
        {props.budget > 0 && (
          <div className="mt-6">
            <div className="h-2 overflow-hidden rounded-full bg-white/12">
              <div
                className={`h-full rounded-full transition-all ${
                  props.budgetPct > 100
                    ? "bg-[#f08a80]"
                    : props.budgetPct > 80
                      ? "bg-[#eda45c]"
                      : "bg-[#d4b47a]"
                }`}
                style={{ width: `${Math.min(props.budgetPct, 100)}%` }}
              />
            </div>
            <p className="mt-2 text-sm text-[#d6d0c4]">
              {props.budgetPct.toFixed(0)}% of {formatMoney(props.budget, props.currency)}{" "}
              budget
              {props.budgetPct <= 100
                ? ` · ${formatMoney(props.budget - props.monthTotal, props.currency)} left`
                : ""}
            </p>
          </div>
        )}
        <dl className="mt-7 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
          {stats.slice(1).map((stat) => (
            <div key={stat.label} className="min-w-0">
              <dt className="truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a39d92]">
                {stat.label}
              </dt>
              <dd className="amount mt-1.5 truncate text-lg font-semibold sm:text-2xl">
                {stat.value}
              </dd>
              <dd className="mt-0.5 truncate text-xs text-[#a39d92] sm:text-sm">{stat.note}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        <section className="card p-5 sm:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[1.65rem] font-semibold tracking-tight">Spending Trend</h2>
              <p className="mt-1 text-sm text-[#b8b2a7]">Daily totals, ending today.</p>
            </div>
            <div className="segmented" role="group" aria-label="Trend range">
              {[7, 30, 90].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => props.setTrendDays(days)}
                  className={props.trendDays === days ? "active" : ""}
                  aria-pressed={props.trendDays === days}
                >
                  {days}D
                </button>
              ))}
            </div>
          </div>
          <TrendChart expenses={props.expenses} days={props.trendDays} currency={props.currency} />
        </section>

        <section className="card p-5 sm:p-7">
          <h2 className="mb-5 text-[1.65rem] font-semibold tracking-tight">By Category</h2>
          <DonutChart totals={props.monthCategoryTotals} currency={props.currency} />
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        <section className="card p-5 sm:p-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-[1.65rem] font-semibold tracking-tight">Recent Expenses</h2>
            <button type="button" onClick={props.onViewAll} className="text-sm font-semibold text-[#d4b47a] hover:text-[#e3c98a]">
              View All →
            </button>
          </div>
          <div className="divide-y divide-[#232328]">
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
      <h2 className="text-[1.65rem] font-semibold tracking-tight">Today&apos;s Summary</h2>
      <div className="mt-6 space-y-4">
        <SummaryRow label="Spent today" value={formatMoney(todayTotal, currency)} />
        <SummaryRow label="Transactions" value={String(todayExpenses.length)} />
        <SummaryRow label="Top category" value={top ? top.category : "—"} />
      </div>
      <div className="mt-6 rounded-2xl border border-[#4a4232] bg-[#262019] p-4 text-sm leading-6 text-[#e8dcc0]">
        {todayExpenses.length
          ? "Logged for today. Future-you says thanks."
          : "Nothing logged today yet. Even a ₹20 chai counts."}
      </div>
    </section>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#232328] pb-4 last:border-0 last:pb-0">
      <span className="text-sm text-[#b8b2a7]">{label}</span>
      <strong className="truncate text-right amount font-medium">{value}</strong>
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
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#332a1a] text-lg">
        {categoryEmoji(expense.category)}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {expense.description || categoryName(expense.category)}
          {expense.recurring && (
            <span className="ml-2 rounded-full bg-[#332a1a] px-2 py-0.5 text-[11px] font-semibold text-[#e3c98a]">
              ↻ Monthly
            </span>
          )}
        </p>
        <p className="mt-0.5 truncate text-sm text-[#b8b2a7]">
          {categoryName(expense.category)} · {formatDate(expense.date)}
          {expense.payment ? ` · ${expense.payment}` : ""}
        </p>
      </div>
      <strong className="shrink-0 amount font-medium">{formatMoney(expense.amount, currency)}</strong>
      <div className="flex shrink-0 gap-1">
        <button
          type="button"
          onClick={() => onEdit(expense)}
          className="icon-btn"
          aria-label={`Edit ${expense.description}`}
          title="Edit"
        >
          <Icon path="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4Z" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onDelete(expense)}
          className="rounded-xl p-2 text-[#b8b2a7] transition hover:bg-[#3a1f1d] hover:text-[#f08a80]"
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
      <p className="text-xl font-semibold tracking-tight">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#b8b2a7]">{message}</p>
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="card modal-in max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-[1.75rem] p-5 sm:p-7">
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 className="text-[1.65rem] font-semibold tracking-tight">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn text-2xl leading-none"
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
    <div className="pointer-events-none fixed bottom-28 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast-in w-full rounded-2xl border px-4 py-3 text-center text-sm font-medium shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7)] ${
            toast.type === "error"
              ? "border-[#f08a80]/40 bg-[#222227] text-[#f5a49c]"
              : "border-[#6fce9f]/40 bg-[#222227] text-[#8fe0b4]"
          }`}
          role="status"
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}
