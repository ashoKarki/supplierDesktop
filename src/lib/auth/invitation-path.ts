const invitationPathPattern = /^\/invitations\/accept\?token=([0-9a-f]{64})$/;

export function invitationAcceptPath(token: string): string | null {
  return /^[0-9a-f]{64}$/.test(token) ? `/invitations/accept?token=${token}` : null;
}

export function safeInvitationAcceptPath(value: string | null): string | null {
  return value && invitationPathPattern.test(value) ? value : null;
}
