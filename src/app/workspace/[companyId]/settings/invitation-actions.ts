"use server";

import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { resendEmailProvider } from "@/lib/email/resend";
import { getServerEnvironment } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/supabase/require-user";

const inviteSchema = z.object({
  companyId: z.string().uuid(),
  email: z.string().trim().max(254).email(),
  role: z.enum(["admin", "quality_manager", "procurement_manager", "reviewer", "viewer"]),
});

export async function inviteEmployee(form: FormData) {
  const parsed = inviteSchema.safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) redirect("/workspace?invitation=invalid");
  const client = await createSupabaseServerClient();
  await requireUser(client);

  const mailSettings = z.object({ apiKey: z.string().min(1), from: z.string().email() })
    .safeParse({ apiKey: process.env.RESEND_API_KEY, from: process.env.RESEND_FROM_EMAIL });
  if (!mailSettings.success) {
    console.error("Employee invitation disabled: email is not configured");
    redirect(`/workspace/${parsed.data.companyId}/settings?invitation=email-unavailable`);
  }
  const { data: company, error: companyError } = await client.from("companies").select("name")
    .eq("id", parsed.data.companyId).maybeSingle();
  if (companyError || !company) {
    console.error("Employee invitation workspace lookup failed", { code: companyError?.code });
    redirect(`/workspace/${parsed.data.companyId}/settings?invitation=failed`);
  }

  const token = randomBytes(32).toString("hex");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data, error } = await client.rpc("create_company_invitation", {
    target_company: parsed.data.companyId,
    invite_email: parsed.data.email,
    invite_role: parsed.data.role,
    invite_token_hash: tokenHash,
  });
  const invitation = data?.[0];
  if (error || !invitation) {
    console.warn("Employee invitation creation rejected", { code: error?.code });
    redirect(`/workspace/${parsed.data.companyId}/settings?invitation=create-failed`);
  }

  const url = `${getServerEnvironment().SITE_URL}/invitations/accept?token=${token}`;
  try {
    await resendEmailProvider(mailSettings.data.apiKey, mailSettings.data.from).send({
      to: parsed.data.email,
      subject: `Invitation to ${company.name} on SupplierDesk`,
      text: `${company.name} invited you to join its SupplierDesk workspace as ${parsed.data.role.replaceAll("_", " ")}.\n\nAccept your invitation within seven days:\n${url}\n\nIf you were not expecting this invitation, you can ignore this email.`,
    });
  } catch {
    console.error("Employee invitation delivery could not be confirmed");
    const { error: revokeError } = await client.rpc("revoke_company_invitation", {
      target_company: parsed.data.companyId,
      target_invitation: invitation.invitation_id,
    });
    if (revokeError) {
      console.error("Undelivered employee invitation could not be revoked", { code: revokeError.code });
    }
    redirect(`/workspace/${parsed.data.companyId}/settings?invitation=delivery-failed`);
  }
  redirect(`/workspace/${parsed.data.companyId}/settings?invitation=sent`);
}

export async function revokeEmployeeInvitation(form: FormData) {
  const parsed = z.object({ companyId: z.string().uuid(), invitationId: z.string().uuid() })
    .safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) redirect("/workspace?invitation=invalid");
  const client = await createSupabaseServerClient();
  await requireUser(client);
  const { data, error } = await client.rpc("revoke_company_invitation", {
    target_company: parsed.data.companyId,
    target_invitation: parsed.data.invitationId,
  });
  if (error || !data) {
    console.warn("Employee invitation revocation rejected", { code: error?.code });
    redirect(`/workspace/${parsed.data.companyId}/settings?invitation=revoke-failed`);
  }
  redirect(`/workspace/${parsed.data.companyId}/settings?invitation=revoked`);
}
