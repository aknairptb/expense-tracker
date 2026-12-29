export const CATEGORIES = [
  "🍔 Food & Dining",
  "🚗 Transport",
  "🛒 Groceries",
  "🎬 Entertainment",
  "💊 Health",
  "🛍️ Shopping",
  "📱 Subscriptions",
  "🏠 Housing",
  "📚 Education",
  "✈️ Travel",
  "💡 Utilities",
  "📦 Other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_COLORS: Record<string, string> = {
  "🍔 Food & Dining": "#4caf89",
  "🚗 Transport": "#6b9fd4",
  "🛒 Groceries": "#c9a96e",
  "🎬 Entertainment": "#a585d8",
  "💊 Health": "#e06060",
  "🛍️ Shopping": "#d47ea8",
  "📱 Subscriptions": "#5ab8c4",
  "🏠 Housing": "#d4885a",
  "📚 Education": "#d4b47a",
  "✈️ Travel": "#7fb3d5",
  "💡 Utilities": "#b39ddb",
  "📦 Other": "#8a877f",
};

export const PAYMENT_METHODS = ["📱 UPI", "💳 Card", "💵 Cash", "🏦 Transfer"] as const;
export const CURRENCIES = ["₹", "$", "€", "£"] as const;

export interface Expense {
  id: string;
  amount: number;
  category: string;
  date: string; // YYYY-MM-DD
  description: string;
  payment: string;
  recurring: boolean;
  createdAt: string;
}

export interface ExpenseInput {
  id?: string;
  amount: number;
  category: string;
  date: string;
  description?: string;
  payment?: string;
  recurring?: boolean;
  createdAt?: string;
}

export interface Settings {
  budget: number;
  currency: string;
}

export const DEFAULT_SETTINGS: Settings = { budget: 0, currency: "₹" };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateExpenseInput(
  input: unknown,
  options: { requireId?: boolean; partial?: boolean } = {},
): { ok: true; value: ExpenseInput } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Expected a JSON object." };
  }
  const raw = input as Record<string, unknown>;

  const amount = Number(raw.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 99_999_999.99) {
    return { ok: false, error: "Amount must be greater than 0." };
  }

  const category = typeof raw.category === "string" ? raw.category.trim() : "";
  if (!(CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, error: "Choose a valid category." };
  }

  if (!isValidDateString(raw.date)) {
    return { ok: false, error: "Date must be a valid YYYY-MM-DD date." };
  }

  const description =
    typeof raw.description === "string" && raw.description.trim()
      ? raw.description.trim().slice(0, 200)
      : category;

  const payment =
    typeof raw.payment === "string" && raw.payment.trim() ? raw.payment.trim() : "📱 UPI";
  if (!(PAYMENT_METHODS as readonly string[]).includes(payment)) {
    return { ok: false, error: "Choose a valid payment method." };
  }

  let id: string | undefined;
  if (raw.id !== undefined && raw.id !== null && raw.id !== "") {
    if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) {
      return { ok: false, error: "Invalid expense id." };
    }
    id = raw.id;
  } else if (options.requireId) {
    return { ok: false, error: "Expense id is required." };
  }

  const createdAt =
    typeof raw.createdAt === "string" && !Number.isNaN(Date.parse(raw.createdAt))
      ? new Date(raw.createdAt).toISOString()
      : new Date().toISOString();

  return {
    ok: true,
    value: {
      id,
      amount: Math.round(amount * 100) / 100,
      category,
      date: raw.date,
      description,
      payment,
      recurring: raw.recurring === true || raw.recurring === 1 || raw.recurring === "true",
      createdAt,
    },
  };
}

