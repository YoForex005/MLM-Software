"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Inbox,
  RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "./button";
import { EmptyState, Skeleton } from "./feedback-primitives";
import { PillDropdown } from "./pill-dropdown";
import { SearchBar } from "./search-bar";

export interface DataTableColumnMeta {
  numeric?: boolean;
  align?: "left" | "right";
  className?: string;
}

export interface DataTableProps<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<T, any>[];
  data: T[];
  loading?: boolean;
  total?: number;
  page?: number;
  perPage?: number;
  onPageChange?: (page: number) => void;
  onPerPageChange?: (perPage: number) => void;
  sortBy?: string;
  sortDir?: "asc" | "desc";
  onSortChange?: (col: string, dir: "asc" | "desc") => void;
  search?: string;
  onSearchChange?: (search: string) => void;
  searchPlaceholder?: string;
  filters?: React.ReactNode;
  onResetFilters?: () => void;
  onExportCsv?: () => void;
  onExportXlsx?: () => void;
  onExportPdf?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

const PER_PAGE_OPTIONS = [
  { value: "25", label: "25", suffix: "/ page" },
  { value: "50", label: "50", suffix: "/ page" },
  { value: "100", label: "100", suffix: "/ page" },
  { value: "250", label: "250", suffix: "/ page" },
];

