import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { WorkspaceReportTable } from "@/components/workspace-report-table";
import { WorkspaceShell } from "@/components/workspace-shell";
import { can } from "@/lib/security/permissions";
import { requireUser } from "@/lib/supabase/require-user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supplierRepository } from "@/lib/supabase/suppliers";
import { expiryWindows, loadWorkspaceExpiryPage } from "@/lib/supabase/workspace-reports";
import { reportTableForRows } from "@/services/report-tables";

const pageSize = 50;

export default async function ExpiryPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ page?: string | string[]; window?: string | string[] }>;
}) {
  await connection();
  const companyId = z.string().uuid().safeParse((await params).companyId);
  if (!companyId.success) notFound();
  const search = await searchParams;
  const parsedWindow = z.enum(expiryWindows).safeParse(search.window ?? "all");
  if (!parsedWindow.success) notFound();
  const window = parsedWindow.data;
  const parsedPage = z.coerce.number().int().min(1).max(20_000)
    .safeParse(Array.isArray(search.page) ? undefined : search.page);
  const page = parsedPage.success ? parsedPage.data : 1;
  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, companyId.data);
  if (!role || !can(role, "view_workspace")) notFound();
  const { data: company, error } = await client.from("companies").select("id, name, time_zone")
    .eq("id", companyId.data).maybeSingle();
  if (error) {
    console.error("Expiry workspace lookup failed", { code: error.code });
    throw new Error("Unable to load expiry tracking");
  }
  if (!company) notFound();
  const result = await loadWorkspaceExpiryPage(client, company.id, window, page, pageSize);
  const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
  if (page > lastPage) redirect(`/workspace/${company.id}/expiry?window=${window}&page=${lastPage}`);

  return (
    <WorkspaceShell companyName={company.name} companyId={company.id} role={role} currentSection="expiry">
      <div className="workspace-heading"><div>
        <p className="eyebrow">RENEWAL TRACKING</p>
        <h1>Expiry tracking</h1>
        <p>Approved and expired documents, with status based on the next 90 days.</p>
      </div>
        {can(role, "manage_requests") && <Link className="button button-dark button-small" href={`/workspace/${company.id}/requests`}>
          Create renewal request
        </Link>}
      </div>
      <p className="dashboard-context">
        Dates use {company.time_zone}; expiry status is calculated using the company&apos;s local calendar day.
        Open a supplier request to review history or ask for a replacement.
      </p>
      <nav className="expiry-filters" aria-label="Expiry windows">
        {expiryWindows.map((value) => <Link
          key={value}
          className={`button button-small ${window === value ? "button-dark" : "button-outline"}`}
          href={`/workspace/${company.id}/expiry?window=${value}`}
          aria-current={window === value ? "page" : undefined}
        >{value === "all" ? "All" : value === "expired" ? "Expired" : `${value} days`}</Link>)}
      </nav>
      <WorkspaceReportTable
        companyId={company.id}
        kind="expiry"
        page={page}
        pageSize={pageSize}
        table={reportTableForRows("expiry", result.rows)}
        total={result.total}
        canExport={can(role, "export_data")}
        expiryWindow={window}
      />
    </WorkspaceShell>
  );
}