export function validateSettingsInput(
  input: unknown,
): { ok: true; value: Partial<Settings> } | { ok: false; error: string } {
  if (!input || typeof input !== "object") {
    return { ok: false, error: "Expected a JSON object." };
  }
  const raw = input as Record<string, unknown>;
  const value: Partial<Settings> = {};

  if (raw.budget !== undefined) {
    const budget = Number(raw.budget);
    if (!Number.isFinite(budget) || budget < 0 || budget > 99_999_999.99) {
      return { ok: false, error: "Budget must be 0 or more." };
    }
    value.budget = Math.round(budget * 100) / 100;
  }

  if (raw.currency !== undefined) {
    if (
      typeof raw.currency !== "string" ||
      !(CURRENCIES as readonly string[]).includes(raw.currency)
    ) {
      return { ok: false, error: "Choose a valid currency." };
    }
    value.currency = raw.currency;
  }

  if (value.budget === undefined && value.currency === undefined) {
    return { ok: false, error: "Nothing to update." };
  }
  return { ok: true, value };
}

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return toISODate(new Date(year, month - 1, day + days));
}

export function formatMoney(amount: number, currency = "₹"): string {
  return `${currency}${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDate(isoDate: string): string {
  if (!isValidDateString(isoDate)) return isoDate;
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function categoryName(category: string): string {
  return category.split(" ").slice(1).join(" ") || category;
}

export function categoryEmoji(category: string): string {
  return category.split(" ")[0] || "📦";
}

export function sumExpenses(expenses: Expense[]): number {
  return expenses.reduce((total, expense) => total + Number(expense.amount || 0), 0);
}

export function expensesForMonth(expenses: Expense[], reference = new Date()): Expense[] {
  const prefix = `${reference.getFullYear()}-${String(reference.getMonth() + 1).padStart(2, "0")}-`;
  return expenses.filter((expense) => expense.date.startsWith(prefix));
}

export function categoryTotals(expenses: Expense[]): Array<{ category: string; amount: number }> {
  const totals = new Map<string, number>();
  for (const expense of expenses) {
    totals.set(expense.category, (totals.get(expense.category) || 0) + expense.amount);
  }
  return [...totals.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
}

export function dailyTotals(
  expenses: Expense[],
  days: number,
  endDate = todayISO(),
): Array<{ date: string; label: string; amount: number }> {
  const byDate = new Map<string, number>();
  for (const expense of expenses) {
    byDate.set(expense.date, (byDate.get(expense.date) || 0) + expense.amount);
  }
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(endDate, index - (days - 1));
    const [year, month, day] = date.split("-").map(Number);
    return {
      date,
      label: new Date(year, month - 1, day).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      }),
      amount: byDate.get(date) || 0,
    };
  });
}

export function monthlyTotals(
  expenses: Expense[],
  months = 6,
  reference = new Date(),
): Array<{ key: string; label: string; amount: number }> {
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(
      reference.getFullYear(),
      reference.getMonth() - (months - 1 - index),
      1,
    );
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    return {
      key,
      label: date.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }),
      amount: sumExpenses(expenses.filter((expense) => expense.date.startsWith(`${key}-`))),
    };
  });
}

function csvCell(value: string | number | boolean): string {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function expensesToCsv(expenses: Expense[]): string {
  const rows = [
    ["Date", "Category", "Description", "Amount", "Payment", "Recurring"],
    ...[...expenses]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((expense) => [
        expense.date,
        expense.category,
        expense.description,
        expense.amount,
        expense.payment,
        expense.recurring ? "yes" : "no",
      ]),
  ];
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    const next = text[i + 1];
    if (quoted) {
      if (char === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        cell += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") {
      cell += char;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function expensesFromCsv(text: string): ExpenseInput[] {
  const rows = parseCsv(text);
  if (!rows.length) return [];
  const first = rows[0].map((cell) => cell.toLowerCase());
  const hasHeader = first.includes("date") && first.includes("amount");
  const dataRows = hasHeader ? rows.slice(1) : rows;

  const imported: ExpenseInput[] = [];
  for (const cols of dataRows) {
    const candidate = {
      id: crypto.randomUUID(),
      date: cols[0],
      category: cols[1],
      description: cols[2],
      amount: Number(cols[3]),
      payment: cols[4] || "💳 Card",
      recurring: ["yes", "true", "1"].includes((cols[5] || "").toLowerCase()),
      createdAt: new Date().toISOString(),
    };
    const validated = validateExpenseInput(candidate, { requireId: true });
    if (validated.ok) imported.push(validated.value);
  }
  return imported;
}
