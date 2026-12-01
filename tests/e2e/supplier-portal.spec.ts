import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PDFParse } from "pdf-parse";
import type { Database } from "../../src/lib/supabase/database.types";

const statusSchema = z.object({
  API_URL: z.literal("http://127.0.0.1:54321"),
  ANON_KEY: z.string().min(1),
  SERVICE_ROLE_KEY: z.string().min(1),
});

let admin: SupabaseClient<Database>;
let owner: SupabaseClient<Database>;
let userId: string | undefined;
let invitedUserId: string | undefined;
let companyId: string | undefined;
let requestId: string;
let email: string;
let password: string;
let tokens: string[];

async function submitReview(page: Page, button: Locator, status: Locator, expectedStatus: string) {
  const actionPath = new URL(page.url()).pathname;
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === actionPath);
  await button.click();
  const response = await responsePromise;
  expect(response.ok()).toBe(true);
  await page.reload();
  await expect(status).toHaveText(expectedStatus, { timeout: 15_000 });
}

test.beforeEach(async () => {
  userId = undefined;
  invitedUserId = undefined;
  companyId = undefined;
  tokens = [];
  const raw: unknown = JSON.parse(execFileSync("./node_modules/.bin/supabase", ["status", "--output", "json"], {
    encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }));
  const status = statusSchema.parse(raw);
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  admin = createClient<Database>(status.API_URL, status.SERVICE_ROLE_KEY, options);
  owner = createClient<Database>(status.API_URL, status.ANON_KEY, options);
  email = `portal-e2e-${randomUUID()}@example.test`;
  password = `Test-${randomUUID()}-only`;
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: {
    enrollment_type: "owner", administrator_name: "Test Owner", company_name: "Portal Test Manufacturer",
    country: "AT", business_details: "Disposable local test",
  } });
  if (user.error || !user.data.user) throw new Error("Unable to create portal test user");
  userId = user.data.user.id;
  if ((await owner.auth.signInWithPassword({ email, password })).error) throw new Error("Unable to sign in test user");
  const company = await owner.rpc("create_owner_workspace");
  if (company.error || !company.data) throw new Error("Unable to create test company");
  companyId = company.data;
  const supplier = await owner.from("suppliers").insert({ company_id: companyId, name: "Portal Test Supplier" }).select("id").single();
  if (supplier.error || !supplier.data) throw new Error("Unable to create test supplier");
  const requirements = await owner.from("document_requirements").insert([
    { company_id: companyId, name: "Certificate A", renewal_months: 12 },
    { company_id: companyId, name: "Certificate B", renewal_months: 12 },
  ]).select("id");
  if (requirements.error) throw new Error("Unable to create test requirements");
  const request = await owner.rpc("create_document_request", {
    target_company: companyId, target_supplier: supplier.data.id, requirement_ids: requirements.data.map((item) => item.id),
    submission_deadline: "2030-01-20",
  });
  if (request.error || !request.data) throw new Error("Unable to create test request");
  requestId = request.data;
});

test.afterEach(async () => {
  const failures: string[] = [];
  if (companyId) {
    const versions = await admin.from("document_versions").select("storage_path").eq("company_id", companyId);
    if (versions.error) failures.push("find test objects");
    else if (versions.data.length) {
      const removed = await admin.storage.from("supplierdesk-documents").remove(versions.data.map((version) => version.storage_path));
      if (removed.error) failures.push("delete test objects");
    }
    const company = await admin.from("companies").delete().eq("id", companyId);
    if (company.error) failures.push("delete test company");
  }
  if (userId && (await admin.auth.admin.deleteUser(userId)).error) failures.push("delete test user");
  if (invitedUserId && (await admin.auth.admin.deleteUser(invitedUserId)).error) failures.push("delete invited test user");
  const secret = process.env.PLAYWRIGHT_RATE_SECRET;
  if (!secret) failures.push("missing test rate-limit secret");
  else {
    const keys = [createHmac("sha256", secret).update("local").digest("hex"),
      ...tokens.map((token) => createHash("sha256").update(token).digest("hex"))];
    try {
      execFileSync("docker", [
        "exec", "supabase_db_supplierDesktop", "psql", "-U", "postgres", "-d", "postgres",
        "-v", "ON_ERROR_STOP=1", "-c",
        `delete from public.supplier_portal_rate_limits where key_hash in (${keys.map((key) => `'${key}'`).join(",")})`,
      ], { stdio: ["ignore", "ignore", "pipe"] });
    } catch {
      failures.push("delete test rate-limit keys");
    }
  }
  if (failures.length) throw new Error(`Portal test cleanup failed: ${failures.join(", ")}`);
});

