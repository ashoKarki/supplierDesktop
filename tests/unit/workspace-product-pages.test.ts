import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { WorkspaceReportTable } from "../../src/components/workspace-report-table";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  roleFor: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  notFound: vi.fn((): never => { throw new Error("NOT_FOUND"); }),
  redirect: vi.fn((path: string): never => { throw new Error(`REDIRECT ${path}`); }),
  company: {
    data: { id: "d9aa6857-7de8-4771-8c82-aa114a916431", name: "Manufacturer", time_zone: "Europe/Vienna" },
    error: null as null | { code: string },
  },
  documentPage: {
    total: 1,
    rows: [{
      item_id: "25fb6029-c79a-4227-bd61-2e5ad1867ead",
      request_id: "5377332e-6a13-415c-8e15-80eae2ba1ddd",
      supplier_id: "e62e6288-7cf8-4217-b42f-3e081fca0e24",
      supplier: "Acme Metals",
      document: "ISO certificate",
      status: "approved",
      expires_on: "2027-01-01" as string | null,
      expiry_status: "Valid" as string | null,
      version_id: "862750e4-8f37-4985-89d7-33985b784cdf" as string | null,
      version_number: 2 as number | null,
      filename: "iso-9001.pdf" as string | null,
      uploaded_at: "2026-01-01T00:00:00Z" as string | null,
    }],
  },
  reportPage: {
    compliance: {
      total: 1,
      rows: [{ supplier: "Acme Metals", required: 2, approved: 1, missing: 1, expired: 0, status: "Non-compliant" }],
    },
    expiry: {
      total: 1,
      rows: [{ document: "ISO certificate", supplier: "Acme Metals", date: "2027-01-01", days: 40, status: "Expiring" }],
    },
  },
}));

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: vi.fn().mockResolvedValue(undefined) };
});
vi.mock("next/navigation", () => ({ notFound: mocks.notFound, redirect: mocks.redirect }));
vi.mock("@/lib/supabase/require-user", () => ({ requireUser: () => ({ id: "user-id" }) }));
vi.mock("@/lib/supabase/suppliers", () => ({ supplierRepository: () => ({ roleFor: mocks.roleFor }) }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({
    from: (table: string) => {
      mocks.from(table);
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve(mocks.company),
          }),
        }),
      };
    },
    rpc: (name: string, args: Record<string, unknown>) => {
      mocks.rpc(name, args);
      if (name === "workspace_document_page") {
        return Promise.resolve({ data: mocks.documentPage, error: null });
      }
      if (name === "workspace_expiry_page") {
        return Promise.resolve({ data: mocks.reportPage.expiry, error: null });
      }
      const kind = args.requested_kind;
      const report = kind === "compliance" ? mocks.reportPage.compliance
        : kind === "expiry" ? mocks.reportPage.expiry : null;
      return Promise.resolve({
        data: report,
        error: null,
      });
    },
  }),
}));

import DocumentsPage from "../../src/app/workspace/[companyId]/documents/page";
import CompliancePage from "../../src/app/workspace/[companyId]/compliance/page";
import ExpiryPage from "../../src/app/workspace/[companyId]/expiry/page";

const companyId = "d9aa6857-7de8-4771-8c82-aa114a916431";
const params = Promise.resolve({ companyId });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.roleFor.mockResolvedValue("owner");
  mocks.documentPage = {
    total: 1,
    rows: [{
      item_id: "25fb6029-c79a-4227-bd61-2e5ad1867ead",
      request_id: "5377332e-6a13-415c-8e15-80eae2ba1ddd",
      supplier_id: "e62e6288-7cf8-4217-b42f-3e081fca0e24",
      supplier: "Acme Metals",
      document: "ISO certificate",
      status: "approved",
      expires_on: "2027-01-01",
      expiry_status: "Valid",
      version_id: "862750e4-8f37-4985-89d7-33985b784cdf",
      version_number: 2,
      filename: "iso-9001.pdf",
      uploaded_at: "2026-01-01T00:00:00Z",
    }],
  };
  mocks.company = {
    data: { id: companyId, name: "Manufacturer", time_zone: "Europe/Vienna" },
    error: null,
  };
});

