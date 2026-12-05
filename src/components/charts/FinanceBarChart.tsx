import {useState} from 'react';
import type {MonthlyFinancePoint} from '@/src/types/erp';

interface FinanceBarChartProps {
  series: MonthlyFinancePoint[];
  isDemoData: boolean;
}

export function FinanceBarChart({series, isDemoData}: FinanceBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!series || series.length === 0) {
    return (
      <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-6 text-center dark:border-slate-800">
        <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
          لا توجد حركة قيود مالية مسجلة حتى الآن
        </p>
        <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          سيتم رسم منحنى المصروفات والإيرادات الشهري تلقائياً بمجرد تفعيل وحدة الحسابات وتسجيل القيود المالية.
        </p>
      </div>
    );
  }

  const maxVal = Math.max(
    ...series.flatMap((p) => [p.revenues, p.expenses]),
    1000,
  );
  const chartHeight = 190;
  const chartWidth = 560;
  const paddingX = 36;
  const groupWidth = (chartWidth - paddingX * 2) / series.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-5 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-xs bg-teal-600 dark:bg-teal-400" />
            <span>الإيرادات</span>
          </span>
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-400 dark:bg-slate-600" />
            <span>المصروفات</span>
          </span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {isDemoData ? 'أرقام توضيحية تجريبية للمعاينة (ر.س)' : 'المصدر: دفتر الأستاذ العام (ر.س)'}
        </span>
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight + 36}`}
          className="h-60 w-full min-w-[420px]"
          role="img"
          aria-label="رسم بياني للمصروفات والإيرادات الشهرية"
        >
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = chartHeight - ratio * (chartHeight - 20);
            const labelVal = Math.round((maxVal * ratio) / 1000);
            return (
              <g key={ratio}>
                <line
                  x1={paddingX}
                  x2={chartWidth - 12}
                  y1={y}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeDasharray="3 3"
                />
                <text
                  x={paddingX - 6}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-400 font-mono text-[10px] dark:fill-slate-500"
                >
                  {labelVal}k
                </text>
              </g>
            );
          })}

          <line
            x1={paddingX}
            x2={chartWidth - 12}
            y1={chartHeight}
            y2={chartHeight}
            className="stroke-slate-300 dark:stroke-slate-700"
          />

          {series.map((point, idx) => {
            const centerX = paddingX + idx * groupWidth + groupWidth / 2;
            const revHeight = (point.revenues / maxVal) * (chartHeight - 24);
            const expHeight = (point.expenses / maxVal) * (chartHeight - 24);
            const barW = Math.min(20, groupWidth * 0.28);
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={point.monthLabel}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                className="cursor-pointer"
              >
                {isHovered ? (
                  <rect
                    x={centerX - groupWidth * 0.42}
                    y={8}
                    width={groupWidth * 0.84}
                    height={chartHeight - 8}
                    rx={6}
                    className="fill-slate-100/80 dark:fill-slate-800/50"
                  />
                ) : null}
                <rect
                  x={centerX - barW - 2}
                  y={chartHeight - revHeight}
                  width={barW}
                  height={Math.max(revHeight, 2)}
                  rx={3}
                  className="fill-teal-600 transition-opacity dark:fill-teal-400"
                />
                <rect
                  x={centerX + 2}
                  y={chartHeight - expHeight}
                  width={barW}
                  height={Math.max(expHeight, 2)}
                  rx={3}
                  className="fill-slate-400 transition-opacity dark:fill-slate-600"
                />
                <text
                  x={centerX}
                  y={chartHeight + 20}
                  textAnchor="middle"
                  className="fill-slate-600 text-[11px] font-medium dark:fill-slate-400"
                >
                  {point.monthLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {hoveredIdx !== null && series[hoveredIdx] ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs dark:border-slate-800 dark:bg-slate-950">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            شهر {series[hoveredIdx].monthLabel}
          </span>
          <div className="flex items-center gap-4 tabular-nums">
            <span className="text-teal-700 dark:text-teal-400">
              الإيرادات: {series[hoveredIdx].revenues.toLocaleString('en-US')} ر.س
            </span>
            <span className="text-slate-600 dark:text-slate-400">
              المصروفات: {series[hoveredIdx].expenses.toLocaleString('en-US')} ر.س
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
