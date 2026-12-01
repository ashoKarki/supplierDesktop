import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return { ...actual, connection: vi.fn().mockResolvedValue(undefined) };
});

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  getUser: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: () => ({
    rpc: mocks.rpc,
    auth: { getUser: mocks.getUser },
  }),
}));

import AcceptInvitationPage from "../../src/app/invitations/accept/page";
import JoinWorkspacePage from "../../src/app/invitations/join/page";

const token = "b".repeat(64);
const invitation = {
  company_name: "Example Company",
  invite_email: "employee@example.test",
  invite_role: "quality_manager",
  invitation_expires_at: "2027-01-01T00:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
  mocks.rpc.mockResolvedValue({ data: [invitation], error: null });
});

describe("employee invitation pages", () => {
  it("shows a generic safe response for invalid or expired links", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    const accept = renderToStaticMarkup(await AcceptInvitationPage({
      searchParams: Promise.resolve({ token }),
    }));
    expect(accept).toContain("invalid, expired, revoked, or already used");
    const join = renderToStaticMarkup(await JoinWorkspacePage({
      searchParams: Promise.resolve({ token: "bad" }),
    }));
    expect(join).toContain("invalid, expired, revoked, or already used");
    expect(mocks.rpc).toHaveBeenCalledOnce();
  });

  it("offers sign-in or account creation for the invited address", async () => {
    const accept = renderToStaticMarkup(await AcceptInvitationPage({
      searchParams: Promise.resolve({ token }),
    }));
    expect(accept).toContain("Sign in to accept");
    expect(accept).toContain("Create an employee account");
    expect(accept).toContain("Example Company");

    const join = renderToStaticMarkup(await JoinWorkspacePage({
      searchParams: Promise.resolve({ token, error: "signup" }),
    }));
    expect(join).toContain("An account could not be created");
    expect(join).toContain('name="email"');
    expect(join).toContain("employee@example.test");
    expect(join).toContain('minLength="12"');
  });

  it("offers acceptance only to the signed-in invited email and shows known errors", async () => {
    mocks.getUser.mockResolvedValueOnce({
      data: { user: { email: "wrong@example.test" } },
      error: null,
    });
    const mismatch = renderToStaticMarkup(await AcceptInvitationPage({
      searchParams: Promise.resolve({ token }),
    }));
    expect(mismatch).toContain("Sign in with the invited email address");
    expect(mismatch).not.toContain("Accept invitation");

    mocks.getUser.mockResolvedValueOnce({
      data: { user: { email: "employee@example.test" } },
      error: null,
    });
    const accepted = renderToStaticMarkup(await AcceptInvitationPage({
      searchParams: Promise.resolve({ token, error: "capacity" }),
    }));
    expect(accepted).toContain("reached its 10-member limit");
    expect(accepted).toContain("Accept invitation");

    mocks.getUser.mockResolvedValueOnce({
      data: { user: { email: "employee@example.test" } },
      error: null,
    });
    const unavailable = renderToStaticMarkup(await AcceptInvitationPage({
      searchParams: Promise.resolve({ token, error: "unavailable" }),
    }));
    expect(unavailable).toContain("may have expired, been revoked");
  });

  it("handles signed-in users on join and surfaces preview or auth failures", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: { email: "employee@example.test" } }, error: null });
    const join = renderToStaticMarkup(await JoinWorkspacePage({
      searchParams: Promise.resolve({ token }),
    }));
    expect(join).toContain("You are already signed in");
    expect(join).toContain("Continue");

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "failed" } });
    await expect(AcceptInvitationPage({ searchParams: Promise.resolve({ token }) }))
      .rejects.toThrow("Unable to load invitation");

    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: { code: "auth_failure" } });
    await expect(JoinWorkspacePage({ searchParams: Promise.resolve({ token }) }))
      .rejects.toThrow("Unable to check account session");
  });
});