describe("buyer document and compliance pages", () => {
  it("shows filtered document rows, private download, supplier, review, and expiry details", async () => {
    const markup = renderToStaticMarkup(await DocumentsPage({
      params,
      searchParams: Promise.resolve({ q: "ISO", status: "approved" }),
    }));
    expect(markup).toContain("Documents");
    expect(markup).toContain("iso-9001.pdf");
    expect(markup).toContain(`/workspace/${companyId}/documents/862750e4-8f37-4985-89d7-33985b784cdf`);
    expect(markup).toContain("Acme Metals");
    expect(markup).toContain("approved");
    expect(markup).toContain("Valid");
    expect(mocks.rpc).toHaveBeenCalledWith("workspace_document_page", expect.objectContaining({
      requested_status: "approved",
      search_query: "ISO",
    }));
  });

  it("shows missing submissions and hides request actions from viewers", async () => {
    mocks.roleFor.mockResolvedValue("viewer");
    mocks.documentPage = { total: 0, rows: [] };
    const markup = renderToStaticMarkup(await DocumentsPage({
      params,
      searchParams: Promise.resolve({ status: "invalid", page: "invalid" }),
    }));
    expect(markup).toContain("No documents match these filters");
    expect(markup).not.toContain("Request documents");
    expect(mocks.rpc).toHaveBeenCalledWith("workspace_document_page", {
      target_company: companyId,
      page_size: 50,
      page_offset: 0,
    });
  });

  it("renders requested documents without inventing file or expiry metadata", async () => {
    const row = mocks.documentPage.rows[0];
    if (!row) throw new Error("Missing document fixture");
    mocks.documentPage = {
      total: 1,
      rows: [{
        ...row,
        status: "requested",
        version_id: null,
        version_number: null,
        filename: null,
        uploaded_at: null,
        expires_on: null,
        expiry_status: null,
      }],
    };
    const markup = renderToStaticMarkup(await DocumentsPage({
      params,
      searchParams: Promise.resolve({ status: "all" }),
    }));
    expect(markup).toContain("ISO certificate");
    expect(markup).toContain("Not submitted");
    expect(markup).toContain("requested");
  });

  it("redirects out-of-range document pages and surfaces query failures", async () => {
    mocks.documentPage = { total: 0, rows: [] };
    await expect(DocumentsPage({
      params,
      searchParams: Promise.resolve({ page: "4", q: "supplier", status: "all" }),
    })).rejects.toThrow(`REDIRECT /workspace/${companyId}/documents?page=1&status=all&q=supplier`);
    mocks.company = { ...mocks.company, error: { code: "database_error" } };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await expect(DocumentsPage({ params, searchParams: Promise.resolve({}) }))
        .rejects.toThrow("Unable to load documents");
    } finally {
      errorLog.mockRestore();
    }
  });

  it("shows explained compliance results with authorized exports", async () => {
    const markup = renderToStaticMarkup(await CompliancePage({
      params,
      searchParams: Promise.resolve({ page: "1" }),
    }));
    expect(markup).toContain("Current compliance for each active supplier");
    expect(markup).toContain("Pending review does not count as approved");
    expect(markup).toContain("Non-compliant");
    expect(markup).toContain("Download CSV");
    expect(mocks.rpc).toHaveBeenCalledWith("workspace_report_page", expect.objectContaining({
      requested_kind: "compliance",
      page_size: 50,
    }));
  });

  it("shows expiry entries and limits exports/actions for viewers", async () => {
    mocks.roleFor.mockResolvedValue("viewer");
    const markup = renderToStaticMarkup(await ExpiryPage({
      params,
      searchParams: Promise.resolve({}),
    }));
    expect(markup).toContain("Expiry tracking");
    expect(markup).toContain("Expiring");
    expect(markup).not.toContain("Create renewal request");
    expect(markup).not.toContain("Download CSV");
  });

  it("preserves expiry window in pagination and exports", async () => {
    mocks.reportPage.expiry.total = 101;
    try {
      const markup = renderToStaticMarkup(await ExpiryPage({
        params, searchParams: Promise.resolve({ window: "30", page: "2" }),
      }));
      expect(mocks.rpc).toHaveBeenCalledWith("workspace_expiry_page", {
        target_company: companyId, expiry_window: "30", page_size: 50, page_offset: 50,
      });
      expect(markup).toContain("page=3&amp;window=30");
      expect(markup).toContain("/reports/expiry?window=30");
      expect(markup).toContain("window=30&amp;format=pdf");
    } finally {
      mocks.reportPage.expiry.total = 1;
    }
  });

  it("normalizes out-of-range compliance pages", async () => {
    await expect(CompliancePage({
      params,
      searchParams: Promise.resolve({ page: "2" }),
    })).rejects.toThrow(`REDIRECT /workspace/${companyId}/compliance?page=1`);
  });

  it("renders empty paginated report states with authorized exports", () => {
    const markup = renderToStaticMarkup(createElement(WorkspaceReportTable, {
      companyId,
      kind: "compliance",
      page: 2,
      pageSize: 50,
      table: { title: "Supplier compliance", headers: ["Supplier"], rows: [] },
      total: 101,
      canExport: true,
    }));
    expect(markup).toContain("No records to display");
    expect(markup).toContain("Showing 51-100 of 101");
    expect(markup).toContain(`/workspace/${companyId}/compliance?page=1`);
    expect(markup).toContain(`/workspace/${companyId}/compliance?page=3`);
    expect(markup).toContain("Download CSV");
  });
});
