import Link from "next/link";
import { connection } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AuthShell } from "@/components/auth-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { registerEmployee } from "../actions";

export default async function JoinWorkspacePage({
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
    console.error("Employee registration session lookup failed", { code: authError.code });
    throw new Error("Unable to check account session");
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
  if (authData.user && validToken.success) {
    return <AuthShell eyebrow="WORKSPACE INVITATION" title="Invitation ready"
      description="You are already signed in. Continue to accept your invitation.">
      <Link className="button button-dark auth-submit" href={`/invitations/accept?token=${validToken.data}`}>Continue</Link>
    </AuthShell>;
  }

  return (
    <AuthShell eyebrow="EMPLOYEE ACCOUNT" title="Create your account"
      description="Your verified company invitation will connect this account to its workspace.">
      {!invitation ? <p role="alert" className="form-alert">This invitation is invalid, expired, revoked, or already used.</p> : <>
        <p>Join <strong>{invitation.company_name}</strong> as {invitation.invite_role.replaceAll("_", " ")}.</p>
        {queryError === "signup" && <p role="alert" className="form-alert">An account could not be created. The email may already be registered; sign in instead.</p>}
        {queryError === "verification" && <p role="alert" className="form-alert">Email verification is required. Check your email, then sign in.</p>}
        <form action={registerEmployee} className="auth-form">
          <input type="hidden" name="token" value={validToken.data} />
          <label className="field"><span>Your name</span>
            <input name="name" autoComplete="name" required maxLength={200} />
          </label>
          <label className="field"><span>Invited business email</span>
            <input name="email" type="email" autoComplete="email" defaultValue={invitation.invite_email} required maxLength={254} />
          </label>
          <label className="field"><span>Password</span>
            <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            <small>Use at least 12 characters.</small>
          </label>
          <button className="button button-dark auth-submit" type="submit">Create account</button>
        </form>
        <div className="auth-bottom"><p>Already registered? <Link href={`/sign-in?next=${encodeURIComponent(`/invitations/accept?token=${validToken.data}`)}`}>Sign in</Link></p></div>
      </>}
    </AuthShell>
  );
}
