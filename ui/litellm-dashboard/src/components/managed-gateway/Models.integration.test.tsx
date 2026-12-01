import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { Models, Workspace } from "./Models";
import { GatewaySession } from "./Shared";
import { cnyToUsd } from "@/utils/currency";
import type { Locale } from "@/i18n";
import type { Row } from "@/lib/http/managedGateway";

afterEach(() => vi.unstubAllGlobals());

function setup(workspace = false, locale: Locale = "en", extraUsers: Row[] = [], kind: "users" | "apis" = "users") {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : String(input), "http://localhost").pathname;
    if (path.endsWith("/model-config"))
      return Response.json({
        revision: "r1",
        models: [{ id: "chat", label: "Chat" }],
        users: [
          {
            subject: "operator",
            label: "Operator",
            max_budget: 100,
            spend: 0.025,
            models: ["chat"],
            enabled: true,
            rpm_limit: 100,
          },
          ...extraUsers,
        ],
        apis: [
          {
            id: "compat",
            label: "Compatible API",
            provider: "openai",
            protocol: "openai",
            base_url: "https://demo.example.test/v1",
            enabled: true,
          },
        ],
      });
    if (path.endsWith("/model-members")) {
      const members = [
        { subject: "operator", label: "Operator" },
        { subject: "new-member", label: "New member" },
      ];
      return Response.json({ members });
    }
    if (path.endsWith("/model-self")) return Response.json({ models: [], max_budget: null, spend: 0.025 });
    if (path.endsWith("/personal-account")) return Response.json({ accounts: [] });
    return Response.json({ error: "unexpected_request" }, { status: 404 });
  });
  vi.stubGlobal("fetch", fetch);
  const write = vi.fn().mockResolvedValue({});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <GatewaySession.Provider value={{ me: {}, snapshot: { permissions: ["models.write"] }, write }}>
        <LanguageProvider initialLocale={locale}>{workspace ? <Workspace /> : <Models kind={kind} />}</LanguageProvider>
      </GatewaySession.Provider>
    </QueryClientProvider>,
  );
  return { write, client };
}

it("shows CNY grants and saves a typed CNY budget as USD", async () => {
  const { write, client } = setup();
  expect(await screen.findByText("¥680.00")).toBeVisible();
  expect(screen.getByText("¥0.17")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const input = screen.getByLabelText("Budget (CNY)");
  expect(input).toHaveValue(680);
  fireEvent.change(input, { target: { value: "" } });
  await userEvent.setup().type(input, "0.068");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith(
      "model-config",
      expect.objectContaining({
        kind: "users",
        id: "operator",
        data: expect.objectContaining({ max_budget: 0.01 }),
      }),
      "PUT",
    ),
  );
  client.clear();
});

it("filters collapsed aliases and full identity IDs, and copies complete data in CNY", async () => {
  const subject = "demo-subject-12345678901234567890";
  const { client } = setup(false, "en", [
    { subject, label: "Analyst", models: ["chat", "expanded-model-name"], max_budget: 0, spend: 0.25, enabled: true },
  ]);
  const user = userEvent.setup();
  const filter = await screen.findByRole("textbox", { name: "Search by member, ID or model" });
  fireEvent.change(filter, { target: { value: "expanded-model-name" } });
  expect(screen.queryByText("Operator")).not.toBeInTheDocument();
  expect(screen.queryByText("expanded-model-name")).not.toBeInTheDocument();
  const modelDetails = screen.getByRole("button", { name: /Granted models · 2/ });
  await user.click(modelDetails);
  expect(await screen.findByText("expanded-model-name")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(modelDetails).toHaveFocus();
  fireEvent.change(filter, { target: { value: subject } });
  expect(screen.getByText("Analyst")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Copy table" }));
  expect(await navigator.clipboard.readText()).toContain(`Analyst\t${subject}\tchat,expanded-model-name\t¥0.00\t¥1.70`);
  client.clear();
});

it("sorts fractional spend numerically while keeping missing spend last", async () => {
  const { client } = setup(false, "en", [
    { label: "High", spend: 0.5 },
    { label: "Low", spend: 0.25 },
    { label: "Missing" },
  ]);
  fireEvent.click(await screen.findByRole("button", { name: "Spend (CNY)" }));
  const spendOrder = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell")[0].textContent);
  expect(spendOrder()).toEqual(["Operatoroperator", "Low", "High", "Missing"]);
  fireEvent.click(screen.getByRole("button", { name: "Spend (CNY)" }));
  expect(spendOrder()).toEqual(["High", "Low", "Operatoroperator", "Missing"]);
  client.clear();
});

it("retains existing selections when filtering models and rotating a key can be canceled", async () => {
  const { write, client } = setup();
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Key actions" }));
  await user.click(await screen.findByRole("menuitem", { name: /Rotate/ }));
  const confirmation = await screen.findByRole("alertdialog");
  expect(within(confirmation).getByText("Operator")).toBeVisible();
  await user.click(within(confirmation).getByRole("button", { name: "Cancel" }));
  expect(write).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Edit", exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search models" }), { target: { value: "no match" } });
  expect(screen.getByText("No matches")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Save", exact: true }));
  expect(write).toHaveBeenCalledWith(
    "model-config",
    expect.objectContaining({ data: expect.objectContaining({ models: ["chat"] }), revision: "r1" }),
    "PUT",
  );
  client.clear();
});

