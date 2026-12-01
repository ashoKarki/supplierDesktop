"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { invitationAcceptPath, safeInvitationAcceptPath } from "@/lib/auth/invitation-path";
import { getServerEnvironment } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function registerEmployee(form: FormData) {
  const parsed = z.object({
    token: z.string().regex(/^[0-9a-f]{64}$/),
    name: z.string().trim().min(1).max(200),
    email: z.string().trim().max(254).email().toLowerCase(),
    password: z.string().min(12).max(128),
  }).safeParse(Object.fromEntries(form.entries()));
  if (!parsed.success) redirect("/invitations/invalid");

  const client = await createSupabaseServerClient();
  const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
  const { data: invitations, error: inviteError } = await client.rpc("preview_company_invitation", {
    invite_token_hash: tokenHash,
  });
  if (inviteError) {
    console.error("Employee invitation verification failed", { code: inviteError.code });
    redirect("/invitations/invalid");
  }
  const invitation = invitations?.[0];
  if (!invitation || invitation.invite_email.toLowerCase() !== parsed.data.email) {
    redirect("/invitations/invalid");
  }

  const next = invitationAcceptPath(parsed.data.token);
  if (!next) redirect("/invitations/invalid");
  const { data, error } = await client.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${getServerEnvironment().SITE_URL}/auth/callback?next=${encodeURIComponent(next)}`,
      data: { enrollment_type: "employee", full_name: parsed.data.name },
    },
  });
  if (error) {
    console.error("Employee signup failed", { code: error.code });
    redirect(`/invitations/join?token=${parsed.data.token}&error=signup`);
  }
  if (data.session) {
    const { error: signOutError } = await client.auth.signOut();
    if (signOutError) {
      console.error("Unverified employee session sign-out failed", { code: signOutError.code });
      throw new Error("Unable to end unverified employee session");
    }
    redirect(`/invitations/join?token=${parsed.data.token}&error=verification`);
  }
  redirect("/invitations/check-email");
}

export async function acceptEmployeeInvitation(form: FormData) {
  const parsed = z.string().regex(/^[0-9a-f]{64}$/).safeParse(form.get("token"));
  if (!parsed.success) redirect("/invitations/invalid");
  const client = await createSupabaseServerClient();
  const next = safeInvitationAcceptPath(`/invitations/accept?token=${parsed.data}`);
  if (!next) redirect("/invitations/invalid");
  const { data: authData, error: authError } = await client.auth.getUser();
  if (authError || !authData.user) {
    if (authError && authError.name !== "AuthSessionMissingError") {
      console.error("Invitation acceptance authentication failed", { code: authError.code });
    }
    redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  }
  const tokenHash = createHash("sha256").update(parsed.data).digest("hex");
  const { data: companyId, error } = await client.rpc("accept_company_invitation", {
    invite_token_hash: tokenHash,
  });
  if (error || !companyId) {
    console.warn("Employee invitation acceptance rejected", { code: error?.code });
    const result = error?.code === "P1002" ? "capacity" : "unavailable";
    redirect(`/invitations/accept?token=${parsed.data}&error=${result}`);
  }
  redirect(`/workspace/${companyId}`);
}