test("mobile workspace navigation and document tables remain usable", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const route of ["/", "/register"]) {
    await page.goto(route);
    const accessibility = await new AxeBuilder({ page }).analyze();
    expect(accessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  }
  await page.goto("/sign-in");
  await page.getByLabel("Business email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/workspace/);
  await page.goto(`/workspace/${companyId}/dashboard`);
  const complianceChart = page.locator(".dashboard-chart").filter({ hasText: "Supplier compliance" });
  await expect(complianceChart).toContainText("Non-compliant");
  await expect(complianceChart).toContainText("1");
  const documentChart = page.locator(".dashboard-chart").filter({ hasText: "Document status" });
  await expect(documentChart).toContainText("Missing");
  await expect(documentChart).toContainText("2");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const dashboardAccessibility = await new AxeBuilder({ page }).analyze();
  expect(dashboardAccessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  await page.goto(`/workspace/${companyId}/documents`);
  const navigation = page.getByRole("navigation", { name: "Workspace navigation" });
  await navigation.getByRole("link", { name: "Team members" }).click();
  await expect(page.getByRole("heading", { name: "Team members" })).toBeVisible();
  await navigation.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page.locator("td[data-label='Document']").first()).toBeVisible();
  expect(await page.locator("td[data-label='Document']").first().evaluate((element) =>
    getComputedStyle(element, "::before").content)).toBe('"Document"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await navigation.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(page.locator("td[data-label='Supplier']").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto(`/workspace/${companyId}/requests`);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
});

test("mobile supplier submits, resubmits after rejection, and sees both languages", async ({ page, browser }) => {
  test.setTimeout(90_000);
  await page.goto("/sign-in");
  await page.getByLabel("Business email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/workspace$/, { timeout: 15_000 });
  await page.getByRole("link", { name: /Portal Test Manufacturer/ }).click();
  await expect(page).toHaveURL(new RegExp(`/workspace/${companyId}/dashboard$`));
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".summary-card").filter({ hasText: "Missing documents" })).toContainText("2");
  await page.goto(`/workspace/${companyId}/requests`);
  await page.getByRole("button", { name: "Create supplier link" }).click();
  const link = await page.getByLabel(/Copy and securely share this link/).inputValue();
  const token = new URL(link).pathname.split("/").pop();
  if (!token) throw new Error("Supplier token was not returned");
  tokens.push(token);
  const supplierContext = await browser.newContext({ viewport: { width: 375, height: 812 } });
  const supplier = await supplierContext.newPage();
  try {
    await supplier.goto(link);
    await expect(supplier.getByRole("heading", { name: "Upload your documents" })).toBeVisible();
    await expect(supplier.getByText("Submission deadline: 2030-01-20 (Europe/Vienna).")).toBeVisible();
    await supplier.getByRole("link", { name: "Deutsch" }).click();
    await expect(supplier).toHaveURL(/lang=de/, { timeout: 15_000 });
    await expect(supplier.getByRole("heading", { name: "Laden Sie Ihre Dokumente hoch" })).toBeVisible({ timeout: 15_000 });
    await expect(supplier.getByText("Einreichungsfrist: 2030-01-20 (Europe/Vienna).")).toBeVisible();
    const germanAccessibility = await new AxeBuilder({ page: supplier }).include("main").analyze();
    expect(germanAccessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
    const germanItem = supplier.locator(".supplier-document-item").filter({ hasText: "Certificate A" });
    await germanItem.locator('input[type="file"]').setInputFiles({
      name: "Certificate A.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 disposable test"),
    });
    await germanItem.getByRole("button", { name: "Dokument einreichen" }).click();
    await expect(supplier).toHaveURL(/lang=de&uploaded=1/, { timeout: 15_000 });
    await expect(germanItem.locator(".document-status")).toHaveText("Eingereicht", { timeout: 15_000 });
    await expect(supplier.getByRole("status")).toContainText("Das Dokument wurde zur Prüfung eingereicht");
    await supplier.getByRole("link", { name: "English" }).click();
    await expect(supplier).toHaveURL(/lang=en/, { timeout: 15_000 });
    const englishAccessibility = await new AxeBuilder({ page: supplier }).include("main").analyze();
    expect(englishAccessibility.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
    const englishItem = supplier.locator(".supplier-document-item").filter({ hasText: "Certificate B" });
    await englishItem.locator('input[type="file"]').setInputFiles({
      name: "Certificate B.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 disposable test"),
    });
    await englishItem.getByRole("button", { name: "Submit document" }).click();
    await expect(supplier).toHaveURL(/lang=en&uploaded=1/, { timeout: 15_000 });
    await expect(englishItem.locator(".document-status")).toHaveText("Submitted", { timeout: 15_000 });
    await expect(supplier.getByRole("status")).toContainText("Document submitted for review");
    await page.reload();
    await expect(page.getByRole("heading", { name: "Recent supplier submissions" })).toBeVisible();
    const first = page.locator(".document-item").filter({ hasText: "Certificate A" });
    await submitReview(page, first.getByRole("button", { name: "Start review" }),
      first.locator(".document-status"), "under review");
    await first.getByLabel("Review notes (required for rejection)").fill("Please provide a signature");
    await submitReview(page, first.getByRole("button", { name: "Reject" }),
      first.locator(".document-status"), "rejected");
    const second = page.locator(".document-item").filter({ hasText: "Certificate B" });
    await submitReview(page, second.getByRole("button", { name: "Start review" }),
      second.locator(".document-status"), "under review");
    await submitReview(page, second.getByRole("button", { name: "Approve" }),
      second.locator(".document-status"), "approved");
    await supplier.reload();
    const rejected = supplier.locator(".supplier-document-item").filter({ hasText: "Certificate A" });
    await expect(rejected).toContainText("Please provide a signature");
    await rejected.locator('input[type="file"]').setInputFiles({
      name: "replacement.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 replacement test"),
    });
    await rejected.getByRole("button", { name: "Submit document" }).click();
    await expect(supplier).toHaveURL(/lang=en&uploaded=1/, { timeout: 15_000 });
    await expect(rejected.locator(".document-status")).toHaveText("Submitted", { timeout: 15_000 });
    await expect(supplier.getByRole("status")).toContainText("Document submitted for review");
    await page.reload();
    await submitReview(page, first.getByRole("button", { name: "Start review" }),
      first.locator(".document-status"), "under review");
    await submitReview(page, first.getByRole("button", { name: "Approve" }),
      first.locator(".document-status"), "approved");
    await expect(second.locator(".document-status")).toHaveText("approved", { timeout: 15_000 });
  } finally {
    await supplierContext.close();
  }
});