it("keeps the API ID fixed and omits an unchanged key when editing", async () => {
  const { write, client } = setup(false, "en", [], "apis");
  await userEvent.setup().click(await screen.findByRole("button", { name: "Edit", exact: true }));
  const editor = screen.getByRole("dialog", { name: "Edit API" });
  expect(within(editor).getByDisplayValue("compat")).toBeDisabled();
  expect(within(editor).getByLabelText("API Key")).toHaveValue("");
  fireEvent.click(within(editor).getByRole("button", { name: "Save", exact: true }));
  expect(write).toHaveBeenCalledWith(
    "model-config",
    {
      kind: "apis",
      id: "compat",
      revision: "r1",
      data: {
        label: "Compatible API",
        provider: "openai",
        protocol: "openai",
        base_url: "https://demo.example.test/v1",
        enabled: true,
      },
    },
    "PUT",
  );
  client.clear();
});

it.each([
  { locale: "en", budget: "Budget (CNY)", spend: "Spend (CNY)", edit: "Edit", save: "Save" },
  { locale: "zh", budget: "预算上限（人民币）", spend: "已用金额（人民币）", edit: "编辑", save: "保存" },
] as const)(
  "keeps $locale budget labels and edits consistent with CNY amounts",
  async ({ locale, budget, spend, edit, save }) => {
    const { write, client } = setup(false, locale);
    expect(await screen.findByRole("button", { name: budget, exact: true })).toBeVisible();
    expect(screen.getByRole("button", { name: spend, exact: true })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: edit, exact: true }));
    const input = screen.getByLabelText(budget);
    fireEvent.change(input, { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: save, exact: true }));
    const expected = { max_budget: cnyToUsd(100), models: ["chat"], enabled: true, rpm_limit: 100 };
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith(
        "model-config",
        expect.objectContaining({
          data: expect.objectContaining(expected),
        }),
        "PUT",
      ),
    );
    client.clear();
  },
);

it("keeps already granted members out of the add-grant form", async () => {
  const { client } = setup();
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add model grant" }));
  const editor = screen.getByRole("dialog", { name: "Add model grant" });
  expect(await within(editor).findByRole("option", { name: "New member" })).toBeInTheDocument();
  expect(within(editor).queryByRole("option", { name: "Operator" })).not.toBeInTheDocument();
  client.clear();
});

it("blocks adding an API with the ID of an existing API", async () => {
  const { client, write } = setup(false, "en", [], "apis");
  await screen.findByRole("table");
  fireEvent.click(screen.getByRole("button", { name: "Add API" }));
  const editor = screen.getByRole("dialog", { name: "Add API" });
  const identifier = within(editor).getByLabelText("ID", { exact: true });
  fireEvent.change(identifier, { target: { value: "compat" } });
  expect(within(editor).getByRole("alert")).toHaveTextContent("This API ID already exists.");
  expect(within(editor).getByRole("button", { name: "Save" })).toBeDisabled();
  expect(write).not.toHaveBeenCalled();
  client.clear();
});

it("converts workspace spend and keeps an absent budget distinct from zero", async () => {
  const { client } = setup(true);
  expect(await screen.findByText("¥0.17")).toBeVisible();
  expect(screen.getByText("-")).toBeVisible();
  client.clear();
});
