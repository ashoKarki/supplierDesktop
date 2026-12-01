import { NextResponse, type NextRequest } from "next/server";
import { connection } from "next/server";
import { z } from "zod";
import { getServerEnvironment } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeInvitationAcceptPath } from "@/lib/auth/invitation-path";

export async function GET(request: NextRequest) {
  await connection();
  const env = getServerEnvironment();
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/register/verification-error", env.SITE_URL));

  const client = await createSupabaseServerClient();
  const { error: authError } = await client.auth.exchangeCodeForSession(code);
  if (authError) {
    console.error("Verification callback failed", { code: authError.code });
    return NextResponse.redirect(new URL("/register/verification-error", env.SITE_URL));
  }

  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError || !userData.user) {
    console.error("Verified user lookup failed", { code: userError?.code });
    return NextResponse.redirect(new URL("/register/verification-error", env.SITE_URL));
  }
  const metadata = z.object({ enrollment_type: z.string().optional() })
    .safeParse(userData.user.user_metadata);
  const enrollmentType = metadata.success ? metadata.data.enrollment_type : undefined;
  const invitationPath = safeInvitationAcceptPath(request.nextUrl.searchParams.get("next"));

  if (enrollmentType !== "employee") {
    const { error: workspaceError } = await client.rpc("create_owner_workspace");
    if (workspaceError) {
      console.error("Workspace provisioning failed", { code: workspaceError.code });
      return NextResponse.redirect(new URL("/register/verification-error", env.SITE_URL));
    }
  }
  return NextResponse.redirect(new URL(invitationPath ?? "/workspace", env.SITE_URL));
}
