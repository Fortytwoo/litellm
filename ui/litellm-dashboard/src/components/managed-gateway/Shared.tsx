"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ChevronsUpDown, Copy, Maximize2, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { gateway, obj, str, type Json, type Row } from "@/lib/http/managedGateway";
import { ApiError, type HttpMethod, type QueryParams } from "@/lib/http/client";
import { cn } from "@/lib/cva.config";
import { useCopy, type CopyKey } from "./locale";

interface Session {
  me: Row;
  snapshot: Row;
  write: (operation: string, body: unknown, method?: HttpMethod) => Promise<Row>;
}
export const GatewaySession = createContext<Session | null>(null);
export function useGateway() {
  const value = useContext(GatewaySession);
  if (!value) throw new Error("GatewaySession required");
  return value;
}
export function useGatewayQuery(operation: string, query?: QueryParams, enabled = true) {
  return useQuery({
    queryKey: ["gateway", operation, query],
    queryFn: ({ signal }) => gateway(operation, { query, signal }),
    enabled,
    retry: false,
    staleTime: 15000,
  });
}
const revisionSources: Partial<Record<string, string>> = {
  "model-config": "model-config",
  "model-key-rotate": "model-config",
  policy: "policy",
  "bulk-bindings": "policy",
  "yuntu-account-state": "yuntu-account-catalog",
  "yuntu-account-grants-batch": "yuntu-account-catalog",
};

export function useWriter(csrf: string) {
  const cache = useQueryClient();
  return async (operation: string, body: unknown, method: HttpMethod = "POST") => {
    let result: Row;
    try {
      result = await gateway(operation, { method, body, csrf });
    } catch (error) {
      const source = Object.hasOwn(revisionSources, operation) ? revisionSources[operation] : undefined;
      if (source && error instanceof ApiError && error.status === 409) {
        await cache.invalidateQueries({ queryKey: ["gateway", source] });
      }
      throw error;
    }
    await cache.invalidateQueries({ queryKey: ["gateway"] });
    return result;
  };
}
export function useAction(conflictMessage: CopyKey = "conflict") {
  const t = useCopy();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 409 ? t(conflictMessage) : t("error"));
    } finally {
      setPending(false);
    }
  };
  return { pending, error, run };
}
export function Notice({ error }: { error: unknown }) {
  const t = useCopy();
  return error ? (
    <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
      {typeof error === "string" ? error : t("error")}
    </p>
  ) : null;
}
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}
export function TextField({
  label,
  value,
  onChange,
  type = "text",
  required = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label}>
      <Input
        type={type}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        placeholder={placeholder}
      />
    </Field>
  );
}
export function Enabled({ checked, onChange }: { checked: boolean; onChange: (b: boolean) => void }) {
  const t = useCopy();
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {t("enabled")}
    </label>
  );
}
export const gridOverlayContainer = {
  get current() {
    const element = typeof document === "undefined" ? null : document.fullscreenElement;
    return element && element instanceof HTMLElement ? element : null;
  },
};

