import React, { useState } from 'react';
import { Search, ChevronUp, ChevronDown, ChevronsUpDown, ChevronLeft, ChevronRight } from 'lucide-react';

// ─── Column definition ────────────────────────────────────────────────────────
export interface Column<T> {
  key: string;
  header: string;
  /** Extract cell value from row object */
  accessor: (row: T) => React.ReactNode;
  /** Optional custom cell renderer (overrides accessor display) */
  cell?: (value: React.ReactNode, row: T) => React.ReactNode;
  /** Make column sortable by providing a string/number comparator key */
  sortKey?: (row: T) => string | number;
  className?: string;
  headerClassName?: string;
  /** Fixed px width e.g. '80px' */
  width?: string;
}

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  /** Row unique key extractor */
  rowKey: (row: T) => string | number;
  /** Placeholder text for empty table */
  emptyMessage?: string;
  /** Enable built-in search filter */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Fields to search across (string keys of T) */
  searchKeys?: string[];
  /** Items per page for pagination */
  pageSize?: number;
  /** Extra toolbar content rendered right of search */
  toolbar?: React.ReactNode;
  /** Row click handler */
  onRowClick?: (row: T) => void;
  loading?: boolean;
  className?: string;
  /** Sticky header */
  stickyHeader?: boolean;
}

function SortIcon({ dir }: { dir: 'asc' | 'desc' | null }) {
  if (dir === 'asc') return <ChevronUp className="w-3.5 h-3.5" />;
  if (dir === 'desc') return <ChevronDown className="w-3.5 h-3.5" />;
  return <ChevronsUpDown className="w-3.5 h-3.5 opacity-40" />;
}

/**
 * DataTable – Navrang ERP data table
 * Sticky header, search, sort, pagination, row click handler.
 * Design ref: 7DmV3.png (Customers), oet3v.png (Inventory), ia9ry.png (GST Queue)
 */
function DataTable<T>({
  data,
  columns,
  rowKey,
  emptyMessage = 'No records found',
  searchable = true,
  searchPlaceholder = 'Search...',
  searchKeys = [],
  pageSize = 25,
  toolbar,
  onRowClick,
  loading = false,
  className = '',
  stickyHeader = false,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);

  // Filter
  const filtered = React.useMemo(() => {
    if (!query.trim()) return data;
    const q = query.toLowerCase();
    return data.filter((row) =>
      searchKeys.some((k) => {
        const v = (row as Record<string, unknown>)[k];
        return typeof v === 'string' && v.toLowerCase().includes(q);
      })
    );
  }, [data, query, searchKeys]);

  // Sort
  const sorted = React.useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortKey) return filtered;
    return [...filtered].sort((a, b) => {
      const av = col.sortKey!(a);
      const bv = col.sortKey!(b);
      const cmp = av < bv ? -1 : av > bv ? 1 : 0;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortKey, sortDir, columns]);

  // Paginate
  const pageCount = Math.ceil(sorted.length / pageSize);
  const paginated = sorted.slice(page * pageSize, (page + 1) * pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setPage(0);
  };

  const handleSearch = (v: string) => {
    setQuery(v);
    setPage(0);
  };

  return (
    <div className={`flex flex-col gap-0 bg-white rounded-card-lg border border-slate-100 shadow-card overflow-hidden ${className}`}>
      {/* Toolbar */}
      {(searchable || toolbar) && (
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100 bg-white">
          {searchable && (
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4" />
              <input
                value={query}
                onChange={(e) => handleSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-400 focus:bg-white transition-colors placeholder:text-slate-400"
              />
            </div>
          )}
          {toolbar && <div className="ml-auto flex items-center gap-2">{toolbar}</div>}
        </div>
      )}

      {/* Table wrapper */}
      <div className="overflow-x-auto m-fade-in">
        <table className="w-full text-sm">
          <thead className={`bg-slate-50 ${stickyHeader ? 'sticky top-0 z-10' : ''}`}>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  style={col.width ? { width: col.width, minWidth: col.width } : undefined}
                  className={[
                    'px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100 whitespace-nowrap',
                    col.sortKey ? 'cursor-pointer select-none hover:text-slate-700' : '',
                    col.headerClassName ?? '',
                  ].join(' ')}
                  onClick={col.sortKey ? () => handleSort(col.key) : undefined}
                >
                  <div className="flex items-center gap-1">
                    {col.header}
                    {col.sortKey && (
                      <SortIcon dir={sortKey === col.key ? sortDir : null} />
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="py-16 text-center">
                  <div className="flex items-center justify-center gap-2 text-slate-400">
                    <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm">Loading…</span>
                  </div>
                </td>
              </tr>
            ) : paginated.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-16 text-center text-slate-400 text-sm">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginated.map((row, idx) => {
                const key = rowKey(row);
                return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={[
                      'group transition-[background-color] [transition-duration:var(--motion-dur-fast)] [transition-timing-function:var(--motion-ease-out)]',
                      idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white',
                      onRowClick ? 'cursor-pointer hover:bg-emerald-50/50' : '',
                    ].join(' ')}
                  >
                    {columns.map((col) => {
                      const rawVal = col.accessor(row);
                      const display = col.cell ? col.cell(rawVal, row) : rawVal;
                      return (
                        <td
                          key={col.key}
                          className={`px-4 py-3 text-slate-700 ${col.className ?? ''}`}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pageCount > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 bg-white text-xs text-slate-500">
          <span>
            Showing {page * pageSize + 1}–{Math.min((page + 1) * pageSize, sorted.length)} of{' '}
            {sorted.length} records
          </span>
          <div className="flex items-center gap-1">
            <button
              disabled={page === 0}
              onClick={() => setPage((p) => p - 1)}
              className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-medium text-slate-700">
              {page + 1} / {pageCount}
            </span>
            <button
              disabled={page >= pageCount - 1}
              onClick={() => setPage((p) => p + 1)}
              className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default DataTable;
