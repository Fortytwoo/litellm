import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { gateway } from "@/lib/http/managedGateway";
import { Access, Accounts } from "./Access";
import { GatewaySession } from "./Shared";

afterEach(() => vi.unstubAllGlobals());

function renderAccounts({
  administrator = true,
  directoryFails = false,
  missingBindings = false,
  expiredLogin = false,
} = {}) {
  localStorage.clear();
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input, options) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "http://localhost").pathname;
    if (path.endsWith("/personal-account")) return Response.json({ accounts: [] });
    if (path.endsWith("/yuntu-login") && expiredLogin) {
      const body = input instanceof Request ? await input.text() : String(options?.body);
      if (JSON.parse(body).action === "start") return Response.json({ state: "pending", login_ref: "test-login" });
      return Response.json({ error: "account_context_login_expired" }, { status: 409 });
    }
    if (path.endsWith("/directory")) {
      return directoryFails
        ? Response.json({ error: "directory_unavailable" }, { status: 503 })
        : Response.json({
            members: [
              { subject: "alice", label: "Alice" },
              { subject: "bob", label: "Bob" },
              { subject: "carol", label: "Carol" },
            ],
          });
    }
    if (path.endsWith("/yuntu-account-catalog"))
      return Response.json({
        accounts: [],
        ...(missingBindings
          ? {}
          : {
              bindings: [
                {
                  subject: "alice",
                  account_ref: "shared",
                  label: "Shared account",
                  source: "admin_grant",
                  grant_enabled: true,
                  account_enabled: true,
                  is_default: true,
                },
                {
                  subject: "alice",
                  account_ref: "personal",
                  label: "Personal account",
                  source: "self_login",
                  grant_enabled: true,
                  account_enabled: false,
                  is_default: false,
                },
                {
                  subject: "bob",
                  account_ref: "shared",
                  label: "Shared account",
                  source: "admin_grant",
                  grant_enabled: false,
                  account_enabled: true,
                  is_default: false,
                },
              ],
            }),
      });
    return Response.json({ error: "unexpected_request" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <GatewaySession.Provider
        value={{
          me: {},
          snapshot: { permissions: administrator ? ["policy.write"] : [] },
          write: (operation, body) => gateway(operation, { method: "POST", body }),
        }}
      >
        <LanguageProvider initialLocale="en">
          <NuqsTestingAdapter searchParams="accountView=bindings" hasMemory>
            <Accounts />
          </NuqsTestingAdapter>
        </LanguageProvider>
      </GatewaySession.Provider>
    </QueryClientProvider>,
  );
  return { fetch, client };
}

it("shows member names, shared accounts, ownership, revoked access, disabled accounts and saved defaults", async () => {
  const { fetch, client } = renderAccounts();
  const overview = screen.getByRole("region", { name: "User account bindings" });
  expect(
    await within(overview).findByRole("row", {
      name: "Alice Shared account Administrator grant Enabled Default",
    }),
  ).toBeVisible();
  expect(
    within(overview).getByRole("row", {
      name: "Bob Shared account Administrator grant Grant revoked Not default",
    }),
  ).toBeVisible();
  expect(
    within(overview).getByRole("row", {
      name: "Alice Personal account Personal login Account disabled Not default",
    }),
  ).toBeVisible();
  expect(within(overview).getByRole("row", { name: "Carol Not bound Not bound" })).toBeVisible();
  fireEvent.change(within(overview).getByRole("textbox"), { target: { value: "Bob" } });
  expect(within(overview).getAllByRole("row")).toHaveLength(2);
  fireEvent.change(within(overview).getByRole("textbox"), { target: { value: "Shared account" } });
  expect(within(overview).getAllByRole("row")).toHaveLength(3);
  expect(within(overview).queryByRole("cell", { name: "Carol" })).not.toBeInTheDocument();
  fireEvent.change(within(overview).getByRole("textbox"), { target: { value: "Bob" } });
  expect(within(overview).getAllByRole("row")).toHaveLength(2);
  fireEvent.change(within(overview).getByRole("textbox"), { target: { value: "" } });
  expect(within(overview).getAllByRole("row")).toHaveLength(5);
  expect(fetch).toHaveBeenCalledTimes(3);
  client.clear();
});

