"use client";

import {
  Children,
  Fragment,
  forwardRef,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { AlertCircle, Check, ChevronDown, Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, type = "text", id, className, ...rest },
  ref
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const [revealed, setRevealed] = useState(false);

  const isPassword = type === "password";
  const resolvedType = isPassword ? (revealed ? "text" : "password") : type;
  const describedBy =
    [error ? errorId : null, hint && !error ? hintId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={inputId}
          className="text-[12.5px] font-medium leading-[1.3] text-foreground"
        >
          {label}
        </label>
      ) : null}
      <div className="relative flex w-full items-center">
        <input
          ref={ref}
          id={inputId}
          type={resolvedType}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            "h-[38px] w-full rounded-lg border bg-input px-3 text-[13px] text-foreground placeholder:text-foreground-tertiary transition-colors max-md:h-[44px]",
            error
              ? "border-status-danger-border"
              : "border-border-default hover:border-border-strong focus:border-border-accent-strong",
            isPassword ? "pr-10 max-md:pr-11" : "",
            "disabled:cursor-not-allowed disabled:opacity-48",
            className
          )}
          {...rest}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setRevealed((prev) => !prev)}
            aria-label={revealed ? "Hide password" : "Show password"}
            className="absolute right-1.5 inline-flex h-7 w-7 items-center justify-center rounded-md text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground max-md:right-0 max-md:h-11 max-md:w-11"
          >
            {revealed ? (
              <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Eye className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        ) : null}
      </div>
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 text-[12px] leading-[1.4] text-status-danger-text"
        >
          <AlertCircle
            className="mt-[1px] h-3.5 w-3.5 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p
          id={hintId}
          className="text-[12px] leading-[1.4] text-foreground-tertiary"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

interface ParsedSelectOption {
  value: string;
  label: string;
  disabled: boolean;
}

function extractNodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") {
    return "";
  }
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(extractNodeText).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

function parseSelectOptions(children: ReactNode): ParsedSelectOption[] {
  const options: ParsedSelectOption[] = [];

  const visit = (nodes: ReactNode) => {
    Children.toArray(nodes).forEach((child) => {
      if (!isValidElement<{ value?: string | number | readonly string[]; disabled?: boolean; children?: ReactNode }>(child)) {
        return;
      }
      if (child.type === Fragment || child.type === "optgroup") {
        visit(child.props.children);
        return;
      }
      if (child.type === "option") {
        const label = extractNodeText(child.props.children);
        const rawValue = child.props.value;
        const resolvedValue =
          rawValue === undefined
            ? label
            : Array.isArray(rawValue)
              ? String(rawValue[0] ?? "")
              : String(rawValue);
        options.push({
          value: resolvedValue,
          label,
          disabled: Boolean(child.props.disabled),
        });
      }
    });
  };

  visit(children);
  return options;
}

function normalizeSelectValue(
  raw: string | number | readonly string[] | undefined
): string {
  if (raw === undefined) return "";
  return Array.isArray(raw) ? String(raw[0] ?? "") : String(raw);
}

function findNextEnabledIndex(
  options: ParsedSelectOption[],
  startIndex: number,
  step: 1 | -1
): number {
  if (options.length === 0) return -1;
  for (let offset = 1; offset <= options.length; offset++) {
    const idx = (startIndex + step * offset + options.length) % options.length;
    if (!options[idx]?.disabled) return idx;
  }
  return -1;
}

