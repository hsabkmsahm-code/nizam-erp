import {ArrowDown, ArrowUp, ArrowUpDown, Search} from 'lucide-react';
import {useMemo, useState, type ReactNode} from 'react';
import {FilterTabs} from './FilterTabs';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  align?: 'start' | 'end';
  render: (row: T) => ReactNode;
}

export interface DataTableFilterOption {
  value: string;
  label: string;
}

interface DataTableProps<T> {
  rows: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  filterOptions?: DataTableFilterOption[];
  filterValue?: string;
  onFilterChange?: (value: string) => void;
  isLoading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  toolbarExtra?: ReactNode;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  searchPlaceholder = 'بحث في السجلات...',
  searchFilter,
  filterOptions,
  filterValue = 'all',
  onFilterChange,
  isLoading = false,
  emptyTitle = 'لا توجد بيانات مطابقة',
  emptyDescription = 'لم يتم العثور على سجلات وفق معايير البحث أو التصفية الحالية.',
  emptyAction,
  toolbarExtra,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const filteredAndSorted = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    let list = rows;
    if (trimmed && searchFilter) {
      list = rows.filter((row) => searchFilter(row, trimmed));
    }

    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col?.sortValue) {
        const getVal = col.sortValue;
        list = [...list].sort((a, b) => {
          const av = getVal(a);
          const bv = getVal(b);
          if (typeof av === 'number' && typeof bv === 'number') {
            return sortDir === 'asc' ? av - bv : bv - av;
          }
          const cmp = String(av).localeCompare(String(bv), 'ar');
          return sortDir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return list;
  }, [columns, query, rows, searchFilter, sortDir, sortKey]);

  const handleSort = (colKey: string) => {
    if (sortKey === colKey) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(colKey);
      setSortDir('asc');
    }
  };

  return (
    <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-slate-800">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          {searchFilter ? (
            <div className="relative w-full min-w-0 sm:min-w-[220px] sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-teal-500"
              />
            </div>
          ) : null}

          {filterOptions && filterOptions.length > 0 && onFilterChange ? (
            <FilterTabs options={filterOptions} value={filterValue} onChange={onFilterChange} />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
          <span className="tabular-nums text-xs text-slate-500 dark:text-slate-400">
            النتائج: {filteredAndSorted.length}
          </span>
          {toolbarExtra}
        </div>
      </div>

      {isLoading ? (
        <div className="divide-y divide-slate-100 p-4 dark:divide-slate-800">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="flex items-center gap-4 py-3">
              <div className="h-4 w-1/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-1/5 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{emptyTitle}</p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {emptyDescription}
          </p>
          {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-right text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`whitespace-nowrap px-4 py-3 ${
                      col.align === 'end' ? 'text-left' : 'text-right'
                    }`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-slate-100"
                      >
                        <span>{col.header}</span>
                        {sortKey === col.key ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAndSorted.map((row) => (
                <tr
                  key={rowKey(row)}
                  className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-slate-700 dark:text-slate-300 ${
                        col.align === 'end' ? 'text-left' : 'text-right'
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
