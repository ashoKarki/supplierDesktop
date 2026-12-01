import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export default function InvalidInvitationPage() {
  return (
    <AuthShell eyebrow="WORKSPACE INVITATION" title="Invitation unavailable"
      description="The invitation could not be used. It may be expired or revoked, or the provided email may not match.">
      <div className="auth-bottom"><p>Ask a workspace administrator to send a new invitation.</p><p><Link href="/">Return to SupplierDesk</Link></p></div>
    </AuthShell>
  );
}
