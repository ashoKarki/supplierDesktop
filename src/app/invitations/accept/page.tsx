import Link from "next/link";
import { connection } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AuthShell } from "@/components/auth-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { acceptEmployeeInvitation } from "../actions";

export default async function AcceptInvitationPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; error?: string }>;
}) {
  await connection();
  const { token, error: queryError } = await searchParams;
  const validToken = z.string().regex(/^[0-9a-f]{64}$/).safeParse(token);
  const client = await createSupabaseServerClient();
  const { data: authData, error: authError } = await client.auth.getUser();
  if (authError && authError.name !== "AuthSessionMissingError") {
    console.error("Invitation page authentication failed", { code: authError.code });
    throw new Error("Unable to check invitation session");
  }
  const invitationResult = validToken.success
    ? await client.rpc("preview_company_invitation", {
      invite_token_hash: createHash("sha256").update(validToken.data).digest("hex"),
    })
    : null;
  if (invitationResult?.error) {
    console.error("Employee invitation preview failed", { code: invitationResult.error.code });
    throw new Error("Unable to load invitation");
  }
  const invitation = invitationResult?.data?.[0];
  const next = validToken.success ? `/invitations/accept?token=${validToken.data}` : null;

  return (
    <AuthShell eyebrow="WORKSPACE INVITATION" title="Join a company workspace"
      description="Accept a verified invitation to join your company on SupplierDesk.">
      {!invitation ? <p role="alert" className="form-alert">This invitation is invalid, expired, revoked, or already used.</p> : <>
        <p><strong>{invitation.company_name}</strong> invited <strong>{invitation.invite_email}</strong> as {invitation.invite_role.replaceAll("_", " ")}.</p>
        {queryError === "capacity" && <p role="alert" className="form-alert">This workspace has reached its 10-member limit. Ask its administrator to free a seat.</p>}
        {queryError === "unavailable" && <p role="alert" className="form-alert">The invitation could not be accepted. It may have expired, been revoked, or belong to a different email.</p>}
        {!authData.user ? <div className="auth-bottom">
          <p>Already have a SupplierDesk account? <Link href={`/sign-in?next=${encodeURIComponent(next!)}`}>Sign in to accept</Link></p>
          <p>New to SupplierDesk? <Link href={`/invitations/join?token=${validToken.data}`}>Create an employee account</Link></p>
        </div> : authData.user.email?.toLowerCase() !== invitation.invite_email.toLowerCase()
          ? <p role="alert" className="form-alert">Sign in with the invited email address ({invitation.invite_email}) to accept this invitation.</p>
          : <form action={acceptEmployeeInvitation} className="auth-form">
            <input type="hidden" name="token" value={validToken.data} />
            <button className="button button-dark auth-submit" type="submit">Accept invitation</button>
          </form>}
      </>}
    </AuthShell>
  );
}
