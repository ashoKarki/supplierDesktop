import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { Icon } from "@/components/icons";
import { WorkspaceShell } from "@/components/workspace-shell";
import { can } from "@/lib/security/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/supabase/require-user";
import { supplierRepository } from "@/lib/supabase/suppliers";
import { saveCompanyProfile } from "./actions";
import { InvitationForm } from "./invitation-form";
import { revokeEmployeeInvitation } from "./invitation-actions";

export default async function CompanySettings({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ error?: string; saved?: string; invitation?: string }>;
}) {
  await connection();
  const companyId = z.string().uuid().safeParse((await params).companyId);
  if (!companyId.success) notFound();
  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, companyId.data);
  if (!role || !can(role, "view_workspace")) notFound();
  const { data: company, error } = await client.from("companies").select("id, name, country, business_details")
    .eq("id", companyId.data).maybeSingle();
  if (error) {
    console.error("Company profile lookup failed", { code: error.code });
    throw new Error("Unable to load company profile");
  }
  if (!company) notFound();
  const search = await searchParams;
  const editable = can(role, "manage_company");
  const canInvite = can(role, "invite_employees");
  const memberResult = await client.rpc("list_company_members", { target_company: company.id });
  if (memberResult.error) {
    console.error("Company member lookup failed", { code: memberResult.error.code });
    throw new Error("Unable to load company members");
  }
  const members = memberResult.data;
  let invitations: { id: string; email: string; role: string; created_at: string; expires_at: string }[] = [];
  if (canInvite) {
    const result = await client.rpc("list_company_invitations", { target_company: company.id });
    if (result.error) {
      console.error("Company invitation lookup failed", { code: result.error.code });
      throw new Error("Unable to load company invitations");
    }
    invitations = result.data;
  }
  const usageResult = await client.rpc("company_plan_usage", { target_company: company.id });
  if (usageResult.error) {
    console.error("Company plan usage lookup failed", { code: usageResult.error.code });
    throw new Error("Unable to load company plan usage");
  }
  const usage = usageResult.data[0];
  if (!usage) throw new Error("Company plan usage is unavailable");
  const storageGiB = usage.storage_used_bytes / (1024 ** 3);
  const storageLimitGiB = usage.storage_limit_bytes / (1024 ** 3);
  const usageRows: { label: string; used: number; limit: number; format?: (value: number) => string }[] = [
    { label: "Suppliers", used: usage.supplier_count, limit: usage.supplier_limit },
    { label: "Members", used: usage.member_count, limit: usage.member_limit },
    { label: "Document storage", used: storageGiB, limit: storageLimitGiB, format: (value: number) => `${value.toFixed(2)} GiB` },
  ];
  const nearLimit = usageRows.some((row) => row.used / row.limit >= 0.8);

  return (
    <WorkspaceShell companyName={company.name} companyId={company.id} role={role} currentSection="settings">
      <div className="workspace-heading"><div>
        <p className="eyebrow">WORKSPACE SETTINGS</p>
        <h1>Company profile</h1>
        <p>Manage your company&apos;s workspace details.</p>
      </div></div>
      {search.error && <p role="alert" className="form-alert workspace-alert"><Icon name="warning" /> The company profile could not be updated. Check the details and your permissions.</p>}
      {search.saved && <p role="status" className="supplier-upload-success workspace-alert">Company profile saved.</p>}
      {search.invitation && <p role={search.invitation === "sent" || search.invitation === "revoked" ? "status" : "alert"} className={search.invitation === "sent" || search.invitation === "revoked" ? "supplier-upload-success workspace-alert" : "form-alert workspace-alert"}>
        {({
          sent: "Invitation sent. It expires in seven days.",
          revoked: "Invitation revoked.",
          "email-unavailable": "Email delivery is not configured; no invitation was sent.",
          "delivery-failed": "Delivery could not be confirmed. The invitation was revoked if possible.",
          "create-failed": "Invitation could not be created. Check your permissions and the workspace member limit.",
          "revoke-failed": "Invitation could not be revoked. It may already have been accepted or revoked.",
          invalid: "The invitation details were invalid.",
          failed: "Unable to load the workspace for invitation.",
        } as Record<string, string>)[search.invitation] ?? "Unable to process the invitation."}
      </p>}
      <section className="directory-card requirement-create" aria-labelledby="company-profile-title">
        <h2 id="company-profile-title">Company details</h2>
        <p>Only workspace owners and administrators can change these details.</p>
        <form action={saveCompanyProfile} className="company-profile-form">
          <input type="hidden" name="companyId" value={company.id} />
          <label className="field"><span>Company name</span>
            <input name="companyName" defaultValue={company.name} required maxLength={200} disabled={!editable} />
          </label>
          <label className="field"><span>Country code</span>
            <input name="country" defaultValue={company.country} required pattern="[A-Z]{2}" maxLength={2} disabled={!editable} />
            <small>Two-letter uppercase country code.</small>
          </label>
          <label className="field"><span>Business details</span>
            <textarea name="businessDetails" defaultValue={company.business_details} required maxLength={2000} disabled={!editable} />
          </label>
          {editable && <button className="button button-dark button-small" type="submit">Save changes</button>}
        </form>
      </section>
      <section className="directory-card requirement-create" aria-labelledby="company-plan-title">
        <h2 id="company-plan-title">Plan and usage</h2>
        <p>{usage.plan.charAt(0).toUpperCase() + usage.plan.slice(1)} plan · {usage.status.replaceAll("_", " ")}</p>
        {usage.status === "trialing" && usage.trial_ends_at && <p>Trial ends {new Intl.DateTimeFormat("en", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" }).format(new Date(usage.trial_ends_at))} (UTC).</p>}
        {usage.status === "past_due" && usage.grace_until && <p role="alert">Payment needs attention. Workspace access is scheduled to pause after {new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(usage.grace_until))} (UTC).</p>}
        {usage.status === "suspended" && <p role="alert">This workspace is suspended. Contact an owner or administrator to restore access.</p>}
        {nearLimit && usage.status !== "suspended" && <p role="status">At least one usage limit has reached 80%. Upgrade your plan before adding more resources.</p>}
        <ul className="invitation-list" aria-label="Plan usage">
          {usageRows.map((row) => {
            const used = row.format ? row.format(row.used) : row.used.toLocaleString();
            const limit = row.format ? row.format(row.limit) : row.limit.toLocaleString();
            const percentage = Math.min(100, Math.round((row.used / row.limit) * 100));
            return <li key={row.label}><span><strong>{row.label}</strong><small>{used} of {limit} used · {percentage}%</small></span></li>;
          })}
        </ul>
        {can(role, "manage_billing") && <Link className="button button-outline button-small" href={`/billing/${company.id}`}>Manage billing</Link>}
      </section>
      <section id="team" className="directory-card requirement-create" aria-labelledby="company-members-title">
        <h2 id="company-members-title">Team members</h2>
        <p>People with access to this company workspace.</p>
        {members.length === 0
          ? <p>No team members found.</p>
          : <ul className="invitation-list">{members.map((member) => (
            <li key={`${member.name}-${member.role}-${member.joined_at}`}>
              <span><strong>{member.name}</strong><small>{member.role.replaceAll("_", " ")} · joined {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(member.joined_at))} UTC</small></span>
            </li>
          ))}</ul>}
        {canInvite ? <>
          <p>Invite colleagues to this workspace. The {usage.member_limit}-member limit includes owners. Pending invitations do not reserve seats; the limit is checked when an employee accepts.</p>
          <InvitationForm companyId={company.id} />
          <h3>Pending invitations</h3>
          {invitations.length === 0
            ? <p>No pending invitations.</p>
            : <ul className="invitation-list">{invitations.map((invitation) => (
              <li key={invitation.id}>
                <span><strong>{invitation.email}</strong><small>{invitation.role.replaceAll("_", " ")} · expires {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(invitation.expires_at))} UTC</small></span>
                <form action={revokeEmployeeInvitation}>
                  <input type="hidden" name="companyId" value={company.id} />
                  <input type="hidden" name="invitationId" value={invitation.id} />
                  <button className="button button-outline button-small" type="submit">Revoke</button>
                </form>
              </li>
            ))}</ul>}
        </> : <p>Only workspace owners and administrators can invite or revoke team members.</p>}
      </section>
    </WorkspaceShell>
  );
}
