import type {ReactNode} from 'react';

export interface FilterTabOption<T extends string = string> {
  value: T;
  label: string;
  icon?: ReactNode;
  badge?: string | number;
}

interface FilterTabsProps<T extends string = string> {
  options: readonly FilterTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: 'muted' | 'bordered' | 'underline';
  className?: string;
  ariaLabel?: string;
}

export function FilterTabs<T extends string = string>({
  options,
  value,
  onChange,
  variant = 'muted',
  className = '',
  ariaLabel,
}: FilterTabsProps<T>) {
  if (options.length === 0) {
    return null;
  }

  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`flex w-full max-w-full flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 ${className}`.trim()}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.value)}
              className={`inline-flex min-h-[40px] max-w-full items-center justify-center gap-2 border-b-2 px-3.5 py-2 text-xs font-semibold leading-snug transition-colors ${
                active
                  ? 'border-teal-700 text-teal-800 dark:border-teal-400 dark:text-teal-300'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              {opt.icon}
              <span>{opt.label}</span>
              {opt.badge !== undefined ? (
                <span className="font-mono tabular-nums opacity-80">({opt.badge})</span>
              ) : null}
            </button>
          );
        })}
      </div>
    );
  }

  const containerClass =
    variant === 'bordered'
      ? 'flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 sm:w-auto dark:border-slate-800 dark:bg-slate-900'
      : 'flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1.5 sm:w-auto dark:bg-slate-800';

  return (
    <div role="tablist" aria-label={ariaLabel} className={`${containerClass} ${className}`.trim()}>
      {options.map((opt) => {
        const active = value === opt.value;
        const buttonClass =
          variant === 'bordered'
            ? active
              ? 'bg-teal-700 text-white shadow-sm dark:bg-teal-600'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            : active
              ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-700/80'
              : 'text-slate-600 hover:bg-white/60 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900/50 dark:hover:text-slate-100';

        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={`inline-flex min-h-[36px] max-w-full items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs leading-snug transition-colors ${
              variant === 'bordered' ? 'rounded-lg font-semibold' : 'font-medium'
            } ${buttonClass}`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.badge !== undefined ? (
              <span className="font-mono tabular-nums opacity-80">({opt.badge})</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
