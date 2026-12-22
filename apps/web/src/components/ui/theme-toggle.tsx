"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/cn";

export interface ThemeToggleProps {
  compact?: boolean;
  borderless?: boolean;
  className?: string;
}

export function ThemeToggle({
  compact = false,
  borderless = false,
  className,
}: ThemeToggleProps) {
  const router = useRouter();
  const [updating, setUpdating] = useState(false);

  async function handleToggle() {
    if (updating || typeof document === "undefined") return;
    const current =
      document.documentElement.getAttribute("data-theme") === "light"
        ? "light"
        : "dark";
    const next = current === "dark" ? "light" : "dark";

    const root = document.documentElement;
    root.classList.add("theme-switching");
    root.setAttribute("data-theme", next);
    void root.offsetHeight;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
    setUpdating(true);
    try {
      await fetch("/api/theme", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: next }),
      });
      router.refresh();
    } catch {
      root.classList.add("theme-switching");
      root.setAttribute("data-theme", current);
      void root.offsetHeight;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          root.classList.remove("theme-switching");
        });
      });
    } finally {
      setUpdating(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      disabled={updating}
      aria-label="Toggle color theme"
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-lg border transition-colors",
        compact && borderless
          ? "h-9 w-9 justify-center border-transparent bg-transparent text-foreground-secondary hover:bg-hover hover:text-foreground max-md:h-11 max-md:w-11"
          : compact
            ? "h-8 w-8 justify-center border-border-default bg-surface-1 text-foreground-secondary hover:border-border-strong hover:bg-hover hover:text-foreground max-md:h-11 max-md:w-11"
            : "h-9 w-full justify-between gap-2 border-border-default bg-surface-1 px-3 text-[12.5px] font-medium text-foreground-secondary hover:border-border-strong hover:bg-hover hover:text-foreground max-md:min-h-[44px]",
        className
      )}
    >
      {compact ? (
        <>
          <span className="theme-only-dark shrink-0 items-center justify-center">
            <Sun
              className={cn("shrink-0", borderless ? "h-4 w-4" : "h-3.5 w-3.5")}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </span>
          <span className="theme-only-light shrink-0 items-center justify-center">
            <Moon
              className={cn("shrink-0", borderless ? "h-4 w-4" : "h-3.5 w-3.5")}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </span>
        </>
      ) : (
        <>
          <span className="theme-only-dark min-w-0 items-center gap-2 whitespace-nowrap">
            <Moon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">Obsidian Dark</span>
          </span>
          <span className="theme-only-light min-w-0 items-center gap-2 whitespace-nowrap">
            <Sun className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">Warm Alabaster</span>
          </span>
          <span className="shrink-0 text-[11px] text-foreground-tertiary">Switch</span>
        </>
      )}
    </button>
  );
}
