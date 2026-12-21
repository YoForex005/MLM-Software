"use client";

import { useRef, useState } from "react";
import { AlertCircle, FileText, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/cn";

export interface FileDropzoneProps {
  accept: string;
  maxBytes: number;
  helperText: string;
  file: File | null;
  onFileChange: (file: File | null) => void;
  error?: string;
  disabled?: boolean;
  className?: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileDropzone({
  accept,
  maxBytes,
  helperText,
  file,
  onFileChange,
  error,
  disabled = false,
  className,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = error ?? localError;

  function handleCandidate(candidate: File | null) {
    if (!candidate) {
      setLocalError(null);
      onFileChange(null);
      return;
    }
    if (candidate.size > maxBytes) {
      setLocalError(
        `File exceeds maximum size of ${formatBytes(maxBytes)}.`
      );
      onFileChange(null);
      return;
    }
    setLocalError(null);
    onFileChange(candidate);
  }

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <div
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (disabled) return;
          const dropped = event.dataTransfer.files?.[0] ?? null;
          handleCandidate(dropped);
        }}
        className={cn(
          "flex flex-col items-center justify-center rounded-md border border-dashed px-4 py-6 text-center transition-colors",
          disabled
            ? "cursor-not-allowed border-border-default bg-input opacity-48"
            : dragging
              ? "border-border-accent-strong bg-card-selected"
              : displayError
                ? "border-status-danger-border bg-input"
                : "border-border-strong bg-input hover:border-border-accent-strong"
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={(event) => {
            const picked = event.target.files?.[0] ?? null;
            handleCandidate(picked);
            event.target.value = "";
          }}
          className="sr-only"
          aria-label="Upload file"
        />
        <UploadCloud
          className="h-5 w-5 text-foreground-tertiary"
          strokeWidth={1.5}
          aria-hidden="true"
        />
        <p className="mt-2 text-[13px] font-medium text-foreground">
          Drop file here or{" "}
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="text-brand underline-offset-2 hover:underline disabled:pointer-events-none"
          >
            browse
          </button>
        </p>
        <p className="tabular-nums mt-1 text-[12px] text-foreground-tertiary">
          {helperText}
        </p>
      </div>

      {file ? (
        <div className="flex items-center justify-between gap-3 rounded-sm border border-border-default bg-surface-1 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileText
              className="h-4 w-4 shrink-0 text-brand-interactive"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="truncate text-[12.5px] font-medium text-foreground">
                {file.name}
              </p>
              <p className="tabular-nums text-[11.5px] text-foreground-tertiary">
                {formatBytes(file.size)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleCandidate(null)}
            aria-label={`Remove ${file.name}`}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-foreground-tertiary transition-colors hover:bg-hover hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {displayError ? (
        <p
          role="alert"
          className="flex items-start gap-1.5 text-[12px] leading-[1.4] text-status-danger-text"
        >
          <AlertCircle
            className="mt-[1px] h-3.5 w-3.5 shrink-0"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <span>{displayError}</span>
        </p>
      ) : null}
    </div>
  );
}
