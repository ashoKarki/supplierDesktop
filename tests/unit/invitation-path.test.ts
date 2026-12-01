import { describe, expect, it } from "vitest";
import { invitationAcceptPath, safeInvitationAcceptPath } from "../../src/lib/auth/invitation-path";

describe("employee invitation redirects", () => {
  const token = "a".repeat(64);

  it("builds an acceptance path only for lowercase 256-bit hex tokens", () => {
    expect(invitationAcceptPath(token)).toBe(`/invitations/accept?token=${token}`);
    expect(invitationAcceptPath("a".repeat(63))).toBeNull();
    expect(invitationAcceptPath("A".repeat(64))).toBeNull();
  });

  it("accepts only the exact local invitation path", () => {
    expect(safeInvitationAcceptPath(`/invitations/accept?token=${token}`))
      .toBe(`/invitations/accept?token=${token}`);
    expect(safeInvitationAcceptPath("https://evil.example")).toBeNull();
    expect(safeInvitationAcceptPath(`/invitations/accept?token=${token}&next=https://evil.example`)).toBeNull();
    expect(safeInvitationAcceptPath(null)).toBeNull();
  });
});
