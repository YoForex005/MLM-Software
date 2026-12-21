"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "./cn";

export type ToastTone = "success" | "warning" | "danger" | "info";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastItem extends ToastOptions {
  id: string;
  tone: ToastTone;
}

interface ToastContextValue {
  toast: (opts: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_BAR_CLASS: Record<ToastTone, string> = {
  success: "bg-status-success-solid",
  warning: "bg-status-warning-solid",
  danger: "bg-status-danger-solid",
  info: "bg-status-info-solid",
};

const TONE_ICON_CLASS: Record<ToastTone, string> = {
  success: "text-status-success-text",
  warning: "text-status-warning-text",
  danger: "text-status-danger-text",
  info: "text-status-info-text",
};

function ToneIcon({ tone }: { tone: ToastTone }) {
  const cls = cn("mt-0.5 h-4 w-4 shrink-0", TONE_ICON_CLASS[tone]);
  if (tone === "success") {
    return <CheckCircle2 className={cls} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (tone === "warning") {
    return <AlertTriangle className={cls} strokeWidth={1.5} aria-hidden="true" />;
  }
  if (tone === "danger") {
    return <AlertCircle className={cls} strokeWidth={1.5} aria-hidden="true" />;
  }
  return <Info className={cls} strokeWidth={1.5} aria-hidden="true" />;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (opts: ToastOptions) => {
      const tone: ToastTone = opts.tone ?? "info";
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setItems((prev) => [...prev.slice(-4), { ...opts, id, tone }]);

      // Errors persist until explicitly dismissed; other tones auto-dismiss in 5s.
      if (tone !== "danger") {
        const timer = setTimeout(() => {
          dismiss(id);
        }, 5000);
        timersRef.current.set(id, timer);
      }
    },
    [dismiss]
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed right-4 bottom-4 left-4 z-(--z-toast) flex flex-col items-end gap-2 sm:left-auto sm:w-full sm:max-w-[360px]"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {items.map((item) => (
          <div
            key={item.id}
            role={item.tone === "danger" ? "alert" : "status"}
            className="pointer-events-auto relative flex w-full items-start gap-3 overflow-hidden rounded-md border border-border-default bg-surface-elevated p-3 pl-4 shadow-popover"
          >
            <span
              className={cn(
                "absolute inset-y-0 left-0 w-[3px]",
                TONE_BAR_CLASS[item.tone]
              )}
              aria-hidden="true"
            />
            <ToneIcon tone={item.tone} />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium leading-[1.35] text-foreground">
                {item.title}
              </p>
              {item.description ? (
                <p className="mt-0.5 text-[12px] leading-[1.45] text-foreground-secondary">
                  {item.description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
