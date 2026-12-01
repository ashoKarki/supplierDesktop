import { inviteEmployee } from "./invitation-actions";

export function InvitationForm({ companyId }: { companyId: string }) {
  return (
    <form action={inviteEmployee} className="company-profile-form">
      <input type="hidden" name="companyId" value={companyId} />
      <label className="field">
        <span>Employee email</span>
        <input name="email" type="email" autoComplete="email" required maxLength={254} />
      </label>
      <label className="field">
        <span>Workspace role</span>
        <select name="role" defaultValue="viewer" required>
          <option value="admin">Administrator</option>
          <option value="quality_manager">Quality Manager</option>
          <option value="procurement_manager">Procurement Manager</option>
          <option value="reviewer">Reviewer</option>
          <option value="viewer">Viewer</option>
        </select>
      </label>
      <button className="button button-dark button-small" type="submit">Send invitation</button>
    </form>
  );
}
