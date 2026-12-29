import { describe, expect, it } from "vitest";
import {
  categoryTotals,
  dailyTotals,
  expensesFromCsv,
  expensesToCsv,
  monthlyTotals,
  validateExpenseInput,
  validateSettingsInput,
  type Expense,
} from "@/lib/core";

const expenses: Expense[] = [
  {
    id: "1",
    amount: 100,
    category: "🍔 Food & Dining",
    date: "2026-12-29",
    description: "Lunch, with chai",
    payment: "📱 UPI",
    recurring: false,
    createdAt: "2026-12-29T10:00:00.000Z",
  },
  {
    id: "2",
    amount: 250.5,
    category: "🛒 Groceries",
    date: "2026-12-28",
    description: 'Rice "premium"',
    payment: "💳 Card",
    recurring: true,
    createdAt: "2026-12-28T10:00:00.000Z",
  },
  {
    id: "3",
    amount: 50,
    category: "🍔 Food & Dining",
    date: "2026-11-15",
    description: "Snack",
    payment: "💵 Cash",
    recurring: false,
    createdAt: "2026-11-15T10:00:00.000Z",
  },
];

describe("validation", () => {
  it("accepts and normalizes a valid expense", () => {
    const result = validateExpenseInput({
      amount: "123.456",
      category: "🍔 Food & Dining",
      date: "2026-12-29",
      description: "  Lunch  ",
      payment: "📱 UPI",
      recurring: "true",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.amount).toBe(123.46);
      expect(result.value.description).toBe("Lunch");
      expect(result.value.recurring).toBe(true);
    }
  });

  it("rejects invalid dates, categories, and amounts", () => {
    expect(
      validateExpenseInput({
        amount: 10,
        category: "🍔 Food & Dining",
        date: "2026-02-30",
      }).ok,
    ).toBe(false);
    expect(
      validateExpenseInput({ amount: 10, category: "Nope", date: "2026-12-29" }).ok,
    ).toBe(false);
    expect(
      validateExpenseInput({
        amount: 0,
        category: "🍔 Food & Dining",
        date: "2026-12-29",
      }).ok,
    ).toBe(false);
  });

  it("validates settings", () => {
    expect(validateSettingsInput({ budget: 10000, currency: "₹" }).ok).toBe(true);
    expect(validateSettingsInput({ budget: -1 }).ok).toBe(false);
    expect(validateSettingsInput({ currency: "BTC" }).ok).toBe(false);
  });
});

describe("aggregates", () => {
  it("totals categories in descending order", () => {
    expect(categoryTotals(expenses)).toEqual([
      { category: "🛒 Groceries", amount: 250.5 },
      { category: "🍔 Food & Dining", amount: 150 },
    ]);
  });

  it("builds daily totals ending on the requested date", () => {
    const totals = dailyTotals(expenses, 3, "2026-12-29");
    expect(totals.map((day) => day.amount)).toEqual([0, 250.5, 100]);
  });

  it("builds monthly totals", () => {
    const totals = monthlyTotals(expenses, 2, new Date(2026, 11, 29));
    expect(totals.map((month) => month.amount)).toEqual([50, 350.5]);
  });
});

describe("CSV", () => {
  it("round-trips quoted descriptions and recurring flags", () => {
    const csv = expensesToCsv(expenses);
    const imported = expensesFromCsv(csv);
    expect(imported).toHaveLength(3);
    expect(imported.find((item) => item.amount === 100)?.description).toBe("Lunch, with chai");
    expect(imported.find((item) => item.amount === 250.5)?.description).toBe('Rice "premium"');
    expect(imported.find((item) => item.amount === 250.5)?.recurring).toBe(true);
  });

  it("skips invalid rows", () => {
    const imported = expensesFromCsv(
      "Date,Category,Description,Amount,Payment\n2026-13-01,🍔 Food & Dining,Bad,10,📱 UPI",
    );
    expect(imported).toEqual([]);
  });
});
