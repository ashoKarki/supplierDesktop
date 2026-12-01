import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args?: Record<string, unknown>) => Promise<{
    data: unknown;
    error: { code: string } | null;
  }>>(),
  from: vi.fn(),
  getUser: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  send: vi.fn<(message: { to: string; subject: string; text: string }) => Promise<void>>(),
  requireUser: vi.fn(),
  redirect: vi.fn((path: string): never => { throw new Error(`REDIRECT ${path}`); }),
  company: {
    data: { name: "Example Company" } as { name: string } | null,
    error: null as { code: string } | null,
  },
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/env", () => ({ getServerEnvironment: () => ({ SITE_URL: "https://supplierdesk.example" }) }));
vi.mock("@/lib/supabase/require-user", () => ({ requireUser: mocks.requireUser }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({
    rpc: mocks.rpc,
    from: mocks.from,
    auth: { getUser: mocks.getUser, signUp: mocks.signUp, signOut: mocks.signOut },
  }),
}));
vi.mock("@/lib/email/resend", () => ({
  resendEmailProvider: () => ({ send: mocks.send }),
}));

import { acceptEmployeeInvitation, registerEmployee } from "../../src/app/invitations/actions";
import {
  inviteEmployee,
  revokeEmployeeInvitation,
} from "../../src/app/workspace/[companyId]/settings/invitation-actions";

const companyId = "d9aa6857-7de8-4771-8c82-aa114a916431";
const invitationId = "ce5f2329-2ae9-4c73-935e-0e357ff86a68";
const token = "a".repeat(64);

function form(values: Record<string, string>) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, value);
  return result;
}

function employeeForm(values: Record<string, string> = {}) {
  return form({
    token,
    name: "Ada Employee",
    email: "employee@example.test",
    password: "a secure employee password",
    ...values,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "resend-key");
  vi.stubEnv("RESEND_FROM_EMAIL", "SupplierDesk@example.test");
  mocks.requireUser.mockResolvedValue({ id: "owner-id" });
  mocks.getUser.mockResolvedValue({ data: { user: { id: "employee-id" } }, error: null });
  mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
  mocks.signOut.mockResolvedValue({ error: null });
  mocks.send.mockResolvedValue(undefined);
  mocks.company = { data: { name: "Example Company" }, error: null };
  mocks.from.mockReturnValue({
    select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(mocks.company) }) }),
  });
  mocks.rpc.mockResolvedValue({ data: [], error: null });
});

