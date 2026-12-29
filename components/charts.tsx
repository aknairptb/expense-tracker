"use client";

import {
  categoryName,
  dailyTotals,
  formatMoney,
  monthlyTotals,
  type Expense,
} from "@/lib/core";

const PALETTE = [
  "#d4b47a",
  "#6fce9f",
  "#8fb0d8",
  "#e09a76",
  "#b79fd4",
  "#e3c98a",
  "#7fc4c0",
  "#d48ba0",
  "#a9bd7a",
  "#9fb0c4",
  "#e5b06e",
  "#b8b2a7",
];

function paletteColor(index: number): string {
  return PALETTE[index % PALETTE.length];
}

export function TrendChart({
  expenses,
  days,
  currency,
}: {
  expenses: Expense[];
  days: number;
  currency: string;
}) {
  const data = dailyTotals(expenses, days);
  const max = Math.max(...data.map((point) => point.amount), 1);
  const width = 720;
  const height = 240;
  const padding = 28;
  const points = data.map((point, index) => {
    const x = padding + (index / Math.max(data.length - 1, 1)) * (width - padding * 2);
    const y = height - padding - (point.amount / max) * (height - padding * 2);
    return { ...point, x, y };
  });
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${padding},${height - padding} ${line} ${width - padding},${height - padding}`;
  const labelEvery = days <= 7 ? 1 : days <= 30 ? 5 : 15;

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-60 w-full" role="img" aria-label="Spending trend chart">
        {[0.25, 0.5, 0.75, 1].map((ratio) => {
          const y = height - padding - ratio * (height - padding * 2);
          return (
            <g key={ratio}>
              <line x1={padding} x2={width - padding} y1={y} y2={y} stroke="#2a2a30" />
              <text x={padding} y={y - 5} fill="#a39d92" fontSize="11">
                {formatMoney(max * ratio, currency)}
              </text>
            </g>
          );
        })}
        <polygon points={area} fill="rgba(212,180,122,.16)" />
        <polyline points={line} fill="none" stroke="#d4b47a" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point) => (
          <circle key={point.date} cx={point.x} cy={point.y} r={days > 30 ? 2 : 3.5} fill="#1a1a1d" stroke="#d4b47a" strokeWidth="2">
            <title>{`${point.label}: ${formatMoney(point.amount, currency)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-[#a39d92]">
        {data
          .filter((_, index) => index % labelEvery === 0 || index === data.length - 1)
          .map((point) => (
            <span key={point.date}>{point.label}</span>
          ))}
      </div>
    </div>
  );
}

export function DonutChart({
  totals,
  currency,
}: {
  totals: Array<{ category: string; amount: number }>;
  currency: string;
}) {
  const total = totals.reduce((sum, item) => sum + item.amount, 0);
  if (!total) {
    return <p className="py-16 text-center text-sm text-[#b8b2a7]">No data this month</p>;
  }

  let cursor = 0;
  const segments = totals.map((item, index) => {
    const start = cursor;
    cursor += (item.amount / total) * 360;
    return `${paletteColor(index)} ${start}deg ${cursor}deg`;
  });

  return (
    <div className="flex flex-col items-center gap-5">
      <div
        className="relative h-48 w-48 rounded-full"
        style={{ background: `conic-gradient(${segments.join(", ")})` }}
        role="img"
        aria-label="Spending by category"
      >
        <div className="absolute inset-[24%] flex flex-col items-center justify-center rounded-full bg-[#1a1a1d] text-center shadow-[inset_0_0_0_1px_#2a2a30]">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#a39d92]">This month</span>
          <strong className="amount mt-1 text-xl font-semibold">{formatMoney(total, currency)}</strong>
        </div>
      </div>
      <div className="grid w-full gap-2 text-sm">
        {totals.slice(0, 6).map((item, index) => (
          <div key={item.category} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 text-[#d6d0c4]">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: paletteColor(index) }}
              />
              <span className="truncate">{categoryName(item.category)}</span>
            </span>
            <span className="amount text-[#b8b2a7]">
              {((item.amount / total) * 100).toFixed(0)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MonthlyBars({ expenses, currency }: { expenses: Expense[]; currency: string }) {
  const data = monthlyTotals(expenses, 6);
  const max = Math.max(...data.map((month) => month.amount), 1);
  return (
    <div className="flex h-64 items-end gap-3 sm:gap-5" role="img" aria-label="Monthly spending comparison">
      {data.map((month) => (
        <div key={month.key} className="flex h-full flex-1 flex-col justify-end gap-2 text-center">
          <span className="amount text-xs text-[#b8b2a7]">{formatMoney(month.amount, currency)}</span>
          <div className="flex flex-1 items-end rounded-t-xl bg-[#222227]">
            <div
              className="w-full rounded-t-xl bg-gradient-to-t from-[#b98a2f] to-[#e3c98a] transition-all duration-500"
              style={{ height: `${Math.max((month.amount / max) * 100, month.amount ? 4 : 1)}%` }}
              title={`${month.label}: ${formatMoney(month.amount, currency)}`}
            />
          </div>
          <span className="text-xs font-medium text-[#b8b2a7]">{month.label}</span>
        </div>
      ))}
    </div>
  );
}

export function CategoryBars({
  totals,
  currency,
}: {
  totals: Array<{ category: string; amount: number }>;
  currency: string;
}) {
  if (!totals.length) {
    return <p className="py-10 text-center text-sm text-[#b8b2a7]">No data this month</p>;
  }
  const max = totals[0].amount || 1;
  return (
    <div className="space-y-4">
      {totals.map((item, index) => (
        <div key={item.category}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <span>{item.category}</span>
            <span className="amount font-medium text-[#f5f1e8]">{formatMoney(item.amount, currency)}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-[#26262b]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${(item.amount / max) * 100}%`,
                background: paletteColor(index),
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function Heatmap({ expenses, currency }: { expenses: Expense[]; currency: string }) {
  const data = dailyTotals(expenses, 90);
  const max = Math.max(...data.map((day) => day.amount), 1);
  return (
    <div>
      <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-1" role="img" aria-label="Daily spending heatmap for the last 90 days">
        {data.map((day) => (
          <div
            key={day.date}
            className="heatmap-cell"
            title={`${day.label}: ${formatMoney(day.amount, currency)}`}
            style={{
              background:
                day.amount === 0
                  ? "#26262b"
                  : `rgba(212,180,122,${0.25 + (day.amount / max) * 0.75})`,
            }}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-[#a39d92]">
        <span>90 days ago</span>
        <span>Less → more spending</span>
        <span>Today</span>
      </div>
    </div>
  );
}
