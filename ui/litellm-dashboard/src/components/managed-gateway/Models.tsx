"use client";

import { useState } from "react";
import { Ellipsis, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { rows, str, strings, type Row } from "@/lib/http/managedGateway";
import {
  type Column,
  Enabled,
  Field,
  Grid,
  gridOverlayContainer,
  Modal,
  Notice,
  TextField,
  useAction,
  useGateway,
  useGatewayQuery,
} from "./Shared";
import {
  ConfirmAction,
  DetailCell,
  EnabledStatus,
  IdentityCell,
  ManagementData,
  ManagementHeading,
} from "./Management";
import { useCopy } from "./locale";
import { formatMoney } from "@/utils/currency";
import { CnyInput } from "@/components/shared/CnyInput";

const money = (value: unknown): string => formatMoney(typeof value === "number" ? value : null);
const modelPage = {
  apis: { title: "apis", create: "addApi", edit: "editApi", search: "searchApis" },
  models: { title: "models", create: "add", edit: "models", search: "search" },
  users: { title: "grants", create: "addModelGrant", edit: "editModelGrant", search: "searchModelGrants" },
} as const;
type ModelKind = keyof typeof modelPage;

export function Models({ kind }: { kind: ModelKind }) {
  const t = useCopy();
  const { snapshot, write } = useGateway();
  const query = useGatewayQuery("model-config");
  const directory = useGatewayQuery("model-members", undefined, kind === "users");
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [rotating, setRotating] = useState<{ row: Row; revision: Row["revision"] | undefined } | null>(null);
  const canWrite = strings(snapshot.permissions).includes("models.write");
  const incomplete = !Array.isArray(query.data?.[kind]) || query.data?.revision == null;
  const readError = query.error || (!query.isPending && incomplete ? t("readFailed") : null);
  const copy = modelPage[kind];
  const columnSets: Record<typeof kind, Column[]> = {
    apis: [
      {
        key: "label",
        label: t("name"),
        render: (row) => <IdentityCell name={str(row.label)} identifier={str(row.id)} label={t("id")} />,
      },
      { key: "id", label: t("id"), hidden: true },
      { key: "provider", label: t("provider"), className: "whitespace-nowrap" },
      {
        key: "base_url",
        label: t("base"),
        render: (row) => (
          <DetailCell label={t("base")} values={str(row.base_url) ? [str(row.base_url)] : []} monospace />
        ),
      },
      { key: "enabled", label: t("status"), render: (row) => <EnabledStatus value={row.enabled} /> },
    ],
    models: [
      { key: "label", label: t("name") },
      { key: "id", label: t("id") },
      { key: "api_id", label: t("api") },
      { key: "upstream_model", label: t("upstream") },
      { key: "context_window", label: t("context") },
      { key: "max_output_tokens", label: t("maxOutput") },
      { key: "enabled", label: t("enabled") },
    ],
    users: [
      {
        key: "label",
        label: t("owner"),
        render: (row) => <IdentityCell name={str(row.label)} identifier={str(row.subject)} label={t("subject")} />,
      },
      { key: "subject", label: t("subject"), hidden: true },
      {
        key: "models",
        label: t("authorizedModels"),
        render: (row) => (
          <DetailCell label={t("authorizedModels")} values={strings(row.models)} empty={t("noModelsGranted")} />
        ),
      },
      {
        key: "max_budget",
        label: t("budget"),
        className: "whitespace-nowrap text-right tabular-nums",
        numeric: true,
        render: (row) => money(row.max_budget),
        copyValue: (row) => money(row.max_budget),
      },
      {
        key: "spend",
        label: t("spend"),
        className: "whitespace-nowrap text-right tabular-nums",
        numeric: true,
        render: (row) => money(row.spend),
        copyValue: (row) => money(row.spend),
      },
      { key: "enabled", label: t("status"), render: (row) => <EnabledStatus value={row.enabled} /> },
    ],
  };
  const columns = columnSets[kind];
  return (
    <div className="space-y-5">
      <ManagementHeading title={t(copy.title)}>
        {canWrite && (
          <Button
            disabled={query.isPending || !!readError}
            onClick={() => {
              setEditing({ enabled: true });
              setCreating(true);
            }}
          >
            <Plus aria-hidden="true" />
            {t(copy.create)}
          </Button>
        )}
      </ManagementHeading>
      <ManagementData pending={query.isPending} error={readError} retry={() => void query.refetch()}>
        <Grid
          data={rows(query.data?.[kind])}
          columns={columns}
          management={{
            searchLabel: t(copy.search),
            tableClassName: kind === "users" ? "min-w-[49rem]" : undefined,
          }}
          actions={
            canWrite
              ? (row) => (
                  <>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setEditing(row);
                        setCreating(false);
                      }}
                    >
                      {t("edit")}
                    </Button>
                    {kind === "users" && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={<Button variant="ghost" size="icon-sm" aria-label={t("keyActions")} />}
                        >
                          <Ellipsis aria-hidden="true" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-max" portalContainer={gridOverlayContainer}>
                          <DropdownMenuItem onClick={() => setRotating({ row, revision: query.data?.revision })}>
                            {t("rotate")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </>
                )
              : undefined
          }
        />
      </ManagementData>
      {editing && query.data && (
        <ModelForm
          key={`${kind}-${str(editing.id) || str(editing.subject)}-${creating}`}
          kind={kind}
          initial={editing}
          creating={creating}
          config={query.data}
          configError={readError}
          reloadConfig={() => void query.refetch()}
          members={rows(directory.data?.members)}
          directory={directory}
          onClose={() => setEditing(null)}
        />
      )}
      {rotating && (
        <ConfirmAction
          title={t("rotate")}
          target={str(rotating.row.label) || str(rotating.row.subject)}
          description={t("rotateConsequence")}
          onClose={() => setRotating(null)}
          onConfirm={() => write("model-key-rotate", { subject: rotating.row.subject, revision: rotating.revision })}
        />
      )}
    </div>
  );
}

function ModelForm({
  kind,
  initial,
  config,
  configError,
  reloadConfig,
  members,
  directory,
  creating,
  onClose,
}: {
  kind: ModelKind;
  initial: Row;
  config: Row;
  configError: unknown;
  reloadConfig: () => void;
  members: Row[];
  directory: ReturnType<typeof useGatewayQuery>;
  creating: boolean;
  onClose: () => void;
}) {
  const t = useCopy();
  const { write } = useGateway();
  const action = useAction("reviewConflict");
  const [data, setData] = useState<Row>({ provider: "openai", ...initial });
  const [revision] = useState(config.revision);
  const [identifier, setIdentifier] = useState(str(initial.id) || str(initial.subject));
  const [key, setKey] = useState("");
  const title = t(modelPage[kind][creating ? "create" : "edit"]);
  const needsDirectory = kind === "users" && creating;
  const directoryError =
    needsDirectory &&
    (directory.error || (!directory.isPending && !Array.isArray(directory.data?.members) ? t("readFailed") : null));
  const catalogError = configError || (kind === "users" && !Array.isArray(config.models) ? t("readFailed") : null);
  const grantedMembers = new Set(rows(config.users).map((row) => str(row.subject)));
  const memberChoices = needsDirectory ? members.filter((member) => !grantedMembers.has(str(member.subject))) : members;
  const duplicateApi = creating && kind === "apis" && rows(config.apis).some((api) => api.id === identifier);
  const missingMember = needsDirectory && !memberChoices.some((member) => member.subject === identifier);
  const change = (name: string, value: string | boolean | number | string[]) =>
    setData((prev) => ({ ...prev, [name]: value }));
  const field = (name: string, label: string, numeric = false) => (
    <TextField
      key={name}
      label={label}
      required
      value={str(data[name])}
      type={numeric ? "number" : "text"}
      onChange={(v) => change(name, numeric ? Number(v) : v)}
    />
  );
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (catalogError || duplicateApi || missingMember) return;
    await action.run(async () => {
      function payloadForKind(): Row {
        const common = { label: data.label ?? "", enabled: data.enabled === true };
        if (kind === "apis")
          return {
            ...common,
            base_url: data.base_url ?? "",
            provider: data.provider ?? "openai",
            protocol: data.protocol ?? "openai",
            ...(key ? { api_key: key } : {}),
          };
        if (kind === "models")
          return {
            ...common,
            api_id: data.api_id ?? "",
            upstream_model: data.upstream_model ?? "",
            context_window: data.context_window ?? 0,
            max_output_tokens: data.max_output_tokens ?? 0,
            protocol: data.protocol ?? "openai",
          };
        return {
          ...common,
          models: strings(data.models),
          ...Object.fromEntries(
            ["max_budget", "rpm_limit", "tpm_limit"].map((k) => [
              k,
              data[k] === "" || data[k] === undefined ? null : data[k],
            ]),
          ),
        };
      }
      const payload = payloadForKind();
      const change = { kind, id: identifier, data: payload, revision };
      await write("model-config", change, "PUT");
      onClose();
    });
  }
  return (
    <Modal title={title} open onClose={() => !action.pending && onClose()}>
      <ManagementData
        pending={needsDirectory && directory.isPending}
        error={catalogError || directoryError}
        retry={catalogError ? reloadConfig : () => void directory.refetch()}
      >
        <form onSubmit={save} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {kind === "users" ? (
              <Field label={t("owner")}>
                <select
                  aria-label={t("owner")}
                  className="rounded-md border bg-background p-2"
                  disabled={!creating}
                  required
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    change("label", str(memberChoices.find((m) => m.subject === e.target.value)?.label));
                  }}
                >
                  <option value="">
                    {t(needsDirectory && !memberChoices.length ? "noMemberGrantChoices" : "select")}
                  </option>
                  {memberChoices.map((m) => (
                    <option key={str(m.subject)} value={str(m.subject)}>
                      {str(m.label)}
                    </option>
                  ))}
                  {!creating && !memberChoices.some((m) => m.subject === identifier) && (
                    <option value={identifier}>{str(initial.label)}</option>
                  )}
                </select>
              </Field>
            ) : (
              <Field label={t("id")}>
                <input
                  className="rounded-md border p-2"
                  required
                  disabled={!creating}
                  pattern="[a-z][a-z0-9_\-]{0,63}"
                  value={identifier}
                  aria-invalid={duplicateApi || undefined}
                  aria-describedby={duplicateApi ? "managed-api-id-error" : undefined}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
                {duplicateApi && (
                  <span role="alert" id="managed-api-id-error" className="text-sm text-destructive">
                    {t("duplicateApi")}
                  </span>
                )}
              </Field>
            )}
            {field("label", t("name"))}
          </div>
          {kind === "apis" && (
            <>
              {field("base_url", t("base"))}
              <div className="grid gap-4 sm:grid-cols-2">
                {field("provider", t("provider"))}
                <Field label={t("protocol")}>
                  <select
                    className="rounded-md border bg-background p-2"
                    value={str(data.protocol) || "openai"}
                    onChange={(e) => change("protocol", e.target.value)}
                  >
                    <option value="openai">OpenAI</option>
                    <option value="messages">Anthropic Messages</option>
                  </select>
                </Field>
              </div>
              <TextField
                label={t("apiKey")}
                type="password"
                value={key}
                required={creating}
                placeholder={creating ? undefined : t("retainApiKey")}
                onChange={setKey}
              />
            </>
          )}
          {kind === "models" && (
            <>
              <Field label={t("api")}>
                <select
                  required
                  className="rounded-md border p-2"
                  value={str(data.api_id)}
                  onChange={(e) => change("api_id", e.target.value)}
                >
                  <option value="">{t("select")}</option>
                  {rows(config.apis).map((api) => (
                    <option key={str(api.id)} value={str(api.id)}>
                      {str(api.label)}
                    </option>
                  ))}
                </select>
              </Field>
              {field("upstream_model", t("upstream"))}
              {field("context_window", t("context"), true)}
              {field("max_output_tokens", t("maxOutput"), true)}
            </>
          )}
          {kind === "models" && (
            <Field label={t("protocol")}>
              <select
                className="rounded-md border p-2"
                value={str(data.protocol) || "openai"}
                onChange={(e) => change("protocol", e.target.value)}
              >
                <option value="openai">OpenAI</option>
                <option value="messages">Anthropic Messages</option>
              </select>
            </Field>
          )}
          {kind === "users" && (
            <>
              <ModelChoices
                catalog={rows(config.models)}
                selected={strings(data.models)}
                onChange={(models) => change("models", models)}
              />
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={t("budget")}>
                  <CnyInput
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    usdValue={typeof data.max_budget === "number" ? data.max_budget : null}
                    onUsdChange={(value) => change("max_budget", value ?? "")}
                  />
                </Field>
                {["rpm_limit", "tpm_limit"].map((name, i) => (
                  <TextField
                    key={name}
                    label={t((["rpm", "tpm"] as const)[i])}
                    type="number"
                    value={str(data[name])}
                    onChange={(v) => change(name, v === "" ? "" : Number(v))}
                  />
                ))}
              </div>
            </>
          )}
          <Enabled checked={data.enabled === true} onChange={(v) => change("enabled", v)} />
          <Notice error={action.error} />
          <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-popover pt-3">
            <Button type="button" variant="outline" disabled={action.pending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={action.pending || duplicateApi || missingMember}>
              {t("save")}
            </Button>
          </div>
        </form>
      </ManagementData>
    </Modal>
  );
}