describe("employee invitation actions", () => {
  it("requires a valid invitation email before creating an employee account", async () => {
    await expect(registerEmployee(employeeForm({ email: "different@example.test" })))
      .rejects.toThrow("REDIRECT /invitations/invalid");
    expect(mocks.signUp).not.toHaveBeenCalled();
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "failed" } });
    await expect(registerEmployee(employeeForm())).rejects.toThrow("REDIRECT /invitations/invalid");
  });

  it("creates an employee account with a verified invitation callback", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ company_name: "Example Company", invite_email: "employee@example.test", invite_role: "viewer" }],
      error: null,
    });
    await expect(registerEmployee(employeeForm())).rejects.toThrow("REDIRECT /invitations/check-email");
    expect(mocks.signUp).toHaveBeenCalledWith({
      email: "employee@example.test",
      password: "a secure employee password",
      options: {
        emailRedirectTo: `https://supplierdesk.example/auth/callback?next=${encodeURIComponent(`/invitations/accept?token=${token}`)}`,
        data: { enrollment_type: "employee", full_name: "Ada Employee" },
      },
    });
  });

  it("reports signup failure and signs out unexpected unverified sessions", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ invite_email: "employee@example.test" }],
      error: null,
    });
    mocks.signUp.mockResolvedValueOnce({ data: { session: null }, error: { code: "exists" } });
    await expect(registerEmployee(employeeForm())).rejects.toThrow(
      `REDIRECT /invitations/join?token=${token}&error=signup`,
    );
    mocks.rpc.mockResolvedValueOnce({ data: [{ invite_email: "employee@example.test" }], error: null });
    mocks.signUp.mockResolvedValueOnce({ data: { session: { access_token: "unverified" } }, error: null });
    await expect(registerEmployee(employeeForm())).rejects.toThrow(
      `REDIRECT /invitations/join?token=${token}&error=verification`,
    );
    expect(mocks.signOut).toHaveBeenCalledOnce();
  });

  it("surfaces failure to clear an unverified employee session", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ invite_email: "employee@example.test" }], error: null });
    mocks.signUp.mockResolvedValueOnce({ data: { session: { access_token: "unverified" } }, error: null });
    mocks.signOut.mockResolvedValueOnce({ error: { code: "failed" } });
    await expect(registerEmployee(employeeForm())).rejects.toThrow("Unable to end unverified employee session");
  });

  it("preserves invitation destination when a session expires during acceptance", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: "AuthSessionMissingError" } });
    await expect(acceptEmployeeInvitation(form({ token }))).rejects.toThrow(
      `REDIRECT /sign-in?next=${encodeURIComponent(`/invitations/accept?token=${token}`)}`,
    );
    expect(mocks.rpc).not.toHaveBeenCalled();
    await expect(acceptEmployeeInvitation(form({ token: "invalid" }))).rejects.toThrow("REDIRECT /invitations/invalid");
  });

  it("maps invitation-capacity failures and redirects successful acceptance", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "P1002" } });
    await expect(acceptEmployeeInvitation(form({ token }))).rejects.toThrow(
      `REDIRECT /invitations/accept?token=${token}&error=capacity`,
    );
    mocks.rpc.mockResolvedValueOnce({ data: companyId, error: null });
    await expect(acceptEmployeeInvitation(form({ token }))).rejects.toThrow(`REDIRECT /workspace/${companyId}`);
  });

  it("does not create invites when email or company configuration is unavailable", async () => {
    await expect(inviteEmployee(form({ companyId, email: "bad", role: "viewer" })))
      .rejects.toThrow("REDIRECT /workspace?invitation=invalid");
    vi.stubEnv("RESEND_API_KEY", "");
    await expect(inviteEmployee(form({ companyId, email: "new@example.test", role: "viewer" })))
      .rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=email-unavailable`);
    vi.stubEnv("RESEND_API_KEY", "resend-key");
    mocks.company = { data: null, error: { code: "failed" } };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(inviteEmployee(form({ companyId, email: "new@example.test", role: "viewer" })))
      .rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=failed`);
    errorLog.mockRestore();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("creates and emails a role-specific, expiring invitation", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ invitation_id: invitationId, invitation_expires_at: "2027-01-01T00:00:00Z" }],
      error: null,
    });

    await expect(inviteEmployee(form({
      companyId, email: "new@example.test", role: "quality_manager",
    }))).rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=sent`);
    expect(mocks.rpc).toHaveBeenCalledWith("create_company_invitation", expect.any(Object));
    expect(mocks.rpc.mock.calls[0]?.[1]?.target_company).toBe(companyId);
    expect(mocks.rpc.mock.calls[0]?.[1]?.invite_email).toBe("new@example.test");
    expect(mocks.rpc.mock.calls[0]?.[1]?.invite_role).toBe("quality_manager");
    expect(mocks.rpc.mock.calls[0]?.[1]?.invite_token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(mocks.send).toHaveBeenCalledOnce();
    expect(mocks.send.mock.calls[0]?.[0]?.to).toBe("new@example.test");
    expect(mocks.send.mock.calls[0]?.[0]?.subject).toBe("Invitation to Example Company on SupplierDesk");
    expect(mocks.send.mock.calls[0]?.[0]?.text).toContain("/invitations/accept?token=");
  });

  it("accepts reviewer invitations", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ invitation_id: invitationId, invitation_expires_at: "2027-01-01T00:00:00Z" }],
      error: null,
    });
    await expect(inviteEmployee(form({ companyId, email: "new@example.test", role: "reviewer" })))
      .rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=sent`);
    expect(mocks.rpc).toHaveBeenCalledWith("create_company_invitation", expect.objectContaining({ invite_role: "reviewer" }));
  });

  it("revokes an invitation if delivery fails and reports revoke errors", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ invitation_id: invitationId }], error: null });
    mocks.send.mockRejectedValueOnce(new Error("delivery unavailable"));
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(inviteEmployee(form({
      companyId, email: "new@example.test", role: "viewer",
    }))).rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=delivery-failed`);
    expect(mocks.rpc).toHaveBeenLastCalledWith("revoke_company_invitation", {
      target_company: companyId, target_invitation: invitationId,
    });
    errorLog.mockRestore();

    mocks.rpc.mockResolvedValueOnce({ data: [{ invitation_id: invitationId }], error: null });
    mocks.send.mockRejectedValueOnce(new Error("delivery unavailable"));
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "failed" } });
    const revokeLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(inviteEmployee(form({
      companyId, email: "new@example.test", role: "viewer",
    }))).rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=delivery-failed`);
    expect(revokeLog).toHaveBeenCalled();
    revokeLog.mockRestore();
  });

  it("reports invitation creation and revocation failures", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(inviteEmployee(form({
      companyId, email: "new@example.test", role: "viewer",
    }))).rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=create-failed`);
    await expect(revokeEmployeeInvitation(form({ companyId: "bad", invitationId })))
      .rejects.toThrow("REDIRECT /workspace?invitation=invalid");
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(revokeEmployeeInvitation(form({ companyId, invitationId })))
      .rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=revoke-failed`);
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    await expect(revokeEmployeeInvitation(form({ companyId, invitationId })))
      .rejects.toThrow(`REDIRECT /workspace/${companyId}/settings?invitation=revoked`);
    warning.mockRestore();
  });
});
