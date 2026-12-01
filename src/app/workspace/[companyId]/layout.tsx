import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { can } from "@/lib/security/permissions";
import { requireUser } from "@/lib/supabase/require-user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supplierRepository } from "@/lib/supabase/suppliers";

export default async function CompanyWorkspaceLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ companyId: string }>;
}) {
  await connection();
  const companyId = z.string().uuid().safeParse((await params).companyId);
  if (!companyId.success) notFound();

  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, companyId.data);
  if (!role || !can(role, "view_workspace")) notFound();

  const usage = await client.rpc("company_plan_usage", { target_company: companyId.data });
  if (usage.error) {
    console.error("Workspace status lookup failed", { code: usage.error.code });
    throw new Error("Unable to verify workspace status");
  }
  if (usage.data[0]?.status === "suspended") {
    redirect(`/workspace-suspended/${companyId.data}`);
  }
  return children;
}
