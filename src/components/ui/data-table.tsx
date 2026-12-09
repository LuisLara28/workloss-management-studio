import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnSizingState,
  type OnChangeFn,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { Skeleton } from './skeleton';

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  /** Server-side sorting when provided; client-side otherwise. */
  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;
  onRowClick?: (row: T) => void;
  rowKey: (row: T) => string | number;
  loading?: boolean;
  empty?: ReactNode;
  maxHeight?: string;
  selectedKey?: string | number | null;
  dense?: boolean;
}

/** Table with sticky header, sortable columns, keyboard-accessible rows and loading/empty states. */
export function DataTable<T>({
  data,
  columns,
  sorting,
  onSortingChange,
  onRowClick,
  rowKey,
  loading,
  empty,
  maxHeight = 'calc(100vh - 240px)',
  selectedKey,
  dense,
}: DataTableProps<T>) {
  const [localSorting, setLocalSorting] = useState<SortingState>([]);
  const [columnSizing, setColumnSizing] = useState<ColumnSizingState>({});
  const manual = Boolean(onSortingChange);
  const table = useReactTable({
    data,
    columns,
    state: { sorting: manual ? (sorting ?? []) : localSorting, columnSizing },
    onColumnSizingChange: setColumnSizing,
    columnResizeMode: 'onChange',
    defaultColumn: { minSize: 60, maxSize: 800 },
    onSortingChange: manual ? onSortingChange : setLocalSorting,
    manualSorting: manual,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: manual ? undefined : getSortedRowModel(),
    enableSortingRemoval: true,
  });

  return (
    <div className="overflow-auto rounded-lg border border-line bg-surface" style={{ maxHeight }}>
      <table className="w-full border-separate border-spacing-0 text-xs">
        <thead className="sticky top-0 z-10">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id}>
              {hg.headers.map((h) => {
                const sortable = h.column.getCanSort();
                const dir = h.column.getIsSorted();
                const align = (h.column.columnDef.meta as { align?: string } | undefined)?.align;
                return (
                  <th
                    key={h.id}
                    scope="col"
                    style={{ width: columnSizing[h.column.id] ?? (h.getSize() !== 150 ? h.getSize() : undefined), minWidth: columnSizing[h.column.id] ?? (h.column.id.toLowerCase().includes('program') ? 240 : undefined) }}
                    className={cn('relative border-b border-line bg-surface-2 px-3 py-2 text-left font-medium whitespace-nowrap text-ink-3', align === 'right' && 'text-right')}
                  >
                    {h.isPlaceholder ? null : sortable ? (
                      <button
                        type="button"
                        onClick={h.column.getToggleSortingHandler()}
                        className={cn('inline-flex items-center gap-1 hover:text-ink', dir && 'text-ink', align === 'right' && 'flex-row-reverse')}
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {dir === 'asc' ? <ArrowUp size={11} /> : dir === 'desc' ? <ArrowDown size={11} /> : <ChevronsUpDown size={11} className="opacity-40" />}
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                    {h.column.getCanResize() ? <span role="separator" aria-label={`Resize ${h.column.id} column`} title="Drag to resize; double-click to reset" onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()} onDoubleClick={() => h.column.resetSize()} className="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none select-none hover:bg-accent/30" /> : null}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {loading && data.length === 0
            ? Array.from({ length: 8 }, (_, i) => (
                <tr key={i}>
                  {columns.map((_c, j) => (
                    <td key={j} className="border-b border-line px-3 py-2.5">
                      <Skeleton className="h-3 w-full max-w-28" />
                    </td>
                  ))}
                </tr>
              ))
            : table.getRowModel().rows.map((row) => {
                const key = rowKey(row.original);
                return (
                  <tr
                    key={key}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                    onKeyDown={onRowClick ? (e) => e.key === 'Enter' && onRowClick(row.original) : undefined}
                    className={cn(
                      'transition-colors',
                      onRowClick && 'cursor-pointer hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none',
                      selectedKey === key && 'bg-surface-3 hover:bg-surface-3',
                    )}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const align = (cell.column.columnDef.meta as { align?: string } | undefined)?.align;
                      return (
                        <td key={cell.id} className={cn('border-b border-line px-3 whitespace-nowrap', dense ? 'py-(--cell-py-dense)' : 'py-(--cell-py)', align === 'right' && 'text-right tabular')}>
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
        </tbody>
      </table>
      {!loading && data.length === 0 ? <div className="py-2">{empty}</div> : null}
    </div>
  );
}
