import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import type { ReportKind } from "@/services/report-tables";

const reportPageSchema = z.object({
  total: z.number().int().nonnegative(),
  rows: z.array(z.unknown()),
});

export const expiryWindows = ["all", "expired", "7", "30", "60", "90"] as const;
export type ExpiryWindow = (typeof expiryWindows)[number];

function assertPage(page: number, pageSize: number) {
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 10_000) {
    throw new Error("Invalid report page");
  }
}

export async function loadWorkspaceReportPage(
  client: SupabaseClient<Database>,
  companyId: string,
  kind: ReportKind,
  page: number,
  pageSize = 50,
) {
  assertPage(page, pageSize);
  const { data, error } = await client.rpc("workspace_report_page", {
    target_company: companyId,
    requested_kind: kind,
    page_size: pageSize,
    page_offset: (page - 1) * pageSize,
  });
  if (error) {
    console.error("Workspace report page failed", { code: error.code, kind });
    throw new Error("Unable to load report");
  }
  return reportPageSchema.parse(data);
}

export async function loadWorkspaceExpiryPage(
  client: SupabaseClient<Database>, companyId: string, window: ExpiryWindow, page: number, pageSize = 50,
) {
  assertPage(page, pageSize);
  const { data, error } = await client.rpc("workspace_expiry_page", {
    target_company: companyId, expiry_window: window, page_size: pageSize, page_offset: (page - 1) * pageSize,
  });
  if (error) {
    console.error("Workspace expiry page failed", { code: error.code });
    throw new Error("Unable to load expiry report");
  }
  return reportPageSchema.parse(data);
}