export function Modal({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl" portalContainer={gridOverlayContainer}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function JsonView({ value }: { value: Json | undefined }) {
  return (
    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted p-4 text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}
export interface Column {
  key: string;
  label: string;
  className?: string;
  render?: (row: Row) => ReactNode;
  copyValue?: (row: Row) => string;
  numeric?: boolean;
  hidden?: boolean;
}
interface ManagementGrid {
  searchLabel: string;
  tableClassName?: string;
}
export function Grid({
  columns,
  data,
  actions,
  serverPages = false,
  management,
}: {
  columns: Column[];
  data: Row[];
  actions?: (row: Row) => ReactNode;
  serverPages?: boolean;
  management?: ManagementGrid;
}) {
  const t = useCopy();
  function cell(row: Row, column: Column) {
    if (column.render) return column.render(row);
    const value = row[column.key];
    if (typeof value === "boolean") return t(value ? "enabled" : "disabled");
    return str(value);
  }
  const ref = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState({ key: "", descending: false });
  const direction = sort.descending ? "descending" : "ascending";
  const DirectionIcon = sort.descending ? ArrowDown : ArrowUp;
  const shownColumns = columns.filter((column) => !column.hidden);
  const numericSort = columns.find((column) => column.key === sort.key)?.numeric;
  const filtered = data.filter(
    (row) => !filter || JSON.stringify(row).toLocaleLowerCase().includes(filter.toLocaleLowerCase()),
  );
  const sorted = sort.key
    ? [...filtered].sort((a, b) => {
        const left = a[sort.key];
        const right = b[sort.key];
        const order = sort.descending ? -1 : 1;
        if (numericSort) {
          if (typeof left !== "number") return typeof right === "number" ? 1 : 0;
          if (typeof right !== "number") return -1;
          return (left - right) * order;
        }
        return String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true }) * order;
      })
    : filtered;
  const current = Math.min(page, Math.max(0, Math.ceil(sorted.length / 20) - 1));
  const shown = serverPages ? sorted : sorted.slice(current * 20, (current + 1) * 20);
  const searchLabel = management?.searchLabel ?? t("filter");
  function changeFilter(value: string) {
    setFilter(value);
    setPage(0);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        [
          columns.map((c) => c.label).join("\t"),
          ...sorted.map((r) =>
            columns.map((c) => (c.copyValue?.(r) ?? String(r[c.key] ?? "")).replaceAll(/[\t\r\n]/g, " ")).join("\t"),
          ),
        ].join("\n"),
      );
      toast.success(t("copied"));
    } catch {
      toast.error(t("error"));
    }
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await ref.current?.requestFullscreen();
    } catch {
      toast.error(t("error"));
    }
  }
  return (
    <div
      ref={ref}
      className={cn(
        "group/table relative min-w-0 border fullscreen:overflow-auto",
        management ? "rounded-xl bg-card shadow-xs" : "space-y-3 rounded-lg bg-background p-4",
      )}
    >
      <div
        className={cn(
          "flex items-center gap-3",
          management ? "flex-wrap justify-between border-b px-3 py-3 sm:px-4" : "pr-24",
        )}
      >
        <div className={cn("relative min-w-0 flex-1", management && "basis-48 sm:max-w-sm")}>
          {management && (
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
          )}
          <Input
            ref={filterRef}
            aria-label={searchLabel}
            placeholder={searchLabel}
            value={filter}
            className={management ? "pr-9 pl-9" : undefined}
            onChange={(e) => changeFilter(e.target.value)}
          />
          {management && filter && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-1/2 right-1 -translate-y-1/2"
              aria-label={t("clearSearch")}
              onClick={() => {
                changeFilter("");
                filterRef.current?.focus();
              }}
            >
              <X aria-hidden="true" />
            </Button>
          )}
        </div>
        <div className={cn("flex shrink-0 items-center gap-2", management && "ml-auto")}>
          <span className="shrink-0 text-xs text-muted-foreground" role={management && filter ? "status" : undefined}>
            {t("total")} {filtered.length}
          </span>
          <div
            className={cn(
              "flex gap-1",
              !management &&
                "absolute top-4 right-4 opacity-0 transition-opacity hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
            )}
          >
            <Button variant="ghost" size="icon" aria-label={t("copy")} title={t("copy")} onClick={copy}>
              <Copy size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("fullscreen")}
              title={t("fullscreen")}
              onClick={fullscreen}
            >
              <Maximize2 size={16} />
            </Button>
          </div>
        </div>
      </div>
      <Table className={management ? cn("min-w-[36rem]", management.tableClassName) : undefined}>
        <TableHeader className={management ? "bg-muted/45" : undefined}>
          <TableRow>
            {shownColumns.map((c) => {
              const SortIcon = sort.key === c.key ? DirectionIcon : ChevronsUpDown;
              return (
                <TableHead
                  key={c.key}
                  aria-sort={sort.key === c.key ? direction : "none"}
                  className={cn(management && "h-11 px-4 text-xs text-muted-foreground", c.className)}
                >
                  <button
                    type="button"
                    className={
                      management
                        ? "inline-flex items-center gap-1 rounded-sm py-1.5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                        : "text-left"
                    }
                    onClick={() => setSort({ key: c.key, descending: sort.key === c.key && !sort.descending })}
                  >
                    {c.label}
                    {management && <SortIcon aria-hidden="true" className="size-3" />}
                  </button>
                </TableHead>
              );
            })}
            {actions && (
              <TableHead className={management ? "w-px px-4 text-right text-xs text-muted-foreground" : undefined}>
                {t("actions")}
              </TableHead>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((row, i) => (
            <TableRow key={str(row.id) || str(row.subject) || str(row.account_ref) || str(row.name) || i}>
              {shownColumns.map((c) => (
                <TableCell
                  key={c.key}
                  className={cn(
                    "max-w-lg whitespace-normal break-words",
                    management && "px-4 py-2.5 first:font-medium",
                    c.className,
                  )}
                >
                  {cell(row, c)}
                </TableCell>
              ))}
              {actions && (
                <TableCell className={management ? "px-4 py-2.5" : undefined}>
                  <div className={cn("flex gap-2", management ? "justify-end" : "flex-wrap")}>{actions(row)}</div>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!shown.length && (
        <p className={cn("text-sm text-muted-foreground", management ? "px-4 py-9 text-center" : "p-4")}>
          {t(management && filter ? "noSearchResults" : "empty")}
        </p>
      )}
      {!serverPages && (!management || sorted.length > 20) && (
        <div className={cn("flex items-center justify-end gap-3 text-xs", management && "border-t px-4 py-3")}>
          <Button variant="outline" disabled={current === 0} onClick={() => setPage(current - 1)}>
            {t("previous")}
          </Button>
          {current + 1} / {Math.max(1, Math.ceil(sorted.length / 20))}
          <Button variant="outline" disabled={(current + 1) * 20 >= sorted.length} onClick={() => setPage(current + 1)}>
            {t("next")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Recurses only over schema declarations; missing output schemas stay explicit. */
export function Schema({ value, depth = 0 }: { value: Json | undefined; depth?: number }) {
  const t = useCopy();
  const schema = obj(value);
  if (!Object.keys(schema).length) return <p className="text-sm text-muted-foreground">{t("noSchema")}</p>;
  if (depth > 12) return <JsonView value={schema} />;
  return (
    <div className="space-y-2 border-l pl-3 text-sm">
      <p className="font-mono text-xs">
        {str(schema.type) || str(schema.$ref)} {schema.enum && JSON.stringify(schema.enum)}
      </p>
      {schema.description && <p className="text-muted-foreground">{str(schema.description)}</p>}
      {Object.entries(obj(schema.properties)).map(([name, field]) => (
        <details key={name} open={depth < 1}>
          <summary className="cursor-pointer py-1 font-medium">
            {name}{" "}
            <span className="text-xs text-muted-foreground">
              {Array.isArray(schema.required) && schema.required.includes(name) ? t("required") : t("optional")}
            </span>
          </summary>
          <Schema value={field} depth={depth + 1} />
        </details>
      ))}
      {schema.items && <Schema value={schema.items} depth={depth + 1} />}
      {["anyOf", "oneOf", "allOf"].map((key) =>
        Array.isArray(schema[key]) ? (
          <div key={key}>
            <span className="font-mono">{key}</span>
            {schema[key].map((child, i) => (
              <Schema key={i} value={child} depth={depth + 1} />
            ))}
          </div>
        ) : null,
      )}
      {Object.entries(schema).filter(
        ([key]) =>
          !["type", "description", "properties", "required", "items", "anyOf", "oneOf", "allOf", "enum"].includes(key),
      ).length > 0 && (
        <JsonView
          value={Object.fromEntries(
            Object.entries(schema).filter(([key]) => !["properties", "items", "anyOf", "oneOf", "allOf"].includes(key)),
          )}
        />
      )}
    </div>
  );
}
