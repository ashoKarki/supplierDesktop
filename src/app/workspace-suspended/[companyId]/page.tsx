import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { AuthShell } from "@/components/auth-shell";
import { can } from "@/lib/security/permissions";
import { requireUser } from "@/lib/supabase/require-user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supplierRepository } from "@/lib/supabase/suppliers";

export default async function SuspendedWorkspace({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  await connection();
  const companyId = z.string().uuid().safeParse((await params).companyId);
  if (!companyId.success) notFound();
  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, companyId.data);
  if (!role || !can(role, "view_workspace")) notFound();

  const { data: company, error } = await client.from("companies").select("name")
    .eq("id", companyId.data).maybeSingle();
  if (error) {
    console.error("Suspended workspace lookup failed", { code: error.code });
    throw new Error("Unable to load suspended workspace");
  }
  if (!company) notFound();

  return (
    <AuthShell
      eyebrow="WORKSPACE SUSPENDED"
      title={company.name}
      description="Workspace access is paused because the trial ended or a subscription needs attention. Company data is retained for six months after suspension."
    >
      {can(role, "manage_billing")
        ? <p><Link className="button button-dark" href={`/billing/${companyId.data}`}>Review billing and restore access</Link></p>
        : <p>Ask a company owner or administrator to restore workspace access.</p>}
      <p><Link className="back-link" href="/workspace">Return to workspaces</Link></p>
    </AuthShell>
  );
}
