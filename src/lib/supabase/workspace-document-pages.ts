import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import type { DocumentStatus } from "@/domain/document-state";

type DocumentPageStatus = Exclude<DocumentStatus, "superseded">;

const pageSchema = z.object({
  total: z.number().int().nonnegative(),
  rows: z.array(z.object({
    item_id: z.string().uuid(),
    request_id: z.string().uuid(),
    supplier_id: z.string().uuid(),
    supplier: z.string(),
    document: z.string(),
    status: z.enum(["requested", "submitted", "under_review", "approved", "rejected", "expired", "cancelled"]),
    expires_on: z.iso.date().nullable(),
    expiry_status: z.enum(["Expired", "Expiring", "Valid"]).nullable(),
    version_id: z.string().uuid().nullable(),
    version_number: z.number().int().positive().nullable(),
    filename: z.string().nullable(),
    uploaded_at: z.string().nullable(),
  })),
});

export async function loadWorkspaceDocumentPage(
  client: SupabaseClient<Database>,
  companyId: string,
  page: number,
  pageSize: number,
  status: DocumentPageStatus | null,
  query: string | null,
) {
  if (!Number.isSafeInteger(page) || page < 1
    || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    throw new Error("Invalid document page");
  }
  const { data, error } = await client.rpc("workspace_document_page", {
    target_company: companyId,
    page_size: pageSize,
    page_offset: (page - 1) * pageSize,
    ...(status ? { requested_status: status } : {}),
    ...(query ? { search_query: query } : {}),
  });
  if (error) {
    console.error("Workspace document page failed", { code: error.code });
    throw new Error("Unable to load documents");
  }
  return pageSchema.parse(data);
}