function ModelChoices({
  catalog,
  selected,
  onChange,
}: {
  catalog: Row[];
  selected: string[];
  onChange: (models: string[]) => void;
}) {
  const t = useCopy();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const choices = catalog.map((model) => ({ id: str(model.id), name: str(model.label) || str(model.id) }));
  const ids = new Set(choices.map((model) => model.id));
  const visible = [...choices, ...selected.filter((id) => !ids.has(id)).map((id) => ({ id, name: id }))].filter(
    ({ id, name }) => id.toLocaleLowerCase().includes(query) || name.toLocaleLowerCase().includes(query),
  );
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border px-3 pb-3">
      <legend className="px-1 text-sm font-medium">{t("authorizedModels")}</legend>
      <div className="flex items-center gap-3">
        <Input
          aria-label={t("searchModelOptions")}
          placeholder={t("searchModelOptions")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <span role="status" className="shrink-0 text-xs text-muted-foreground">
          {selected.length ? `${t("selected")} ${selected.length}` : t("noModelsGranted")}
        </span>
      </div>
      {visible.length ? (
        <div className="grid max-h-48 gap-0.5 overflow-auto sm:grid-cols-2">
          {visible.map(({ id, name }) => (
            <label key={id} className="flex items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50">
              <input
                type="checkbox"
                className="mt-1"
                checked={selected.includes(id)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...selected, id] : selected.filter((entry) => entry !== id))
                }
              />
              <span className="[overflow-wrap:anywhere]">{name}</span>
            </label>
          ))}
        </div>
      ) : (
        <p className="px-2 py-4 text-sm text-muted-foreground">{t(query ? "noSearchResults" : "empty")}</p>
      )}
    </fieldset>
  );
}