export function DataTable<T>({
  columns,
  data,
  loading = false,
  total,
  page = 1,
  perPage = 25,
  onPageChange,
  onPerPageChange,
  sortBy,
  sortDir = "desc",
  onSortChange,
  search,
  onSearchChange,
  searchPlaceholder = "Search records...",
  filters,
  onResetFilters,
  onExportCsv,
  onExportXlsx,
  onExportPdf,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting your search or filter criteria.",
  className,
}: DataTableProps<T>) {
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
  });

  const resolvedTotal = total ?? data.length;
  const totalPages = Math.max(1, Math.ceil(resolvedTotal / Math.max(1, perPage)));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = resolvedTotal === 0 ? 0 : (safePage - 1) * perPage + 1;
  const endIdx =
    resolvedTotal === 0 ? 0 : Math.min(safePage * perPage, resolvedTotal);

  const hasToolbar = Boolean(
    onSearchChange ||
      filters ||
      onResetFilters ||
      onPerPageChange ||
      onExportCsv ||
      onExportXlsx ||
      onExportPdf
  );

  const hasPagination = Boolean(onPageChange || total !== undefined);

  function handleHeaderSort(columnId: string, canSort: boolean) {
    if (!onSortChange || !canSort) return;
    const nextDir: "asc" | "desc" =
      sortBy === columnId && sortDir === "desc" ? "asc" : "desc";
    onSortChange(columnId, nextDir);
  }

  return (
    <div
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-2xl border border-border-default bg-surface-1 shadow-card",
        className
      )}
    >
      {hasToolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            {onSearchChange ? (
              <div className="w-full sm:w-[240px]">
                <SearchBar
                  value={search ?? ""}
                  onChange={onSearchChange}
                  placeholder={searchPlaceholder}
                  ariaLabel={searchPlaceholder}
                />
              </div>
            ) : null}
            {filters}
            {onResetFilters ? (
              <Button variant="ghost" size="sm" onClick={onResetFilters}>
                <RotateCcw
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                Reset Filters
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onPerPageChange ? (
              <PillDropdown
                ariaLabel="Rows per page"
                value={String(perPage)}
                options={PER_PAGE_OPTIONS}
                onChange={(val) => onPerPageChange(Number(val))}
              />
            ) : null}
            {onExportCsv ? (
              <Button variant="secondary" size="sm" onClick={onExportCsv}>
                <Download
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                CSV
              </Button>
            ) : null}
            {onExportXlsx ? (
              <Button variant="secondary" size="sm" onClick={onExportXlsx}>
                <Download
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                XLSX
              </Button>
            ) : null}
            {onExportPdf ? (
              <Button variant="secondary" size="sm" onClick={onExportPdf}>
                <Download
                  className="h-3.5 w-3.5"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
                PDF
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead className="border-b border-border-subtle bg-surface-2">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header, colIdx) => {
                  const meta = header.column.columnDef.meta as
                    | DataTableColumnMeta
                    | undefined;
                  const isNumeric = meta?.numeric || meta?.align === "right";
                  const isFirst = colIdx === 0;
                  const isLast = colIdx === headerGroup.headers.length - 1;
                  const canSort = Boolean(onSortChange) && header.column.getCanSort();
                  const isSorted = sortBy === header.column.id;

                  return (
                    <th
                      key={header.id}
                      scope="col"
                      data-numeric={isNumeric ? "true" : undefined}
                      className={cn(
                        "py-3 text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.05em] text-foreground-tertiary whitespace-nowrap",
                        isFirst && isLast
                          ? "px-5"
                          : isFirst
                            ? "pl-5 pr-4"
                            : isLast
                              ? "pl-4 pr-5"
                              : "px-4",
                        isNumeric ? "text-right tabular-nums" : "text-left",
                        meta?.className
                      )}
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={() => handleHeaderSort(header.column.id, canSort)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-sm uppercase tracking-[0.05em] transition-colors hover:text-foreground",
                            isNumeric ? "flex-row-reverse" : ""
                          )}
                        >
                          <span>
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}
                          </span>
                          {isSorted ? (
                            sortDir === "asc" ? (
                              <ArrowUp
                                className="h-3 w-3 text-brand-interactive"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            ) : (
                              <ArrowDown
                                className="h-3 w-3 text-brand-interactive"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )
                          ) : (
                            <ArrowUpDown
                              className="h-3 w-3 text-foreground-tertiary"
                              strokeWidth={1.5}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      ) : (
                        flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {loading ? (
              Array.from({ length: 5 }).map((_, rowIdx) => (
                <tr key={`skeleton-${rowIdx}`}>
                  {columns.map((column, colIdx) => {
                    const meta = column.meta as DataTableColumnMeta | undefined;
                    const isNumeric = meta?.numeric || meta?.align === "right";
                    const isFirst = colIdx === 0;
                    const isLast = colIdx === columns.length - 1;
                    return (
                      <td
                        key={`skeleton-${rowIdx}-${colIdx}`}
                        className={cn(
                          "py-3.5",
                          isFirst && isLast
                            ? "px-5"
                            : isFirst
                              ? "pl-5 pr-4"
                              : isLast
                                ? "pl-4 pr-5"
                                : "px-4"
                        )}
                      >
                        <Skeleton
                          className={cn(
                            "h-4 w-full max-w-[140px]",
                            isNumeric ? "ml-auto" : ""
                          )}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={Math.max(1, columns.length)} className="p-0">
                  <EmptyState
                    borderless
                    icon={<Inbox className="h-5 w-5" strokeWidth={1.5} />}
                    title={emptyTitle}
                    description={emptyDescription}
                  />
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="transition-colors hover:bg-hover"
                >
                  {row.getVisibleCells().map((cell, colIdx) => {
                    const meta = cell.column.columnDef.meta as
                      | DataTableColumnMeta
                      | undefined;
                    const isNumeric = meta?.numeric || meta?.align === "right";
                    const isFirst = colIdx === 0;
                    const isLast = colIdx === row.getVisibleCells().length - 1;

                    return (
                      <td
                        key={cell.id}
                        data-numeric={isNumeric ? "true" : undefined}
                        className={cn(
                          "py-3.5 align-middle text-[13px] leading-[1.4] text-foreground-secondary",
                          isFirst && isLast
                            ? "px-5"
                            : isFirst
                              ? "pl-5 pr-4"
                              : isLast
                                ? "pl-4 pr-5"
                                : "px-4",
                          isNumeric ? "text-right tabular-nums" : "text-left",
                          meta?.className
                        )}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext()
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {hasPagination ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-surface-1 px-5 py-3 text-[12.5px] tabular-nums">
          <p className="text-foreground-tertiary">
            {resolvedTotal === 0
              ? "0 records"
              : `${startIdx.toLocaleString()}\u2013${endIdx.toLocaleString()} of ${resolvedTotal.toLocaleString()}`}
          </p>
          {onPageChange ? (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1 || loading}
                aria-label="Previous page"
                onClick={() => onPageChange(safePage - 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-48 max-md:h-11 max-md:w-11"
              >
                <ChevronLeft
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>
              <span className="px-2 font-medium text-foreground-secondary">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages || loading}
                aria-label="Next page"
                onClick={() => onPageChange(safePage + 1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground disabled:cursor-not-allowed disabled:opacity-48 max-md:h-11 max-md:w-11"
              >
                <ChevronRight
                  className="h-4 w-4"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