it.each([{ directoryFails: true }, { missingBindings: true }])(
  "shows a failed-read state instead of claiming users are unbound: %o",
  async (options) => {
    const { client } = renderAccounts(options);
    const overview = screen.getByRole("region", { name: "User account bindings" });
    expect(await within(overview).findByRole("alert")).toHaveTextContent("Could not load account bindings");
    expect(within(overview).getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(within(overview).getByRole("button", { name: /Assign/ })).toBeDisabled();
    expect(within(overview).queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Account directory" }));
    expect(await screen.findByRole("table")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    client.clear();
  },
);

it("keeps cross-user bindings and directory reads out of the ordinary member view", async () => {
  const { fetch, client } = renderAccounts({ administrator: false });
  expect(await screen.findByText("No records")).toBeVisible();
  expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "User account bindings" })).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(1);
  client.clear();
});

it("keeps saving unavailable when the selected member's existing account grants cannot be read", async () => {
  const { client } = renderAccounts();
  const overview = screen.getByRole("region", { name: "User account bindings" });
  await within(overview).findByRole("table");
  fireEvent.click(within(overview).getByRole("button", { name: "Assign accounts" }));
  const dialog = screen.getByRole("dialog", { name: "Assign accounts" });
  fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "alice" } });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Could not load this member’s account grants");
  expect(within(dialog).getByRole("button", { name: "Retry" })).toBeEnabled();
  expect(within(dialog).queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  client.clear();
});

it("keeps an account login through tab changes and allows restarting an expired login", async () => {
  const { client } = renderAccounts({ expiredLogin: true });
  fireEvent.click(screen.getByRole("tab", { name: "My accounts" }));
  const connect = await screen.findByRole("button", { name: "Connect account" });
  fireEvent.click(connect);
  expect(await screen.findByRole("button", { name: "Check login" })).toBeEnabled();
  fireEvent.click(screen.getByRole("tab", { name: "Member bindings" }));
  fireEvent.click(screen.getByRole("tab", { name: "My accounts" }));
  expect(connect).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Check login" }));
  expect(await screen.findByText("This login expired. Connect the account again.")).toBeVisible();
  expect(connect).toBeEnabled();
  client.clear();
});

it("cancels a direct grant removal without writing and confirms against the opened revision", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "http://localhost").pathname;
    if (path.endsWith("/directory")) return Response.json({ members: [{ subject: "alice", label: "Alice" }] });
    return Response.json({
      revision: 7,
      document: { roles: { analyst: { label: "Analyst" } }, bindings: { alice: { roles: ["analyst"], tools: [] } } },
    });
  });
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  const write = vi.fn().mockResolvedValue({});
  render(
    <QueryClientProvider client={client}>
      <GatewaySession.Provider value={{ me: {}, snapshot: { permissions: ["policy.write"] }, write }}>
        <LanguageProvider initialLocale="en">
          <Access />
        </LanguageProvider>
      </GatewaySession.Provider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Edit", exact: true }));
  const editor = screen.getByRole("dialog", { name: "Edit member grant" });
  const clear = within(editor).getByRole("button", { name: /Remove direct/ });
  fireEvent.click(clear);
  const confirmation = await screen.findByRole("alertdialog");
  expect(within(confirmation).getByText("Alice")).toBeVisible();
  fireEvent.click(within(confirmation).getByRole("button", { name: "Cancel" }));
  expect(write).not.toHaveBeenCalled();
  fireEvent.click(clear);
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /Remove direct/ }));
  expect(write).toHaveBeenCalledWith("bulk-bindings", {
    expected_revision: 7,
    kind: "member",
    selected: ["alice"],
    binding: null,
  });
  client.clear();
});
