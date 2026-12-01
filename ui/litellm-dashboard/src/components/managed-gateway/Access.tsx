"use client";

import { useState } from "react";
import { Link2, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUrlTab } from "@/hooks/useUrlTab";
import { ApiError } from "@/lib/http/client";
import { obj, rows, str, strings, type Row } from "@/lib/http/managedGateway";
import { Field, Grid, Modal, Notice, TextField, useAction, useGateway, useGatewayQuery } from "./Shared";
import {
  ConfirmAction,
  DetailCell,
  EnabledStatus,
  IdentityCell,
  ManagementData,
  ManagementHeading,
  StatusPill,
} from "./Management";
import { useCopy, type CopyKey } from "./locale";

export function Access({ departments = false }: { departments?: boolean }) {
  const t = useCopy();
  const directory = useGatewayQuery("directory");
  const policy = useGatewayQuery("policy");
  const [selected, setSelected] = useState<Row | null>(null);
  const [roleEditor, setRoleEditor] = useState(false);
  const document = obj(policy.data?.document);
  const bindings = obj(document[departments ? "groups" : "bindings"]);
  const id = departments ? "id" : "subject";
  const directoryRows = directory.data?.[departments ? "departments" : "members"];
  const pending = directory.isPending || policy.isPending;
  const incomplete = !Array.isArray(directoryRows) || policy.data?.revision == null || !Object.keys(document).length;
  const error = directory.error || policy.error || (!pending && incomplete ? t("readFailed") : null);
  const entries = rows(directoryRows).map((r) => {
    const binding = obj(bindings[str(r[id])]);
    return {
      ...r,
      role_labels: strings(binding.roles).map((roleId) => str(obj(obj(document.roles)[roleId]).label) || roleId),
      tool_rules: strings(binding.tools),
    };
  });
  const title = t(departments ? "departments" : "members");
  const identityLabel = t(departments ? "id" : "subject");
  return (
    <div className="space-y-5">
      <ManagementHeading title={title}>
        <Button variant="outline" disabled={pending || !!error} onClick={() => setRoleEditor(true)}>
          <Settings2 aria-hidden="true" />
          {t("accessPolicyEditor")}
        </Button>
      </ManagementHeading>
      <ManagementData
        pending={pending}
        error={error}
        retry={() => {
          void directory.refetch();
          void policy.refetch();
        }}
      >
        <Grid
          data={entries}
          management={{ searchLabel: t(departments ? "searchDepartments" : "searchMembers") }}
          columns={[
            {
              key: "label",
              label: t(departments ? "departmentLabel" : "owner"),
              render: (row) => <IdentityCell name={str(row.label)} identifier={str(row[id])} label={identityLabel} />,
            },
            { key: id, label: identityLabel, hidden: true },
            {
              key: "role_labels",
              label: t("directRoles"),
              render: (row) => (
                <DetailCell label={t("directRoles")} values={strings(row.role_labels)} empty={t("notConfigured")} />
              ),
            },
            {
              key: "tool_rules",
              label: t("directToolRules"),
              render: (row) => (
                <DetailCell
                  label={t("directToolRules")}
                  values={strings(row.tool_rules)}
                  empty={t("notConfigured")}
                  monospace
                />
              ),
            },
            ...(departments
              ? [{ key: "member_count", label: t("memberCount"), className: "text-right tabular-nums" }]
              : []),
          ]}
          actions={(row) => (
            <Button variant="ghost" size="sm" onClick={() => setSelected(row)}>
              {t("edit")}
            </Button>
          )}
        />
      </ManagementData>
      {selected && policy.data && (
        <Binding
          key={str(selected[id])}
          selected={selected}
          departments={departments}
          policy={policy.data}
          onClose={() => setSelected(null)}
        />
      )}
      {roleEditor && policy.data && <PolicyEditor policy={policy.data} onClose={() => setRoleEditor(false)} />}
    </div>
  );
}

