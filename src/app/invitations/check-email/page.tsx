import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export default function InvitationCheckEmailPage() {
  return (
    <AuthShell eyebrow="VERIFY YOUR EMAIL" title="Check your inbox"
      description="We sent a verification link to the invited email address. Verify it in this browser to continue joining the workspace.">
      <div className="auth-bottom"><p>Already verified? <Link href="/sign-in">Sign in</Link></p></div>
    </AuthShell>
  );
}
