"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/cva.config";
import { gridOverlayContainer, Notice, useAction } from "./Shared";
import { useCopy } from "./locale";

export function ManagementHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children}
    </header>
  );
}

export function ManagementData({
  pending,
  error,
  retry,
  children,
}: {
  pending: boolean;
  error: unknown;
  retry: () => void;
  children: ReactNode;
}) {
  const t = useCopy();
  if (error) {
    return (
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <Notice error={typeof error === "string" ? error : t("readFailed")} />
        <Button variant="outline" size="sm" onClick={retry}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (pending) {
    return (
      <p role="status" className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
        {t("loading")}
      </p>
    );
  }
  return children;
}

export function StatusPill({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "positive" | "neutral" | "warning";
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        tone === "positive" &&
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
        tone === "warning" &&
          "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200",
        tone === "neutral" && "border-border bg-muted/60 text-muted-foreground",
      )}
    >
      {children}
    </Badge>
  );
}

export function EnabledStatus({ value }: { value: unknown }) {
  const t = useCopy();
  if (typeof value !== "boolean") return <span className="text-muted-foreground">–</span>;
  return <StatusPill tone={value ? "positive" : "neutral"}>{t(value ? "enabled" : "disabled")}</StatusPill>;
}

export function ConfirmAction({
  title,
  target,
  description,
  onClose,
  onConfirm,
}: {
  title: string;
  target: string;
  description: string;
  onClose: () => void;
  onConfirm: () => Promise<unknown>;
}) {
  const t = useCopy();
  const action = useAction("reviewConflict");
  return (
    <AlertDialog open onOpenChange={(open) => !open && !action.pending && onClose()}>
      <AlertDialogContent portalContainer={gridOverlayContainer}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            <strong className="mb-1 block font-medium break-all text-foreground">{target}</strong>
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <Notice error={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.pending}>{t("cancel")}</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={action.pending}
            onClick={() =>
              action.run(async () => {
                await onConfirm();
                onClose();
              })
            }
          >
            {title}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function DetailCell({
  label,
  values,
  empty,
  preview = values[0],
  monospace = false,
  compact = false,
}: {
  label: string;
  values: string[];
  empty?: string;
  preview?: string;
  monospace?: boolean;
  compact?: boolean;
}) {
  if (!values.length) return <span className="text-sm text-muted-foreground">{empty ?? "–"}</span>;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              "max-w-[min(100%,16rem)] justify-start gap-1.5 px-1.5",
              compact && "-ml-1.5 h-5 text-muted-foreground",
            )}
          />
        }
        aria-label={`${label} · ${values.length > 1 ? values.length : preview}`}
      >
        <span className={cn("truncate text-left font-normal", monospace && "font-mono text-xs")}>{preview}</span>
        {values.length > 1 && <Badge variant="secondary">+{values.length - 1}</Badge>}
        <ChevronDown className="size-3 text-muted-foreground" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        portalContainer={gridOverlayContainer}
        className="max-h-[min(22rem,65dvh)] w-80 max-w-[calc(100vw-2rem)] gap-2 overflow-y-auto"
      >
        <PopoverTitle>{label}</PopoverTitle>
        <ul className={cn("divide-y divide-border text-sm [overflow-wrap:anywhere]", monospace && "font-mono text-xs")}>
          {values.map((value, index) => (
            <li key={`${value}:${index}`} className="py-2 first:pt-0 last:pb-0">
              {value}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function IdentifierCell({ value, label }: { value: string; label: string }) {
  if (!value) return <span className="text-muted-foreground">–</span>;
  if (value.length <= 19) return <span className="font-mono text-xs text-muted-foreground">{value}</span>;
  return (
    <DetailCell label={label} values={[value]} preview={`${value.slice(0, 8)}…${value.slice(-5)}`} monospace compact />
  );
}

export function IdentityCell({ name, identifier, label }: { name: string; identifier: string; label: string }) {
  return (
    <div className="flex min-w-28 max-w-56 flex-col items-start gap-0.5">
      <span className="max-w-full truncate font-medium" title={name}>
        {name || "–"}
      </span>
      {identifier && <IdentifierCell value={identifier} label={label} />}
    </div>
  );
}