export function Workspace({ usage = false }: { usage?: boolean }) {
  const t = useCopy();
  const self = useGatewayQuery("model-self");
  const accounts = useGatewayQuery("personal-account", undefined, !usage);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const logs = useGatewayQuery("model-usage", { start: start || undefined, end: end || undefined }, usage);
  return (
    <div className="space-y-5">
      <Notice error={self.error || (usage ? logs.error : accounts.error)} />
      <p className="text-sm text-muted-foreground">{t("noKeys")}</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          [t("modelList"), rows(self.data?.models).length],
          [t("spend"), money(self.data?.spend)],
          [t("budget"), money(self.data?.max_budget)],
        ].map(([label, value]) => (
          <div key={str(label)} className="rounded-lg border bg-card p-5">
            <p className="text-sm text-muted-foreground">{str(label)}</p>
            <p className="mt-3 text-2xl font-semibold">{str(value)}</p>
          </div>
        ))}
      </div>
      {usage ? (
        <>
          <div className="flex gap-4">
            <TextField label={t("dateStart")} type="date" value={start} onChange={setStart} />
            <TextField label={t("dateEnd")} type="date" value={end} onChange={setEnd} />
          </div>
          <Grid
            data={rows(logs.data?.records)}
            columns={[
              { key: "startTime", label: t("time") },
              { key: "model", label: t("models") },
              { key: "spend", label: t("spend"), render: (row: Row) => money(row.spend) },
              { key: "total_tokens", label: t("tokens") },
              { key: "status", label: t("status") },
            ]}
          />
        </>
      ) : (
        <Grid
          data={rows(self.data?.models)}
          columns={[
            { key: "label", label: t("name") },
            { key: "id", label: t("id") },
            { key: "contextWindow", label: t("context") },
            { key: "maxOutputTokens", label: t("maxOutput") },
          ]}
        />
      )}
    </div>
  );
}
