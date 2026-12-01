import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { Icon } from "@/components/icons";
import { WorkspaceShell } from "@/components/workspace-shell";
import { can } from "@/lib/security/permissions";
import { requireUser } from "@/lib/supabase/require-user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supplierRepository } from "@/lib/supabase/suppliers";
import { loadWorkspaceDocumentPage } from "@/lib/supabase/workspace-document-pages";

const pageSize = 50;
const pageNumberSchema = z.coerce.number().int().min(1).max(20_000);
const statusSchema = z.enum([
  "all", "requested", "submitted", "under_review", "approved", "rejected", "expired", "cancelled",
]);

function documentHref(companyId: string, page: number, query: string, status: string) {
  const search = new URLSearchParams({ page: String(page), status });
  if (query) search.set("q", query);
  return `/workspace/${companyId}/documents?${search}`;
}

function displayDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
    .format(new Date(value.length === 10 ? `${value}T00:00:00Z` : value));
}

export default async function DocumentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const parsedCompanyId = z.string().uuid().safeParse((await params).companyId);
  if (!parsedCompanyId.success) notFound();
  const query = await searchParams;
  const parsedPage = pageNumberSchema.safeParse(Array.isArray(query.page) ? undefined : query.page);
  const page = parsedPage.success ? parsedPage.data : 1;
  const parsedStatus = statusSchema.safeParse(Array.isArray(query.status) ? undefined : query.status);
  const selectedStatus = parsedStatus.success ? parsedStatus.data : "all";
  const selectedQuery = typeof query.q === "string" ? query.q.trim().slice(0, 200) : "";

  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, parsedCompanyId.data);
  if (!role || !can(role, "view_workspace")) notFound();
  const { data: company, error } = await client.from("companies").select("id, name")
    .eq("id", parsedCompanyId.data).maybeSingle();
  if (error) {
    console.error("Documents workspace lookup failed", { code: error.code });
    throw new Error("Unable to load documents");
  }
  if (!company) notFound();

  const result = await loadWorkspaceDocumentPage(
    client,
    company.id,
    page,
    pageSize,
    selectedStatus === "all" ? null : selectedStatus,
    selectedQuery || null,
  );
  const pageCount = Math.max(1, Math.ceil(result.total / pageSize));
  if (page > pageCount) {
    redirect(documentHref(company.id, pageCount, selectedQuery, selectedStatus));
  }

  return (
    <WorkspaceShell companyName={company.name} companyId={company.id} role={role} currentSection="documents">
      <div className="workspace-heading"><div>
        <p className="eyebrow">DOCUMENT LIBRARY</p>
        <h1>Documents</h1>
        <p>Current submissions, review status and expiry dates across your suppliers.</p>
      </div>
        {can(role, "manage_requests") && <Link className="button button-dark button-small" href={`/workspace/${company.id}/requests`}>
          <Icon name="plus" /> Request documents
        </Link>}
      </div>
      <section className="directory-card requirement-create" aria-label="Document filters">
        <form className="directory-filters">
          <label className="search-field" htmlFor="document-search">
            <Icon name="search" /><span className="sr-only">Search documents</span>
            <input id="document-search" name="q" placeholder="Search supplier, document or filename" defaultValue={selectedQuery} maxLength={200} />
          </label>
          <label className="sr-only" htmlFor="document-status">Review status</label>
          <select id="document-status" name="status" defaultValue={selectedStatus}>
            <option value="all">All statuses</option>
            <option value="requested">Requested</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <button className="button button-outline button-small" type="submit">Apply filters</button>
        </form>
      </section>
      <section className="directory-card report-section" aria-labelledby="document-list-title">
        <div className="directory-heading">
          <div><h2 id="document-list-title">Supplier documents</h2>
            <p>{result.total} records · latest version shown for each requested document.</p>
          </div>
        </div>
        {result.rows.length === 0 ? <p className="dashboard-empty">No documents match these filters.</p> :
          <div className="report-table-scroll"><table>
            <thead><tr>
              <th scope="col">Document</th><th scope="col">Supplier</th><th scope="col">Version</th>
              <th scope="col">Uploaded</th><th scope="col">Expires</th><th scope="col">Review</th>
              <th scope="col">Expiry</th><th scope="col">Actions</th>
            </tr></thead>
            <tbody>{result.rows.map((row) => (
              <tr key={row.item_id}>
                <td data-label="Document">{row.version_id
                  ? <a href={`/workspace/${company.id}/documents/${row.version_id}`}>{row.filename ?? row.document}</a>
                  : <>{row.document}<small>Not submitted</small></>}</td>
                <td data-label="Supplier"><Link href={`/workspace/${company.id}?q=${encodeURIComponent(row.supplier)}`}>{row.supplier}</Link></td>
                <td data-label="Version">{row.version_number ?? "—"}</td>
                <td data-label="Uploaded">{displayDate(row.uploaded_at)}</td>
                <td data-label="Expires">{displayDate(row.expires_on)}</td>
                <td data-label="Review">{row.status.replaceAll("_", " ")}</td>
                <td data-label="Expiry">{row.expiry_status ?? "—"}</td>
                <td data-label="Actions"><Link href={`/workspace/${company.id}/requests`}>View request</Link></td>
              </tr>
            ))}</tbody>
          </table></div>}
        {result.total > 0 && <nav className="report-pagination" aria-label="Document pages">
          <p>Showing {(page - 1) * pageSize + 1}-{Math.min(page * pageSize, result.total)} of {result.total}</p>
          <div className="report-actions">
            {page > 1
              ? <Link className="button button-outline button-small" href={documentHref(company.id, page - 1, selectedQuery, selectedStatus)}>Previous</Link>
              : <span className="button button-outline button-small" aria-disabled="true">Previous</span>}
            {page < pageCount
              ? <Link className="button button-outline button-small" href={documentHref(company.id, page + 1, selectedQuery, selectedStatus)}>Next</Link>
              : <span className="button button-outline button-small" aria-disabled="true">Next</span>}
          </div>
        </nav>}
      </section>
    </WorkspaceShell>
  );
}