function PolicyEditor({ policy, onClose }: { policy: Row; onClose: () => void }) {
  const t = useCopy();
  const { write } = useGateway();
  const action = useAction("reviewConflict");
  const [draft, setDraft] = useState(() => JSON.stringify(policy.document, null, 2));
  const [revision] = useState(policy.revision);
  const [invalid, setInvalid] = useState(false);
  function save() {
    let document: unknown;
    try {
      document = JSON.parse(draft);
    } catch {
      setInvalid(true);
      return;
    }
    if (!document || typeof document !== "object" || Array.isArray(document)) {
      setInvalid(true);
      return;
    }
    void action.run(async () => {
      await write("policy", { expected_revision: revision, document }, "PUT");
      onClose();
    });
  }
  return (
    <Modal title={t("accessPolicyEditor")} open onClose={() => !action.pending && onClose()}>
      <Field label={t("policyJson")}>
        <textarea
          className="min-h-64 rounded-md border p-3 font-mono text-xs"
          value={draft}
          aria-invalid={invalid}
          aria-describedby={invalid ? "managed-policy-error" : undefined}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
          }}
        />
      </Field>
      {invalid && (
        <p role="alert" id="managed-policy-error" className="text-sm text-destructive">
          {t("invalidJson")}
        </p>
      )}
      <Notice error={action.error} />
      <div className="flex justify-end gap-2 border-t pt-3">
        <Button variant="outline" disabled={action.pending} onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button disabled={action.pending} onClick={save}>
          {t("save")}
        </Button>
      </div>
    </Modal>
  );
}

