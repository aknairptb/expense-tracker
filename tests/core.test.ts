import { describe, expect, it } from "vitest";
import {
  categoryTotals,
  computeBalances,
  dailyTotals,
  equalShares,
  expensesFromCsv,
  expensesToCsv,
  mergeSplitPeople,
  monthlyTotals,
  normalizeSplitPeople,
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
    expect(validateSettingsInput({}).ok).toBe(false);
  });

  it("validates saved split people", () => {
    const result = validateSettingsInput({
      splitPeople: [" Meera ", "Arun", "meera", "ARUN"],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.splitPeople).toEqual(["Meera", "Arun"]);
    expect(validateSettingsInput({ splitPeople: [] }).ok).toBe(true);
    expect(validateSettingsInput({ splitPeople: ["me"] }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: ["Me"] }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: [""] }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: ["x".repeat(41)] }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: "Meera" }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: [42] }).ok).toBe(false);
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `Person ${i + 1}`);
    expect(validateSettingsInput({ splitPeople: fiftyOne }).ok).toBe(false);
    expect(validateSettingsInput({ splitPeople: fiftyOne.slice(0, 50) }).ok).toBe(true);
  });

  it("normalizes and merges saved split people", () => {
    expect(normalizeSplitPeople([" Meera", "MEERA", "Arun"])).toEqual(["Meera", "Arun"]);
    expect(normalizeSplitPeople("Meera")).toBeNull();
    expect(normalizeSplitPeople(["me"])).toBeNull();
    expect(mergeSplitPeople(["Meera"], ["arun", "MEERA", "Kiran"])).toEqual([
      "Meera",
      "arun",
      "Kiran",
    ]);
    expect(mergeSplitPeople(["Meera"], ["me", ""])).toEqual(["Meera"]);
    const full = Array.from({ length: 50 }, (_, i) => `Person ${i + 1}`);
    expect(mergeSplitPeople(full, ["Extra"])).toEqual(full);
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
    expect(parseParticipants(" Meera, Arun ,meera,, Sougandh ")).toEqual([
      "Meera",
      "Arun",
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
    participants: ["Meera", "Arun"],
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
      { person: "Arun", net: 300 },
      { person: "Meera", net: 300 },
    ]);
  });

  it("I owe the payer my share when someone else paid", () => {
    expect(computeBalances([split({ paidBy: "Arun" })], [])).toEqual([
      { person: "Arun", net: -300 },
    ]);
  });

  it("nets multiple splits per person", () => {
    const balances = computeBalances(
      [
        split({ id: "1", totalAmount: 1500 }),
        split({ id: "2", totalAmount: 600, paidBy: "Meera", participants: ["Meera"] }),
        split({ id: "3", totalAmount: 900, paidBy: "Arun" }),
      ],
      [],
    );
    expect(balances).toEqual([
      { person: "Arun", net: 200 },
      { person: "Meera", net: 200 },
    ]);
  });

  it("received settlements reduce what a person owes me", () => {
    expect(computeBalances([split({})], [settlement({ amount: 300 })])).toEqual([
      { person: "Arun", net: 300 },
    ]);
    expect(computeBalances([split({})], [settlement({ amount: 120 })])).toEqual([
      { person: "Arun", net: 300 },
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

  it("uses custom shares when I paid", () => {
    // Total 900: my share 500, Meera 300, Arun 100.
    expect(computeBalances([split({ shares: [500, 300, 100] })], [])).toEqual([
      { person: "Meera", net: 300 },
      { person: "Arun", net: 100 },
    ]);
  });

  it("uses my custom share when someone else paid", () => {
    // Arun paid 900; my custom share is 200, so I owe Arun 200.
    expect(
      computeBalances([split({ paidBy: "Arun", shares: [200, 300, 400] })], []),
    ).toEqual([{ person: "Arun", net: -200 }]);
  });

  it("falls back to equal shares for malformed custom shares", () => {
    expect(computeBalances([split({ shares: [900] })], [])).toEqual([
      { person: "Arun", net: 300 },
      { person: "Meera", net: 300 },
    ]);
  });

  it("sorts by absolute balance and drops settled people", () => {
    const balances = computeBalances(
      [split({ totalAmount: 300 }), split({ id: "2", paidBy: "Arun", totalAmount: 3000 })],
      [],
    );
    expect(balances).toEqual([
      { person: "Arun", net: -900 },
      { person: "Meera", net: 100 },
    ]);
  });
});

describe("split validation", () => {
  const valid = {
    title: "Dinner",
    totalAmount: 900,
    paidBy: "me",
    participants: ["Meera", "Arun"],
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

  it("accepts custom shares that add up to the total", () => {
    const result = validateSplitInput({ ...valid, shares: [500, 300, 100] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.shares).toEqual([500, 300, 100]);
    // No shares / null shares stay equal splits.
    const equal = validateSplitInput({ ...valid, shares: null });
    expect(equal.ok).toBe(true);
    if (equal.ok) expect(equal.value.shares).toBeNull();
  });

  it("allows a zero custom share", () => {
    const result = validateSplitInput({ ...valid, shares: [900, 0, 0] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.shares).toEqual([900, 0, 0]);
  });

  it("rejects custom shares that do not add up to the total", () => {
    expect(validateSplitInput({ ...valid, shares: [500, 300, 99] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, shares: [500, 300, 101] }).ok).toBe(false);
    expect(
      validateSplitInput({ ...valid, totalAmount: 100, shares: [33.33, 33.33, 33.33] }).ok,
    ).toBe(false);
    expect(
      validateSplitInput({ ...valid, totalAmount: 100, shares: [33.34, 33.33, 33.33] }).ok,
    ).toBe(true);
  });

  it("rejects custom shares with wrong length or negative amounts", () => {
    expect(validateSplitInput({ ...valid, shares: [450, 450] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, shares: [300, 300, 300, 0] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, shares: [1000, -50, -50] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, shares: [500, Number.NaN, 400] }).ok).toBe(false);
    expect(validateSplitInput({ ...valid, shares: "500,300,100" }).ok).toBe(false);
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