function noopChange() {
  // No-op listener to keep hidden native ref element synced without React warnings.
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  function Select(
    {
      label,
      error,
      hint,
      id,
      className,
      style,
      children,
      value,
      defaultValue,
      onChange,
      disabled,
      name,
      required,
      autoFocus,
      "aria-label": ariaLabel,
      "aria-labelledby": ariaLabelledBy,
      "aria-describedby": ariaDescribedByProp,
    },
    ref
  ) {
    const generatedId = useId();
    const selectId = id ?? generatedId;
    const listboxId = `${selectId}-listbox`;
    const errorId = `${selectId}-error`;
    const hintId = `${selectId}-hint`;
    const describedBy =
      [error ? errorId : null, hint && !error ? hintId : null, ariaDescribedByProp ?? null]
        .filter(Boolean)
        .join(" ") || undefined;

    const options = useMemo(() => parseSelectOptions(children), [children]);
    const isControlled = value !== undefined;
    const [internalValue, setInternalValue] = useState<string>(() =>
      defaultValue !== undefined
        ? normalizeSelectValue(defaultValue)
        : (options[0]?.value ?? "")
    );
    const currentValue = isControlled
      ? normalizeSelectValue(value)
      : internalValue;

    const selectedIndex = options.findIndex((opt) => opt.value === currentValue);
    const selectedOption =
      selectedIndex >= 0 ? options[selectedIndex] : options[0];

    const [open, setOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const rootRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
      if (!open) return;

      function handleOutside(event: MouseEvent) {
        if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
          setOpen(false);
        }
      }

      function handleDocumentKey(event: KeyboardEvent) {
        if (event.key === "Escape") {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }

      document.addEventListener("mousedown", handleOutside);
      document.addEventListener("keydown", handleDocumentKey);
      return () => {
        document.removeEventListener("mousedown", handleOutside);
        document.removeEventListener("keydown", handleDocumentKey);
      };
    }, [open]);

    useEffect(() => {
      if (!open || activeIndex < 0) return;
      const itemEl = document.getElementById(`${listboxId}-opt-${activeIndex}`);
      itemEl?.scrollIntoView({ block: "nearest" });
    }, [open, activeIndex, listboxId]);

    function openMenu() {
      if (disabled || options.length === 0) return;
      const initialIdx =
        selectedIndex >= 0 && !options[selectedIndex]?.disabled
          ? selectedIndex
          : options.findIndex((opt) => !opt.disabled);
      setActiveIndex(initialIdx);
      setOpen(true);
    }

    function selectOption(opt: ParsedSelectOption) {
      if (opt.disabled) return;
      if (!isControlled) {
        setInternalValue(opt.value);
      }
      if (onChange) {
        const syntheticEvent = {
          target: { value: opt.value, name: name ?? "" },
          currentTarget: { value: opt.value, name: name ?? "" },
        } as unknown as ChangeEvent<HTMLSelectElement>;
        onChange(syntheticEvent);
      }
      setOpen(false);
      triggerRef.current?.focus();
    }

    function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
      if (disabled) return;
      if (!open) {
        if (
          event.key === "ArrowDown" ||
          event.key === "ArrowUp" ||
          event.key === "Enter" ||
          event.key === " "
        ) {
          event.preventDefault();
          openMenu();
        }
        return;
      }

      switch (event.key) {
        case "Escape":
          event.preventDefault();
          setOpen(false);
          triggerRef.current?.focus();
          break;
        case "ArrowDown":
          event.preventDefault();
          setActiveIndex((prev) => findNextEnabledIndex(options, prev, 1));
          break;
        case "ArrowUp":
          event.preventDefault();
          setActiveIndex((prev) =>
            findNextEnabledIndex(options, prev >= 0 ? prev : 0, -1)
          );
          break;
        case "Home": {
          event.preventDefault();
          const first = options.findIndex((opt) => !opt.disabled);
          if (first >= 0) setActiveIndex(first);
          break;
        }
        case "End": {
          event.preventDefault();
          for (let i = options.length - 1; i >= 0; i--) {
            if (!options[i]?.disabled) {
              setActiveIndex(i);
              break;
            }
          }
          break;
        }
        case "Enter":
        case " ": {
          event.preventDefault();
          const candidate = activeIndex >= 0 ? options[activeIndex] : undefined;
          if (candidate && !candidate.disabled) {
            selectOption(candidate);
          }
          break;
        }
        case "Tab":
          setOpen(false);
          break;
      }
    }

    return (
      <div className="flex w-full flex-col gap-1.5">
        {label ? (
          <label
            htmlFor={selectId}
            className="text-[12.5px] font-medium leading-[1.3] text-foreground"
          >
            {label}
          </label>
        ) : null}
        <div ref={rootRef} className="relative w-full">
          <select
            ref={ref}
            hidden
            aria-hidden="true"
            tabIndex={-1}
            name={name}
            disabled={disabled}
            value={currentValue}
            onChange={onChange ?? noopChange}
          >
            {options.map((opt, idx) => (
              <option key={`${opt.value}-${idx}`} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            ref={triggerRef}
            type="button"
            id={selectId}
            role="combobox"
            aria-controls={listboxId}
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-activedescendant={
              open && activeIndex >= 0
                ? `${listboxId}-opt-${activeIndex}`
                : undefined
            }
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            aria-required={required || undefined}
            disabled={disabled}
            autoFocus={autoFocus}
            style={style}
            onClick={() => (open ? setOpen(false) : openMenu())}
            onKeyDown={handleKeyDown}
            className={cn(
              "flex h-[38px] w-full items-center justify-between gap-2 rounded-lg border bg-input px-3 text-left text-[13px] text-foreground transition-colors max-md:h-[44px]",
              error
                ? "border-status-danger-border"
                : open
                  ? "border-border-accent-strong"
                  : "border-border-default hover:border-border-strong focus:border-border-accent-strong",
              "disabled:cursor-not-allowed disabled:opacity-48",
              className
            )}
          >
            <span className="min-w-0 flex-1 truncate">
              {selectedOption ? selectedOption.label : ""}
            </span>
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-foreground-tertiary transition-transform duration-150",
                open ? "rotate-180" : ""
              )}
              strokeWidth={1.5}
              aria-hidden="true"
            />
          </button>

          {open ? (
            <ul
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel ?? label}
              className="absolute left-0 z-(--z-popover) mt-1.5 max-h-60 w-full min-w-[168px] overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-1.5 shadow-popover"
            >
              {options.map((opt, idx) => {
                const isSelected = opt.value === currentValue;
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={`${opt.value}-${idx}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      disabled={opt.disabled}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => {
                        if (!opt.disabled) setActiveIndex(idx);
                      }}
                      onClick={() => selectOption(opt)}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors",
                        opt.disabled
                          ? "cursor-not-allowed opacity-48"
                          : isSelected
                            ? "bg-active font-medium text-foreground"
                            : isActive
                              ? "bg-hover text-foreground"
                              : "text-foreground-secondary hover:bg-hover hover:text-foreground"
                      )}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected ? (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-brand-interactive"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        {error ? (
          <p
            id={errorId}
            role="alert"
            className="flex items-start gap-1.5 text-[12px] leading-[1.4] text-status-danger-text"
          >
            <AlertCircle
              className="mt-[1px] h-3.5 w-3.5 shrink-0"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span>{error}</span>
          </p>
        ) : hint ? (
          <p
            id={hintId}
            className="text-[12px] leading-[1.4] text-foreground-tertiary"
          >
            {hint}
          </p>
        ) : null}
      </div>
    );
  }
);
