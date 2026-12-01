"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeInvitationAcceptPath } from "@/lib/auth/invitation-path";
import { signInOwner } from "@/services/owner-sign-in";

export async function signIn(
  _previous: { ok: boolean } | null,
  form: FormData,
): Promise<{ ok: boolean }> {
  const client = await createSupabaseServerClient();
  const result = await signInOwner(Object.fromEntries(form.entries()), {
    async signIn(email, password) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      if (error) console.error("User sign-in failed", { code: error.code });
      return !error;
    },
    async enrollmentType() {
      const { data, error } = await client.auth.getUser();
      if (error) {
        console.error("Signed-in user lookup failed", { code: error.code });
        return null;
      }
      const metadata = z.object({ enrollment_type: z.string().optional() })
        .safeParse(data.user.user_metadata);
      return metadata.success ? metadata.data.enrollment_type ?? null : null;
    },
    async provision() {
      const { error } = await client.rpc("create_owner_workspace");
      if (error) console.error("Workspace provisioning failed", { code: error.code });
      return !error;
    },
  });
  if (!result.ok) return result;
  redirect(safeInvitationAcceptPath(String(form.get("next") ?? "")) ?? "/workspace");
}
