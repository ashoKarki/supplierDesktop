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
import { loadWorkspaceReportPage } from "@/lib/supabase/workspace-reports";
import { reportTableForRows } from "@/services/report-tables";

const pageSize = 50;

export default async function CompliancePage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await connection();
  const companyId = z.string().uuid().safeParse((await params).companyId);
  if (!companyId.success) notFound();
  const search = await searchParams;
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
    console.error("Compliance workspace lookup failed", { code: error.code });
    throw new Error("Unable to load compliance workspace");
  }
  if (!company) notFound();
  const result = await loadWorkspaceReportPage(client, company.id, "compliance", page, pageSize);
  const lastPage = Math.max(1, Math.ceil(result.total / pageSize));
  if (page > lastPage) redirect(`/workspace/${company.id}/compliance?page=${lastPage}`);

  return (
    <WorkspaceShell companyName={company.name} companyId={company.id} role={role} currentSection="compliance">
      <div className="workspace-heading"><div>
        <p className="eyebrow">SUPPLIER ASSURANCE</p>
        <h1>Compliance</h1>
        <p>Current compliance for each active supplier, based on the latest request per requirement.</p>
      </div>
        <Link className="button button-outline button-small" href={`/workspace/${company.id}/requirements`}>Manage requirements</Link>
      </div>
      <p className="dashboard-context">
        Dates use {company.time_zone}. Pending review does not count as approved; rejected, missing and expired documents remain visible.
        Any rejected, missing or expired document makes a supplier non-compliant. Pending reviews without those issues are partially compliant.
        Suppliers without current requirements are not assessed.
      </p>
      <WorkspaceReportTable
        companyId={company.id}
        kind="compliance"
        page={page}
        pageSize={pageSize}
        table={reportTableForRows("compliance", result.rows)}
        total={result.total}
        canExport={can(role, "export_data")}
      />
    </WorkspaceShell>
  );
}
