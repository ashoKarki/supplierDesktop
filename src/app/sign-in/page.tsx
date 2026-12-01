import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <AuthShell
      eyebrow="WELCOME BACK"
      title="Sign in to SupplierDesk"
      description="Access your company workspace and pick up where you left off."
    >
      <SignInForm next={next} />
      <div className="auth-bottom">
        <p>New to SupplierDesk? <Link href="/register">Create a company account</Link></p>
        <p>Verify your email before signing in. Employees can sign in after accepting a company invitation.</p>
      </div>
    </AuthShell>
  );
}