function Binding({
  selected,
  departments,
  policy,
  onClose,
}: {
  selected: Row;
  departments: boolean;
  policy: Row;
  onClose: () => void;
}) {
  const t = useCopy();
  const { write } = useGateway();
  const action = useAction("reviewConflict");
  const [openedPolicy] = useState(policy);
  const document = obj(openedPolicy.document);
  const id = str(selected[departments ? "id" : "subject"]);
  const bindings = obj(document[departments ? "groups" : "bindings"]);
  const previous = obj(bindings[id]);
  const [removing, setRemoving] = useState(false);
  const [roles, setRoles] = useState(strings(previous.roles));
  const [tools, setTools] = useState(strings(previous.tools).join("\n"));
  const target = str(selected.label) || id;
  const save = (binding: Row | null) => {
    const change = {
      expected_revision: openedPolicy.revision,
      kind: departments ? "department" : "member",
      selected: [id],
      binding,
    };
    return write("bulk-bindings", change);
  };
  function saveEdits() {
    void action.run(async () => {
      await save({
        ...previous,
        roles,
        tools: tools
          .split("\n")
          .map((value) => value.trim())
          .filter(Boolean),
      });
      onClose();
    });
  }
  return (
    <Modal
      title={t(departments ? "editDepartmentAccess" : "editMemberAccess")}
      open
      onClose={() => !action.pending && onClose()}
    >
      <IdentityCell name={target} identifier={id} label={t(departments ? "id" : "subject")} />
      <fieldset className="grid max-h-64 gap-1 overflow-auto rounded-lg border px-3 pb-3">
        <legend className="px-1 text-sm font-medium">{t("directRoles")}</legend>
        {Object.entries(obj(document.roles)).map(([id, role]) => (
          <label key={id} className="flex items-start gap-2 rounded-md p-2 text-sm hover:bg-muted/50">
            <input
              type="checkbox"
              checked={roles.includes(id)}
              onChange={(e) => setRoles(e.target.checked ? [...roles, id] : roles.filter((r) => r !== id))}
            />
            <span>
              {str(obj(role).label) || id}
              <small className="block text-muted-foreground">{strings(obj(role).permissions).join(", ")}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <Field label={t("toolsAllowed")}>
        <textarea
          className="min-h-28 rounded-md border p-2 font-mono text-xs"
          value={tools}
          onChange={(e) => setTools(e.target.value)}
        />
      </Field>
      <Notice error={action.error} />
      <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        {Object.hasOwn(bindings, id) && (
          <Button
            variant="ghost"
            className="mr-auto text-destructive"
            disabled={action.pending}
            onClick={() => setRemoving(true)}
          >
            {t("deleteBinding")}
          </Button>
        )}
        <Button variant="outline" disabled={action.pending} onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button disabled={action.pending} onClick={saveEdits}>
          {t("save")}
        </Button>
      </div>
      {removing && (
        <ConfirmAction
          title={t("deleteBinding")}
          target={target}
          description={t(departments ? "removeDepartmentBinding" : "removeMemberBinding")}
          onClose={() => setRemoving(false)}
          onConfirm={async () => {
            await save(null);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}

const accountTabs = ["personal", "bindings", "catalog"] as const;

export function Accounts() {
  const t = useCopy();
  const { snapshot, write } = useGateway();
  const own = useGatewayQuery("personal-account");
  const canAdmin = strings(snapshot.permissions).includes("policy.write");
  const catalog = useGatewayQuery("yuntu-account-catalog", undefined, canAdmin);
  const directory = useGatewayQuery("directory", undefined, canAdmin);
  const [tab, setTab] = useUrlTab(canAdmin ? accountTabs : ["personal"], "personal", "accountView");
  const catalogAction = useAction();
  const [importing, setImporting] = useState(false);
  const [assignment, setAssignment] = useState(false);
  const [disabling, setDisabling] = useState<Row | null>(null);
  const catalogError =
    catalog.error || (!catalog.isPending && !Array.isArray(catalog.data?.accounts) ? t("readFailed") : null);
  const bindingsComplete = Array.isArray(catalog.data?.bindings) && Array.isArray(directory.data?.members);
  const assignmentReady =
    bindingsComplete && Array.isArray(catalog.data?.accounts) && !catalogError && !directory.error;
  function setAccountEnabled(row: Row, enabled: boolean) {
    return write("yuntu-account-state", { account_ref: row.account_ref, enabled, revision: row.revision }, "PUT");
  }
  return (
    <div className="space-y-5">
      <ManagementHeading title={t("accounts")} />
      {canAdmin ? (
        <Tabs
          value={tab}
          onValueChange={(value) => {
            const next = accountTabs.find((item) => item === value);
            if (next) setTab(next);
          }}
          className="gap-4"
        >
          <TabsList aria-label={t("accounts")} variant="line" className="w-full justify-start border-b">
            <TabsTrigger value="personal" className="flex-none px-2 sm:px-3">
              {t("myAccounts")}
            </TabsTrigger>
            <TabsTrigger value="bindings" className="flex-none px-2 sm:px-3">
              {t("memberBindingsTab")}
            </TabsTrigger>
            <TabsTrigger value="catalog" className="flex-none px-2 sm:px-3">
              {t("managedAccounts")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="personal" keepMounted>
            <PersonalAccounts own={own} />
          </TabsContent>
          <TabsContent value="bindings" keepMounted>
            <AccountBindings
              catalog={catalog}
              directory={directory}
              assignmentReady={assignmentReady}
              onAssign={() => setAssignment(true)}
            />
          </TabsContent>
          <TabsContent value="catalog" keepMounted className="space-y-3">
            <div className="flex justify-end">
              <Button disabled={catalog.isPending || !!catalogError} onClick={() => setImporting(true)}>
                <Plus aria-hidden="true" />
                {t("import")}
              </Button>
            </div>
            <Notice error={catalogAction.error} />
            <ManagementData pending={catalog.isPending} error={catalogError} retry={() => void catalog.refetch()}>
              <Grid
                data={rows(catalog.data?.accounts)}
                management={{ searchLabel: t("searchAccounts") }}
                columns={[
                  {
                    key: "label",
                    label: t("yuntuAccount"),
                    render: (row) => (
                      <IdentityCell name={str(row.label)} identifier={str(row.account_ref)} label={t("id")} />
                    ),
                  },
                  { key: "account_ref", label: t("id"), hidden: true },
                  { key: "enabled", label: t("status"), render: (row) => <EnabledStatus value={row.enabled} /> },
                  { key: "revision", label: t("version"), className: "text-right tabular-nums" },
                ]}
                actions={(row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={catalogAction.pending || typeof row.enabled !== "boolean"}
                    onClick={() => {
                      if (row.enabled) setDisabling(row);
                      else void catalogAction.run(() => setAccountEnabled(row, true));
                    }}
                  >
                    {t(row.enabled === true ? "disableAccount" : "enableAccount")}
                  </Button>
                )}
              />
            </ManagementData>
          </TabsContent>
        </Tabs>
      ) : (
        <PersonalAccounts own={own} />
      )}
      {canAdmin && importing && <ImportAccount onClose={() => setImporting(false)} />}
      {canAdmin && assignment && (
        <AssignAccounts
          accounts={rows(catalog.data?.accounts)}
          members={rows(directory.data?.members)}
          directoryUnavailable={!assignmentReady}
          onClose={() => setAssignment(false)}
        />
      )}
      {canAdmin && disabling && (
        <ConfirmAction
          title={t("disableAccount")}
          target={str(disabling.label) || str(disabling.account_ref)}
          description={t("disableAccountConfirm")}
          onClose={() => setDisabling(null)}
          onConfirm={() => setAccountEnabled(disabling, false)}
        />
      )}
    </div>
  );
}

const completedLogin: Partial<Record<string, CopyKey>> = {
  linked: "loginLinked",
  failed: "loginFailed",
  canceled: "loginCanceled",
  expired: "loginExpired",
};

function loginExpired(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 409) return false;
  const { body } = error;
  return Boolean(body && typeof body === "object" && "error" in body && body.error === "account_context_login_expired");
}

function PersonalAccounts({ own }: { own: ReturnType<typeof useGatewayQuery> }) {
  const t = useCopy();
  const { write } = useGateway();
  const action = useAction();
  const [login, setLogin] = useState<Row | null>(null);
  const [viewer, setViewer] = useState("");
  const status = str(login?.state);
  const completed = Object.hasOwn(completedLogin, status);
  const loginInProgress = !!login && !completed;
  const loginMessage =
    (completed ? completedLogin[status] : undefined) ??
    (login?.action === "administrator_review_required" ? "loginAdminReview" : "startLoginNotice");
  const readError = own.error || (!own.isPending && !Array.isArray(own.data?.accounts) ? t("readFailed") : null);
  function source(row: Row) {
    if (row.source === "self_login") return t("selfLogin");
    if (row.source === "admin_grant") return t("adminGrant");
    return str(row.source) || "–";
  }
  async function loginAction(kind: "start" | "poll" | "cancel" | "viewer") {
    await action.run(async () => {
      let value: Row;
      try {
        value = await write("yuntu-login", {
          action: kind,
          ...(kind === "start" ? {} : { login_ref: login?.login_ref }),
        });
      } catch (error) {
        if (kind === "start" || !loginExpired(error)) throw error;
        setLogin({ state: "expired" });
        setViewer("");
        return;
      }
      if (kind === "viewer") {
        const url = str(value.login_url);
        if (url.startsWith("https://")) setViewer(url);
      } else {
        setLogin(kind === "cancel" ? null : value);
        setViewer("");
      }
    });
  }
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button disabled={action.pending || loginInProgress} onClick={() => loginAction("start")}>
          <Link2 aria-hidden="true" />
          {t("accountLogin")}
        </Button>
      </div>
      <Notice error={action.error} />
      {login && (
        <div className="space-y-3 rounded-lg border bg-card p-4">
          <p role="status" className="text-sm">
            {t(loginMessage)}
          </p>
          {loginInProgress && (
            <div className="flex flex-wrap gap-2">
              {viewer ? (
                <Button
                  variant="outline"
                  size="sm"
                  nativeButton={false}
                  render={<a target="_blank" rel="noopener noreferrer" href={viewer} />}
                >
                  {t("viewer")}
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled={action.pending} onClick={() => loginAction("viewer")}>
                  {t("viewer")}
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={action.pending} onClick={() => loginAction("poll")}>
                {t("loginPoll")}
              </Button>
              <Button variant="ghost" size="sm" disabled={action.pending} onClick={() => loginAction("cancel")}>
                {t("loginCancel")}
              </Button>
            </div>
          )}
        </div>
      )}
      <ManagementData pending={own.isPending} error={readError} retry={() => void own.refetch()}>
        <Grid
          data={rows(own.data?.accounts)}
          management={{ searchLabel: t("searchAccounts") }}
          columns={[
            { key: "label", label: t("yuntuAccount") },
            { key: "source", label: t("bindingSource"), render: source, copyValue: source },
            {
              key: "is_default",
              label: t("currentDefault"),
              render: (row) =>
                row.is_default === true ? (
                  <StatusPill tone="positive">{t("defaultAccount")}</StatusPill>
                ) : (
                  <span className="text-muted-foreground">{t("notDefault")}</span>
                ),
              copyValue: (row) => t(row.is_default === true ? "defaultAccount" : "notDefault"),
            },
          ]}
          actions={(row) =>
            row.is_default !== true && (
              <Button
                variant="ghost"
                size="sm"
                disabled={action.pending}
                onClick={() =>
                  action.run(() => write("yuntu-account-default", { account_ref: row.account_ref }, "PUT"))
                }
              >
                {t("default")}
              </Button>
            )
          }
        />
      </ManagementData>
    </div>
  );
}

function AccountBindings({
  catalog,
  directory,
  assignmentReady,
  onAssign,
}: {
  catalog: ReturnType<typeof useGatewayQuery>;
  directory: ReturnType<typeof useGatewayQuery>;
  assignmentReady: boolean;
  onAssign: () => void;
}) {
  const t = useCopy();
  const members = rows(directory.data?.members);
  const bindings = rows(catalog.data?.bindings);
  function bindingStatus(binding: Row): string {
    if (!binding.grant_enabled) return t("bindingRevoked");
    if (!binding.account_enabled) return t("accountDisabled");
    return t("enabled");
  }
  const memberNames = new Map(members.map((member) => [str(member.subject), str(member.label)]));
  const boundSubjects = new Set(bindings.map((binding) => str(binding.subject)));
  const entries = [
    ...bindings.map((binding) => ({
      id: `${str(binding.subject)}:${str(binding.account_ref)}`,
      subject: str(binding.subject),
      member: memberNames.get(str(binding.subject)) || t("unknownMember"),
      account: str(binding.label),
      source: t(binding.source === "self_login" ? "selfLogin" : "adminGrant"),
      status: bindingStatus(binding),
      default: t(binding.is_default ? "defaultAccount" : "notDefault"),
    })),
    ...members
      .filter((member) => !boundSubjects.has(str(member.subject)))
      .map((member) => ({
        id: `unbound:${str(member.subject)}`,
        subject: str(member.subject),
        member: str(member.label),
        account: t("unbound"),
        source: "",
        status: t("unbound"),
        default: "",
      })),
  ];
  const isLoading = catalog.isPending || directory.isPending;
  const complete = Array.isArray(catalog.data?.bindings) && Array.isArray(directory.data?.members);
  const failed = Boolean(catalog.error || directory.error) || (!isLoading && !complete);
  return (
    <section aria-label={t("accountBindings")} className="space-y-3">
      <div className="flex justify-end">
        <Button disabled={!assignmentReady} onClick={onAssign}>
          {t("assign")}
        </Button>
      </div>
      <ManagementData
        pending={isLoading}
        error={failed ? t("bindingReadError") : null}
        retry={() => {
          void catalog.refetch();
          void directory.refetch();
        }}
      >
        <Grid
          data={entries}
          management={{ searchLabel: t("searchAccountBindings") }}
          columns={[
            { key: "member", label: t("owner") },
            { key: "account", label: t("yuntuAccount") },
            { key: "source", label: t("bindingSource") },
            {
              key: "status",
              label: t("status"),
              render: (row) => {
                const status = str(row.status);
                if (status === t("unbound")) return <StatusPill>{status}</StatusPill>;
                return <StatusPill tone={status === t("enabled") ? "positive" : "warning"}>{status}</StatusPill>;
              },
            },
            { key: "default", label: t("currentDefault") },
          ]}
        />
      </ManagementData>
    </section>
  );
}

function ImportAccount({ onClose }: { onClose: () => void }) {
  const t = useCopy();
  const pool = useGatewayQuery("yuntu-pool-accounts");
  const { write } = useGateway();
  const action = useAction();
  const [candidate, setCandidate] = useState<Row | null>(null);
  const [label, setLabel] = useState("");
  const readError = pool.error || (!pool.isPending && !Array.isArray(pool.data?.accounts) ? t("readFailed") : null);
  return (
    <Modal title={t("candidates")} open onClose={() => !action.pending && onClose()}>
      <Notice error={action.error} />
      <ManagementData pending={pool.isPending} error={readError} retry={() => void pool.refetch()}>
        <Grid
          data={rows(pool.data?.accounts)}
          management={{ searchLabel: t("searchAccounts"), tableClassName: "min-w-0" }}
          columns={[
            { key: "label", label: t("name") },
            { key: "status", label: t("status") },
          ]}
          actions={(row) => (
            <Button
              variant={candidate?.candidate_ref === row.candidate_ref ? "default" : "outline"}
              size="sm"
              disabled={action.pending || !!row.account_ref}
              onClick={() => {
                setCandidate(row);
                setLabel(str(row.label));
              }}
            >
              {t(candidate?.candidate_ref === row.candidate_ref ? "selected" : "select")}
            </Button>
          )}
        />
      </ManagementData>
      {candidate && !readError && (
        <div className="space-y-3 rounded-md border p-3">
          <TextField label={t("name")} value={label} onChange={setLabel} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={action.pending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button
              disabled={action.pending || !label.trim()}
              onClick={() =>
                action.run(async () => {
                  await write("yuntu-account-import", { candidate_ref: candidate.candidate_ref, label });
                  onClose();
                })
              }
            >
              {t("import")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function AssignAccounts({
  accounts,
  members,
  directoryUnavailable,
  onClose,
}: {
  accounts: Row[];
  members: Row[];
  directoryUnavailable: boolean;
  onClose: () => void;
}) {
  const t = useCopy();
  const { write } = useGateway();
  const action = useAction("reviewConflict");
  const [subject, setSubject] = useState("");
  const [grants, setGrants] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  async function load(value: string) {
    setSubject(value);
    setGrants(null);
    setSelected([]);
    if (value)
      await action.run(async () => {
        const data = await write("yuntu-account-grants", { subject: value });
        if (!Array.isArray(data.grants)) throw new Error("missing account grants");
        setGrants(rows(data.grants));
        setSelected(
          rows(data.grants)
            .filter((g) => g.enabled === true)
            .map((g) => str(g.account_ref)),
        );
      });
  }
  return (
    <Modal title={t("assign")} open onClose={() => !action.pending && onClose()}>
      <Field label={t("owner")}>
        <select
          disabled={action.pending || directoryUnavailable}
          className="rounded-md border bg-background p-2"
          value={subject}
          onChange={(e) => load(e.target.value)}
        >
          <option value="">{t("select")}</option>
          {members.map((m) => (
            <option key={str(m.subject)} value={str(m.subject)}>
              {str(m.label)}
            </option>
          ))}
        </select>
      </Field>
      {directoryUnavailable && <Notice error={t("bindingReadError")} />}
      {subject && !grants && (
        <>
          {action.pending && (
            <p role="status" className="text-muted-foreground">
              {t("loading")}
            </p>
          )}
          {action.error && (
            <ManagementData pending={false} error={t("accountGrantsReadFailed")} retry={() => void load(subject)}>
              {null}
            </ManagementData>
          )}
        </>
      )}
      {grants && !directoryUnavailable && (
        <>
          <fieldset className="grid max-h-64 gap-1 overflow-auto rounded-lg border px-3 pb-3">
            <legend className="px-1 text-sm font-medium">{t("yuntuAccount")}</legend>
            {accounts.map((account) => {
              const ref = str(account.account_ref);
              return (
                <label key={ref} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50">
                  <input
                    type="checkbox"
                    checked={selected.includes(ref)}
                    onChange={(e) =>
                      setSelected(e.target.checked ? [...selected, ref] : selected.filter((r) => r !== ref))
                    }
                  />
                  {str(account.label)}
                </label>
              );
            })}
          </fieldset>
          <Notice error={action.error} />
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button variant="outline" disabled={action.pending} onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button
              disabled={action.pending}
              onClick={() =>
                action.run(async () => {
                  const changes = accounts
                    .filter(
                      (a) =>
                        (grants.find((g) => g.account_ref === a.account_ref)?.enabled === true) !==
                        selected.includes(str(a.account_ref)),
                    )
                    .map((a) => ({
                      account_ref: a.account_ref,
                      enabled: selected.includes(str(a.account_ref)),
                      revision: grants.find((g) => g.account_ref === a.account_ref)?.revision ?? 0,
                    }));
                  if (changes.length) await write("yuntu-account-grants-batch", { subject, changes });
                  onClose();
                })
              }
            >
              {t("save")}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
