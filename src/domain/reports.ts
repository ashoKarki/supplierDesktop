import { currentDocuments, type Item, type WorkspaceDocuments } from "./dashboard";
import { classifyExpiry, daysUntilDate } from "./document-expiry";

type Status = "Compliant" | "Partially compliant" | "Non-compliant" | "Not assessed";

export function buildReports(data: WorkspaceDocuments, now: Date, timeZone: string) {
  const documents = currentDocuments(data);
  const compliance = data.suppliers.filter((supplier) => supplier.archived_at === null).map((supplier) => {
    const items = documents.filter((document) => document.supplier.id === supplier.id);
    const isExpired = (item: Item) => item.status === "expired"
      || (item.status === "approved" && item.expires_on !== null
        && classifyExpiry(item.expires_on, now, timeZone) === "expired");
    const status: Status = items.length === 0 ? "Not assessed"
      : items.some(({ item }) => item.status === "requested" || item.status === "rejected" || isExpired(item)) ? "Non-compliant"
      : items.some(({ item }) => item.status === "submitted" || item.status === "under_review") ? "Partially compliant"
      : "Compliant";
    return {
      supplier: supplier.name,
      required: items.length,
      approved: items.filter(({ item }) => item.status === "approved"
        && (!item.expires_on || classifyExpiry(item.expires_on, now, timeZone) !== "expired")).length,
      missing: items.filter(({ item }) => item.status === "requested").length,
      expired: items.filter(({ item }) => isExpired(item)).length,
      status,
    };
  });
  const expiry = documents.flatMap(({ item, supplier, requirement }) => {
    if (item.status !== "approved" && item.status !== "expired") return [];
    if (!item.expires_on && item.status !== "expired") return [];
    const days = item.expires_on ? daysUntilDate(item.expires_on, now, timeZone) : null;
    const status = item.status === "expired" || (days !== null && days < 0)
      ? "Expired" : days !== null && days <= 90 ? "Expiring" : "Valid";
    return [{ supplier: supplier.name, document: requirement.name, date: item.expires_on, days, status }];
  });
  const outstanding = documents.flatMap(({ item, supplier, requirement, request }) => {
    if (item.status !== "requested" && item.status !== "rejected") return [];
    const overdue = request.deadline !== null && daysUntilDate(request.deadline, now, timeZone) < 0;
    return [{
      supplier: supplier.name, document: requirement.name, requested: request.created_at,
      deadline: request.deadline, status: overdue ? "Overdue" : item.status === "rejected" ? "Action required" : "Outstanding",
    }];
  });
  compliance.sort((a, b) => a.supplier.localeCompare(b.supplier));
  expiry.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.supplier.localeCompare(b.supplier));
  outstanding.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || a.supplier.localeCompare(b.supplier));
  return { compliance, expiry, outstanding };
}
