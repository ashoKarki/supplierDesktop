import Link from "next/link";
import type { ReportKind, ReportTable } from "@/services/report-tables";

export function WorkspaceReportTable({
  companyId,
  kind,
  page,
  pageSize,
  table,
  total,
  canExport,
  expiryWindow,
}: {
  companyId: string;
  kind: ReportKind;
  page: number;
  pageSize: number;
  table: ReportTable;
  total: number;
  canExport: boolean;
  expiryWindow?: string;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const href = (nextPage: number) => {
    const query = new URLSearchParams({ page: String(nextPage) });
    if (expiryWindow) query.set("window", expiryWindow);
    return `/workspace/${companyId}/${kind}?${query}`;
  };
  const exportQuery = new URLSearchParams();
  if (expiryWindow) exportQuery.set("window", expiryWindow);
  const exportHref = (format: "csv" | "pdf") => {
    const query = new URLSearchParams(exportQuery);
    if (format === "pdf") query.set("format", format);
    const suffix = query.toString();
    return `/workspace/${companyId}/reports/${kind}${suffix ? `?${suffix}` : ""}`;
  };
  return (
    <section className="directory-card requirement-create report-section" aria-labelledby={`${kind}-report`}>
      <div className="directory-heading">
        <h2 id={`${kind}-report`}>{table.title}</h2>
        {canExport && <div className="report-actions">
          <a className="button button-outline button-small" href={exportHref("csv")}>Download CSV</a>
          <a className="button button-outline button-small" href={exportHref("pdf")}>Download PDF</a>
        </div>}
      </div>
      {table.rows.length === 0 ? <p className="dashboard-empty">No records to display.</p> :
        <div className="report-table-scroll"><table>
          <thead><tr>{table.headers.map((header) => <th scope="col" key={header}>{header}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex} data-label={table.headers[cellIndex]}>{cell ?? "—"}</td>)}</tr>
          ))}</tbody>
        </table></div>}
      {total > 0 && <nav className="report-pagination" aria-label={`${table.title} pages`}>
        <p>Showing {(page - 1) * pageSize + 1}-{Math.min(page * pageSize, total)} of {total}</p>
        <div className="report-actions">
          {page > 1
            ? <Link className="button button-outline button-small" href={href(page - 1)}>Previous</Link>
            : <span className="button button-outline button-small" aria-disabled="true">Previous</span>}
          {page < pageCount
            ? <Link className="button button-outline button-small" href={href(page + 1)}>Next</Link>
            : <span className="button button-outline button-small" aria-disabled="true">Next</span>}
        </div>
      </nav>}
    </section>
  );
}
