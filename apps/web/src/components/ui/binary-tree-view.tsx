"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hierarchy, tree } from "d3-hierarchy";
import {
  ChevronRight,
  GitBranch,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { formatUsd } from "@/lib/format";
import { Button } from "./button";
import { EmptyState, Skeleton } from "./feedback-primitives";
import { SearchBar } from "./search-bar";
import { SegmentedToggle } from "./segmented-toggle";
import { StatusChip } from "./status-chip";

export interface BinaryTreeNode {
  userCode: string;
  fullName: string;
  status: string;
  totalTopup: string;
  positionLeg?: "left" | "right" | null;
  left?: BinaryTreeNode | null;
  right?: BinaryTreeNode | null;
}

export interface BinaryTreeViewProps {
  root: BinaryTreeNode | null;
  levels: number;
  onLevelsChange: (levels: number) => void;
  onSelectNode: (userCode: string) => void;
  onSearch: (userCode: string) => void;
  onResetRoot: () => void;
  loading?: boolean;
  className?: string;
}

const NODE_WIDTH = 164;
const NODE_HEIGHT = 76;
const H_SPACING = 192;
const V_SPACING = 128;

const LEVEL_OPTIONS = [
  { value: "2", label: "2" },
  { value: "3", label: "3" },
  { value: "4", label: "4" },
  { value: "5", label: "5" },
  { value: "6", label: "6" },
];

function statusDotFill(status: string): string {
  const key = status.trim().toLowerCase();
  if (key === "active") return "var(--status-success-solid)";
  if (key === "blocked" || key === "suspended") return "var(--status-danger-solid)";
  if (key === "pending_setup" || key === "frozen_withdrawals") {
    return "var(--status-warning-solid)";
  }
  return "var(--text-tertiary)";
}

function truncateLabel(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}\u2026`;
}

function findChildren(node: BinaryTreeNode, maxDepth: number, depth = 1): BinaryTreeNode[] {
  if (depth >= maxDepth) return [];
  const children: BinaryTreeNode[] = [];
  if (node.left) children.push({ ...node.left, positionLeg: "left" });
  if (node.right) children.push({ ...node.right, positionLeg: "right" });
  return children;
}

function pruneToDepth(node: BinaryTreeNode, maxDepth: number): BinaryTreeNode {
  const clone = (curr: BinaryTreeNode, d: number): BinaryTreeNode => {
    if (d >= maxDepth) {
      return { ...curr, left: null, right: null };
    }
    return {
      ...curr,
      left: curr.left ? clone(curr.left, d + 1) : null,
      right: curr.right ? clone(curr.right, d + 1) : null,
    };
  };
  return clone(node, 1);
}

function computeFitZoom(containerWidth: number, layoutWidth: number): number {
  if (containerWidth <= 0 || layoutWidth <= 0) return 1;
  const raw = (containerWidth - 32) / layoutWidth;
  const clamped = Math.min(1, Math.max(0.55, raw));
  return Math.floor(clamped * 100) / 100;
}

export function BinaryTreeView({
  root,
  levels,
  onLevelsChange,
  onSelectNode,
  onSearch,
  onResetRoot,
  loading = false,
  className,
}: BinaryTreeViewProps) {
  const [searchValue, setSearchValue] = useState("");
  const [zoom, setZoom] = useState(1);
  const [focusedCode, setFocusedCode] = useState<string | null>(null);
  const [mobileFocusCode, setMobileFocusCode] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const manualZoomRef = useRef(false);

  const clampedLevels = Math.min(6, Math.max(2, levels));

  const layout = useMemo(() => {
    if (!root) return null;
    const pruned = pruneToDepth(root, clampedLevels);
    const rootHierarchy = hierarchy<BinaryTreeNode>(pruned, (d) =>
      findChildren(d, clampedLevels)
    );
    // Cap strictly to <= 63 nodes (2^6 - 1)
    const treeBuilder = tree<BinaryTreeNode>().nodeSize([H_SPACING, V_SPACING]);
    const positioned = treeBuilder(rootHierarchy);

    const nodes = positioned.descendants().slice(0, 63);
    const nodeIds = new Set(nodes.map((n) => n.data.userCode));
    const links = positioned
      .links()
      .filter((l) => nodeIds.has(l.target.data.userCode));

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    for (const n of nodes) {
      minX = Math.min(minX, n.x - NODE_WIDTH / 2);
      maxX = Math.max(maxX, n.x + NODE_WIDTH / 2);
      minY = Math.min(minY, n.y);
      maxY = Math.max(maxY, n.y + NODE_HEIGHT);
    }

    const rootX = nodes[0]?.x ?? 0;
    const halfSpan = Math.max(Math.abs(minX - rootX), Math.abs(maxX - rootX));
    const padX = 32;
    const padY = 28;
    const width = Math.max(360, halfSpan * 2 + padX * 2);
    return {
      nodes,
      links,
      width,
      height: Math.max(240, maxY - minY + padY * 2),
      offsetX: width / 2 - rootX,
      offsetY: -minY + padY,
    };
  }, [root, clampedLevels]);

  const layoutWidth = layout?.width ?? 0;

  const applyFitZoom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el || layoutWidth <= 0) return;
    const next = computeFitZoom(el.clientWidth, layoutWidth);
    setZoom((prev) => (prev === next ? prev : next));
  }, [layoutWidth]);

  useEffect(() => {
    manualZoomRef.current = false;
    if (loading || layoutWidth <= 0) return;
    const el = scrollContainerRef.current;
    if (!el) return;

    const raf = window.requestAnimationFrame(() => {
      if (!manualZoomRef.current) {
        applyFitZoom();
      }
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        if (!manualZoomRef.current) {
          applyFitZoom();
        }
      });
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(raf);
      observer?.disconnect();
    };
  }, [loading, layoutWidth, clampedLevels, applyFitZoom]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || !layout) return;
    const centerScroll = () => {
      if (el.scrollWidth > el.clientWidth) {
        el.scrollLeft = Math.round((el.scrollWidth - el.clientWidth) / 2);
      } else {
        el.scrollLeft = 0;
      }
    };
    centerScroll();
    const raf = window.requestAnimationFrame(centerScroll);
    return () => window.cancelAnimationFrame(raf);
  }, [layout, zoom]);

  const mobileNode = useMemo(() => {
    if (!root) return null;
    if (!mobileFocusCode || mobileFocusCode === root.userCode) return root;
    const stack: BinaryTreeNode[] = [root];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (!curr) continue;
      if (curr.userCode === mobileFocusCode) return curr;
      if (curr.left) stack.push(curr.left);
      if (curr.right) stack.push(curr.right);
    }
    return root;
  }, [root, mobileFocusCode]);

  function handleSearchSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = searchValue.trim();
    if (trimmed) onSearch(trimmed);
  }

  return (
    <div className={cn("flex w-full flex-col gap-3", className)}>
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <form
          onSubmit={handleSearchSubmit}
          className="flex w-full items-center gap-2 sm:w-auto"
        >
          <div className="w-full sm:w-[220px]">
            <SearchBar
              value={searchValue}
              onChange={setSearchValue}
              placeholder="Search User ID (VNT / MFX)"
              ariaLabel="Search User ID in downline"
            />
          </div>
          <Button type="submit" variant="secondary" size="sm">
            Locate
          </Button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2">
            <span className="text-[12px] text-foreground-tertiary">Levels</span>
            <SegmentedToggle
              ariaLabel="Visible binary tree levels"
              options={LEVEL_OPTIONS}
              value={String(clampedLevels)}
              onChange={(val) => onLevelsChange(Number(val))}
            />
          </div>

          <div className="hidden items-center gap-1 md:inline-flex">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => {
                manualZoomRef.current = true;
                setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground"
            >
              <ZoomOut className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <span className="tabular-nums w-11 text-center font-mono text-[11.5px] text-foreground-tertiary">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => {
                manualZoomRef.current = true;
                setZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))));
              }}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-surface-1 text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground"
            >
              <ZoomIn className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Fit tree to viewport"
              onClick={() => {
                manualZoomRef.current = false;
                applyFitZoom();
              }}
              className="inline-flex h-8 items-center justify-center rounded-lg border border-border-default bg-surface-1 px-2.5 text-[11.5px] font-medium text-foreground-secondary transition-colors hover:border-border-strong hover:bg-hover hover:text-foreground"
            >
              Fit
            </button>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              manualZoomRef.current = false;
              applyFitZoom();
              setMobileFocusCode(null);
              setFocusedCode(null);
              onResetRoot();
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            Reset root
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-border-default bg-surface-1 p-6 shadow-card">
          <div className="flex flex-col items-center gap-6">
            <Skeleton className="h-[76px] w-[164px]" />
            <div className="flex gap-8">
              <Skeleton className="h-[76px] w-[164px]" />
              <Skeleton className="h-[76px] w-[164px]" />
            </div>
          </div>
        </div>
      ) : !root || !layout ? (
        <EmptyState
          icon={<GitBranch className="h-5 w-5" strokeWidth={1.5} />}
          title="No placement tree data"
          description="No binary genealogy nodes are available for the selected root member."
        />
      ) : (
        <>
          {/* Desktop / Tablet flat-hairline SVG tree */}
          <div
            ref={scrollContainerRef}
            className="hidden overflow-auto rounded-2xl border border-border-default bg-surface-1 p-5 shadow-card md:block"
          >
            <div
              className="mx-auto transition-none"
              style={{
                width: Math.round(layout.width * zoom),
                minWidth: "100%",
              }}
            >
              <svg
                width={Math.round(layout.width * zoom)}
                height={Math.round(layout.height * zoom)}
                viewBox={`0 0 ${layout.width} ${layout.height}`}
                role="tree"
                aria-label="Binary placement genealogy tree"
                className="mx-auto block select-none"
              >
                <g transform={`translate(${layout.offsetX}, ${layout.offsetY})`}>
                  {/* Orthogonal 1px hairline connectors */}
                  {layout.links.map((link) => {
                    const sx = link.source.x;
                    const sy = link.source.y + NODE_HEIGHT;
                    const tx = link.target.x;
                    const ty = link.target.y;
                    const midY = (sy + ty) / 2;
                    const isHighlighted =
                      focusedCode === link.target.data.userCode ||
                      focusedCode === link.source.data.userCode;
                    return (
                      <path
                        key={`${link.source.data.userCode}-${link.target.data.userCode}`}
                        d={`M ${sx} ${sy} V ${midY} H ${tx} V ${ty}`}
                        fill="none"
                        stroke={
                          isHighlighted
                            ? "var(--border-accent-strong)"
                            : "var(--border-default)"
                        }
                        strokeWidth={1}
                      />
                    );
                  })}

                  {/* Node cards */}
                  {layout.nodes.map((node, index) => {
                    const isRoot = node.depth === 0;
                    const isFocused = focusedCode === node.data.userCode;
                    const isTabStop =
                      focusedCode === node.data.userCode ||
                      (!focusedCode && index === 0);
                    const legLabel =
                      node.data.positionLeg === "left"
                        ? "L"
                        : node.data.positionLeg === "right"
                          ? "R"
                          : "ROOT";

                    return (
                      <g
                        key={node.data.userCode}
                        transform={`translate(${node.x - NODE_WIDTH / 2}, ${node.y})`}
                        role="treeitem"
                        aria-level={node.depth + 1}
                        aria-selected={isFocused}
                        tabIndex={isTabStop ? 0 : -1}
                        onFocus={() => setFocusedCode(node.data.userCode)}
                        onClick={() => {
                          setFocusedCode(node.data.userCode);
                          onSelectNode(node.data.userCode);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onSelectNode(node.data.userCode);
                          }
                        }}
                        style={{ cursor: "pointer", outline: "none" }}
                      >
                        <rect
                          x={0}
                          y={0}
                          width={NODE_WIDTH}
                          height={NODE_HEIGHT}
                          rx={10}
                          ry={10}
                          fill={
                            isRoot || isFocused
                              ? "var(--bg-card-selected)"
                              : "var(--bg-surface-2)"
                          }
                          stroke={
                            isRoot || isFocused
                              ? "var(--border-accent-strong)"
                              : "var(--border-default)"
                          }
                          strokeWidth={1}
                        />
                        <circle
                          cx={14}
                          cy={18}
                          r={3.5}
                          fill={statusDotFill(node.data.status)}
                        />
                        <text
                          x={24}
                          y={22}
                          fill="var(--text-primary)"
                          fontSize={12}
                          fontWeight={600}
                          fontFamily="var(--font-mono)"
                        >
                          {truncateLabel(node.data.userCode, 12)}
                        </text>
                        <text
                          x={NODE_WIDTH - 10}
                          y={21}
                          textAnchor="end"
                          fill="var(--text-brand)"
                          fontSize={9.5}
                          fontWeight={600}
                          fontFamily="var(--font-sans)"
                        >
                          {legLabel}
                        </text>
                        <text
                          x={12}
                          y={42}
                          fill="var(--text-secondary)"
                          fontSize={11.5}
                          fontFamily="var(--font-sans)"
                        >
                          {truncateLabel(node.data.fullName, 21)}
                        </text>
                        <text
                          x={12}
                          y={61}
                          fill="var(--text-tertiary)"
                          fontSize={11}
                          fontFamily="var(--font-sans)"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {formatUsd(node.data.totalTopup)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>
          </div>

          {/* Mobile 2-column Leg Drilldown cards */}
          {mobileNode ? (
            <div className="flex flex-col gap-3 md:hidden">
              <div className="rounded-xl border border-border-accent-strong bg-card-selected p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="tabular-nums font-mono text-[12.5px] font-semibold text-foreground">
                    {mobileNode.userCode}
                  </span>
                  <StatusChip status={mobileNode.status} />
                </div>
                <p className="mt-1 text-[13px] font-medium text-foreground-secondary">
                  {mobileNode.fullName}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="tabular-nums text-[12.5px] font-semibold text-foreground">
                    {formatUsd(mobileNode.totalTopup)}
                  </span>
                  {mobileNode.userCode !== root.userCode ? (
                    <button
                      type="button"
                      onClick={() => setMobileFocusCode(null)}
                      className="text-[12px] text-brand hover:underline"
                    >
                      Back to root
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    { leg: "LEFT", child: mobileNode.left },
                    { leg: "RIGHT", child: mobileNode.right },
                  ] as const
                ).map(({ leg, child }) =>
                  child ? (
                    <button
                      key={leg}
                      type="button"
                      onClick={() => {
                        setMobileFocusCode(child.userCode);
                        onSelectNode(child.userCode);
                      }}
                      className="flex min-h-[112px] flex-col items-start justify-between rounded-xl border border-border-default bg-surface-1 p-3 text-left transition-colors hover:border-border-strong hover:bg-hover"
                    >
                      <div className="flex w-full items-center justify-between">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-brand">
                          {leg} leg
                        </span>
                        <ChevronRight
                          className="h-3.5 w-3.5 text-foreground-tertiary"
                          strokeWidth={1.5}
                          aria-hidden="true"
                        />
                      </div>
                      <div className="mt-2 w-full">
                        <p className="tabular-nums truncate font-mono text-[12px] font-semibold text-foreground">
                          {child.userCode}
                        </p>
                        <p className="mt-0.5 truncate text-[12px] text-foreground-secondary">
                          {child.fullName}
                        </p>
                        <p className="tabular-nums mt-1.5 text-[12px] font-medium text-foreground-tertiary">
                          {formatUsd(child.totalTopup)}
                        </p>
                      </div>
                    </button>
                  ) : (
                    <div
                      key={leg}
                      className="flex min-h-[112px] flex-col items-center justify-center rounded-xl border border-dashed border-border-default bg-input p-3 text-center"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-foreground-tertiary">
                        {leg} leg
                      </span>
                      <span className="mt-1 text-[12px] text-foreground-tertiary">
                        Open slot
                      </span>
                    </div>
                  )
                )}
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