test("supplier upload-link responses prevent caching, indexing, and referrer leakage", async ({ page }) => {
  const issued = await owner.rpc("create_supplier_upload_link", {
    target_company: companyId ?? "",
    target_request: requestId,
  });
  if (issued.error || !issued.data) throw new Error("Unable to create test supplier link");
  tokens.push(issued.data);
  const portalResponse = await page.goto(`/supplier/upload/${issued.data}`, { waitUntil: "domcontentloaded" });
  expect(portalResponse?.headers()["cache-control"]).toContain("no-store");
  expect(portalResponse?.headers()["referrer-policy"]).toBe("strict-origin");
  expect(portalResponse?.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
});

test("employee invitation links are not cached, indexed, or sent as referrers", async ({ page }) => {
  const response = await page.goto(`/invitations/accept?token=${"0".repeat(64)}`);
  expect(response?.headers()["cache-control"]).toContain("no-store");
  expect(response?.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response?.headers()["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
  await expect(page.locator("p.form-alert[role='alert']")).toContainText("invalid, expired, revoked, or already used");
});

for (const invitedRole of ["viewer", "reviewer"] as const) {
test(`an invited ${invitedRole} signs in and joins the invited company`, async ({ page }) => {
  const inviteEmail = `employee-e2e-${randomUUID()}@example.test`;
  const invitePassword = `Employee-${randomUUID()}-only`;
  const created = await admin.auth.admin.createUser({
    email: inviteEmail,
    password: invitePassword,
    email_confirm: true,
    user_metadata: { enrollment_type: "employee", full_name: "Invited Test Employee" },
  });
  if (created.error || !created.data.user) throw new Error("Unable to create invited test employee");
  invitedUserId = created.data.user.id;

  const token = randomBytes(32).toString("hex");
  const invitation = await owner.rpc("create_company_invitation", {
    target_company: companyId ?? "",
    invite_email: inviteEmail,
    invite_role: invitedRole,
    invite_token_hash: createHash("sha256").update(token).digest("hex"),
  });
  if (invitation.error || !invitation.data?.length) throw new Error("Unable to create employee invitation");

  const invitePath = `/invitations/accept?token=${token}`;
  await page.goto(`/sign-in?next=${encodeURIComponent(invitePath)}`);
  await page.getByLabel("Business email").fill(inviteEmail);
  await page.getByLabel("Password").fill(invitePassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(new RegExp(`/invitations/accept\\?token=${token}$`), { timeout: 15_000 });
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page).toHaveURL(new RegExp(`/workspace/${companyId}$`));

  const membership = await admin.from("company_memberships").select("role")
    .eq("company_id", companyId ?? "").eq("user_id", invitedUserId).single();
  expect(membership.error).toBeNull();
  expect(membership.data?.role).toBe(invitedRole);
  await page.goto(`/workspace/${companyId}/dashboard`);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`/workspace/${companyId}/requests`);
  await expect(page.getByRole("heading", { name: "Document requests" })).toBeVisible();
});
}

test("invalid, expired and revoked links show the same safe message", async ({ page }) => {
  const issued = await owner.rpc("create_supplier_upload_link", { target_company: companyId ?? "", target_request: requestId });
  if (issued.error || !issued.data) throw new Error("Unable to create test supplier link");
  tokens.push(issued.data);
  const tokenHash = createHash("sha256").update(issued.data).digest("hex");
  const expired = await admin.from("supplier_upload_links").update({ expires_at: "2020-01-01T00:00:00Z" }).eq("token_hash", tokenHash);
  if (expired.error) throw new Error("Unable to expire test link");
  const invalidResponse = await page.goto(`/supplier/upload/${"0".repeat(64)}`);
  expect(invalidResponse?.status()).toBe(404);
  const invalidText = await page.locator("main").innerText();
  const expiredResponse = await page.goto(`/supplier/upload/${issued.data}`);
  expect(expiredResponse?.status()).toBe(404);
  expect(await page.locator("main").innerText()).toBe(invalidText);
  const other = await owner.rpc("create_supplier_upload_link", { target_company: companyId ?? "", target_request: requestId });
  if (other.error || !other.data) throw new Error("Unable to create revocation fixture");
  tokens.push(other.data);
  const revoked = await admin.rpc("revoke_supplier_link_hash", {
    target_company: companyId ?? "", target_hash: createHash("sha256").update(other.data).digest("hex"),
  });
  if (revoked.error) throw new Error("Unable to revoke test link");
  const revokedResponse = await page.goto(`/supplier/upload/${other.data}`);
  expect(revokedResponse?.status()).toBe(404);
  expect(await page.locator("main").innerText()).toBe(invalidText);
});

test("reports and CSV exports are restricted to the selected company", async ({ page }) => {
  const other = await admin.from("companies").insert({
    name: "Other private company", country: "AT", business_details: "Disposable report test",
  }).select("id").single();
  if (other.error || !other.data) throw new Error("Unable to create other test company");
  try {
    const supplier = await admin.from("suppliers").insert({ company_id: other.data.id, name: "Other private supplier" });
    if (supplier.error) throw new Error("Unable to create other test supplier");
    await page.goto("/sign-in");
    await page.getByLabel("Business email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/workspace$/, { timeout: 15_000 });
    await page.goto(`/workspace/${companyId}/reports`);
    await expect(page.getByRole("heading", { name: "Supplier compliance" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Portal Test Supplier" }).first()).toBeVisible();
    await expect(page.getByText("Other private supplier")).toHaveCount(0);
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download CSV" }).first().click();
    const download = await downloadPromise;
    const stream = await download.createReadStream();
    let csv = "";
    for await (const chunk of stream) csv += String(chunk);
    expect(csv).toContain("Portal Test Supplier");
    expect(csv).not.toContain("Other private supplier");
    const pdfPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download PDF" }).first().click();
    const pdfDownload = await pdfPromise;
    const pdfStream = await pdfDownload.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of pdfStream) {
      const value: unknown = chunk;
      if (!Buffer.isBuffer(value)) throw new Error("Unexpected PDF download chunk");
      chunks.push(value);
    }
    const parser = new PDFParse({ data: Buffer.concat(chunks) });
    try {
      const pdf = await parser.getText();
      expect(pdf.text).toContain("Portal Test Supplier");
      expect(pdf.text).not.toContain("Other private supplier");
    } finally {
      await parser.destroy();
    }
    const deniedPage = await page.goto(`/workspace/${other.data.id}/reports`);
    expect(deniedPage?.status()).toBe(404);
    const deniedExport = await page.request.get(`/workspace/${other.data.id}/reports/compliance`);
    expect(deniedExport.status()).toBe(404);
    const deniedPdf = await page.request.get(`/workspace/${other.data.id}/reports/compliance?format=pdf`);
    expect(deniedPdf.status()).toBe(404);
  } finally {
    const deleted = await admin.from("companies").delete().eq("id", other.data.id);
    if (deleted.error) throw new Error("Unable to delete other test company");
  }
});
