import { describe, expect, it } from "vitest";
import {
  categoryTotals,
  computeBalances,
  dailyTotals,
  equalShares,
  expensesFromCsv,
  expensesToCsv,
  monthlyTotals,
  parseParticipants,
  validateExpenseInput,
  validateSettingsInput,
  validateSettlementInput,
  validateSplitInput,
  type Expense,
  type Settlement,
  type Split,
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

describe("split shares", () => {
  it("splits evenly when the total divides cleanly", () => {
    expect(equalShares(900, 3)).toEqual([300, 300, 300]);
  });

  it("distributes remainder paise deterministically and sums exactly", () => {
    expect(equalShares(100, 3)).toEqual([33.34, 33.33, 33.33]);
    expect(equalShares(10, 6)).toEqual([1.67, 1.67, 1.67, 1.67, 1.66, 1.66]);
    for (const [total, count] of [
      [100, 3],
      [999.99, 7],
      [1, 20],
      [12345.67, 11],
    ] as const) {
      const shares = equalShares(total, count);
      expect(shares).toHaveLength(count);
      expect(Math.round(shares.reduce((sum, share) => sum + share, 0) * 100)).toBe(
        Math.round(total * 100),
      );
    }
  });

  it("parses participant lists with trimming and de-duplication", () => {
    expect(parseParticipants(" Meera, Vmeeranav ,meera,, Sougandh ")).toEqual([
      "Meera",
      "Vmeeranav",
      "Sougandh",
    ]);
    expect(parseParticipants("")).toEqual([]);
  });
});

function split(partial: Partial<Split>): Split {
  return {
    id: "1",
    title: "Dinner",
    totalAmount: 900,
    paidBy: "me",
    participants: ["Meera", "Vmeeranav"],
    date: "2026-12-29",
    expenseId: null,
    createdAt: "2026-12-29T10:00:00.000Z",
    ...partial,
  };
}

function settlement(partial: Partial<Settlement>): Settlement {
  return {
    id: "1",
    person: "Meera",
    amount: 100,
    direction: "received",
    date: "2026-12-29",
    createdAt: "2026-12-29T10:00:00.000Z",
    ...partial,
  };
}

describe("split balances", () => {
  it("participants owe me their shares when I paid", () => {
    expect(computeBalances([split({})], [])).toEqual([
      { person: "Meera", net: 300 },
      { person: "Vmeeranav", net: 300 },
    ]);
  });

  it("I owe the payer my share when someone else paid", () => {
    expect(computeBalances([split({ paidBy: "Vmeeranav" })], [])).toEqual([
      { person: "Vmeeranav", net: -300 },
    ]);
  });

  it("nets multiple splits per person", () => {
    const balances = computeBalances(
      [
        split({ id: "1", totalAmount: 1500 }),
        split({ id: "2", totalAmount: 600, paidBy: "Meera", participants: ["Meera"] }),
        split({ id: "3", totalAmount: 900, paidBy: "Vmeeranav" }),
      ],
      [],
    );
    expect(balances).toEqual([
      { person: "Meera", net: 200 },
      { person: "Vmeeranav", net: 200 },
    ]);
  });

  it("received settlements reduce what a person owes me", () => {
    expect(computeBalances([split({})], [settlement({ amount: 300 })])).toEqual([
      { person: "Vmeeranav", net: 300 },
    ]);
    expect(computeBalances([split({})], [settlement({ amount: 120 })])).toEqual([
      { person: "Vmeeranav", net: 300 },
      { person: "Meera", net: 180 },
    ]);
  });

  it("paid settlements reduce what I owe a person", () => {
    const owed = split({ paidBy: "Meera", participants: ["Meera"], totalAmount: 600 });
    expect(
      computeBalances([owed], [settlement({ direction: "paid", amount: 300 })]),
    ).toEqual([]);
    expect(
      computeBalances([owed], [settlement({ direction: "paid", amount: 100 })]),
    ).toEqual([{ person: "Meera", net: -200 }]);
  });

  it("sorts by absolute balance and drops settled people", () => {
    const balances = computeBalances(
      [split({ totalAmount: 300 }), split({ id: "2", paidBy: "Vmeeranav", totalAmount: 3000 })],
      [],
    );
    expect(balances).toEqual([
      { person: "Vmeeranav", net: -900 },
      { person: "Meera", net: 100 },
    ]);
  });
});

describe("split validation", () => {
  const valid = {
    title: "Dinner",
    totalAmount: 900,
    paidBy: "me",
    participants: ["Meera", "Vmeeranav"],
    date: "2026-12-29",
  };

  it("accepts and normalizes a valid split", () => {
    const result = validateSplitInput({ ...valid, title: "  Dinner  ", totalAmount: "900.005" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.title).toBe("Dinner");
      expect(result.value.totalAmount).toBe(900.01);
      expect(result.value.expenseId).toBeNull();
    }
    expect(validateSplitInput({ ...valid, paidBy: "Meera" }).ok).toBe(true);
  });

  it("rejects bad splits", () => {
    expect(validateSplitInput({ ...valid, title: " " }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, totalAmount: 0 }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, totalAmount: -5 }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, participants: [] }).ok).toBe(false);
    expect(
      validateSplitInput({
        ...valid,
        participants: Array.from({ length: 21 }, (_, i) => `Person ${i}`),
      }).ok,
    ).toBe(false);
    expect(validateSplitInput({ ...valid, participants: ["Meera", "meera"] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, participants: ["me"] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, participants: ["x".repeat(41)] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, paidBy: "Sougandh" }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, date: "2026-02-30" }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, expenseId: "bad id!" }).ok).toBe(false);
  });

  it("validates settlements", () => {
    expect(
      validateSettlementInput({
        person: " Meera ",
        amount: 200,
        direction: "received",
        date: "2026-12-29",
      }).ok,
    ).toBe(true);
    expect(
      validateSettlementInput({ person: "", amount: 200, direction: "paid", date: "2026-12-29" })
        .ok,
    ).toBe(false);
    expect(
      validateSettlementInput({ person: "Meera", amount: 0, direction: "paid", date: "2026-12-29" })
        .ok,
    ).toBe(false);
    expect(
      validateSettlementInput({
        person: "Meera",
        amount: 200,
        direction: "sideways",
        date: "2026-12-29",
      }).ok,
    ).toBe(false);
    expect(
      validateSettlementInput({ person: "Meera", amount: 200, direction: "paid", date: "29-12-2026" })
        .ok,
    ).toBe(false);
  });
});
