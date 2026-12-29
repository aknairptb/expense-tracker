"use client";

import {
  CATEGORY_COLORS,
  categoryName,
  dailyTotals,
  formatMoney,
  monthlyTotals,
  type Expense,
} from "@/lib/core";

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
              <line x1={padding} x2={width - padding} y1={y} y2={y} stroke="rgba(255,255,255,.06)" />
              <text x={padding} y={y - 5} fill="#6f6c67" fontSize="11">
                {formatMoney(max * ratio, currency)}
              </text>
            </g>
          );
        })}
        <polygon points={area} fill="rgba(201,169,110,.14)" />
        <polyline points={line} fill="none" stroke="#c9a96e" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point) => (
          <circle key={point.date} cx={point.x} cy={point.y} r={days > 30 ? 2 : 3.5} fill="#0e0e0f" stroke="#d4b47a" strokeWidth="2">
            <title>{`${point.label}: ${formatMoney(point.amount, currency)}`}</title>
          </circle>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-[#6f6c67]">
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
    return <p className="py-16 text-center text-sm text-[#9c9893]">No data this month</p>;
  }

  let cursor = 0;
  const segments = totals.map((item) => {
    const start = cursor;
    cursor += (item.amount / total) * 360;
    return `${CATEGORY_COLORS[item.category] || "#8a877f"} ${start}deg ${cursor}deg`;
  });

  return (
    <div className="flex flex-col items-center gap-5">
      <div
        className="relative h-48 w-48 rounded-full"
        style={{ background: `conic-gradient(${segments.join(", ")})` }}
        role="img"
        aria-label="Spending by category"
      >
        <div className="absolute inset-[24%] flex flex-col items-center justify-center rounded-full bg-[#1b1b1e] text-center shadow-inner">
          <span className="text-xs uppercase tracking-[0.18em] text-[#9c9893]">This month</span>
          <strong className="mt-1 font-mono text-xl">{formatMoney(total, currency)}</strong>
        </div>
      </div>
      <div className="grid w-full gap-2 text-sm">
        {totals.slice(0, 6).map((item) => (
          <div key={item.category} className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2 text-[#d8d3ca]">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: CATEGORY_COLORS[item.category] || "#8a877f" }}
              />
              <span className="truncate">{categoryName(item.category)}</span>
            </span>
            <span className="font-mono text-[#9c9893]">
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
          <span className="font-mono text-xs text-[#9c9893]">{formatMoney(month.amount, currency)}</span>
          <div className="flex flex-1 items-end rounded-t-xl bg-white/[0.025]">
            <div
              className="w-full rounded-t-xl bg-gradient-to-t from-[#8a6d3b] to-[#d4b47a] transition-all duration-500"
              style={{ height: `${Math.max((month.amount / max) * 100, month.amount ? 4 : 1)}%` }}
              title={`${month.label}: ${formatMoney(month.amount, currency)}`}
            />
          </div>
          <span className="text-xs text-[#9c9893]">{month.label}</span>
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
    return <p className="py-10 text-center text-sm text-[#9c9893]">No data this month</p>;
  }
  const max = totals[0].amount || 1;
  return (
    <div className="space-y-4">
      {totals.map((item) => (
        <div key={item.category}>
          <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
            <span>{item.category}</span>
            <span className="font-mono text-[#d8d3ca]">{formatMoney(item.amount, currency)}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${(item.amount / max) * 100}%`,
                background: CATEGORY_COLORS[item.category] || "#8a877f",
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
                  ? "rgba(255,255,255,.045)"
                  : `rgba(201,169,110,${0.22 + (day.amount / max) * 0.78})`,
            }}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-[#6f6c67]">
        <span>90 days ago</span>
        <span>Less → more spending</span>
        <span>Today</span>
      </div>
    </div>
  );
}
