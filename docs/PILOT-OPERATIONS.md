# Pilot operations

This runbook is a preparation checklist, not authorization to deploy or collect
customer data. SupplierDesk is currently blocked from production use because
the production host/proxy and malware scanner have not been selected. Keep
document uploads, supplier links, reminders and billing disabled until the
relevant production gates below are completed. Do not send invitations or
contact prospective pilot companies without explicit approval.

## Go/no-go gates

Resolve and record each decision before a real-company pilot:

- Select a hosting platform and configure its trusted client-IP integration.
  The current production rate limiter trusts only Vercel's
  `x-vercel-forwarded-for` header.
- Select, implement and validate a malware scanner. The local no-op scanner is
  development-only; production uploads must remain disabled until a real
  scanner is active.
- Decide and implement retention and abuse controls for employee invitations,
  including rate limits and cleanup of expired, revoked and accepted records.
- Configure production Supabase Auth email confirmation, SMTP, redirect
  allow-list, auth rate limits and recovery flow.
- Configure a verified Resend sender and test delivery to controlled addresses.
  Employee invitation and reminder delivery are not durable queues.
- Configure and verify the approved Starter, Growth and Pro price IDs, Stripe
  portal configuration, webhook endpoint and company lifecycle schedule in
  test mode before enabling billing. Do not treat billing enforcement or
  retention deletion as active until those production integrations pass.
- Configure database and private-object backups, retention, restore test,
  monitoring, incident contacts, support process and rollback procedure.
- Complete a security review of the production host, proxy, token-log
  redaction, storage policy, and export/download paths.

Record hosting and scanner decisions in `docs/DECISIONS.md` and the operator
configuration in `docs/DEPLOYMENT.md`. No real supplier documents or personally
identifiable supplier data should be uploaded before all applicable gates pass.

## Controlled dry run

Use synthetic accounts, addresses and documents on the local or isolated
staging environment. Never put real customer documents in the local no-op
scanner environment.

1. Register a company owner and verify the email. Confirm one company workspace
   and owner membership are created.
2. Invite one test employee as each supported role: Administrator, Quality
   Manager, Procurement Manager, Reviewer and Viewer. Verify wrong-email acceptance is
   rejected, revoked/expired invitations fail, and a workspace at its selected
   plan's member limit rejects an acceptance without creating a membership.
3. Confirm employees who sign in from an invitation join the existing company
   and do not create another company. Verify different companies cannot read
   each other's suppliers, memberships, documents, notifications or reports.
4. Create synthetic suppliers, requirements and requests. Exercise upload,
   review, rejection, resubmission, expiry, reminders, CSV/PDF exports and
   report pagination.
5. Verify private storage, download authorization, scanner rejection, request
   throttling, email failure handling, reminder retries, token expiration and
   log redaction.
6. Exercise a backup restore in an isolated project, including private storage
   objects. Record the observed recovery time and data-loss window.
7. Run `npm run test:all` on the exact release commit and confirm required
   CI checks are green. Capture the release identifier and rollback target.

## Company onboarding checklist

After an explicit go decision and signed pilot/data-processing terms:

- Identify one company owner and confirm they control the business email.
- Have the owner create the company workspace and verify their email.
- Set up the company profile and initial document requirements.
- Invite only named employees with least-privilege roles. Invitations expire
  after seven days; pending invitations do not reserve a plan member seat.
- Agree which suppliers and document types are in pilot scope, retention
  expectations, support contacts, and an escalation path before issuing any
  supplier upload link.
- Verify the selected scanner is active before creating a supplier link.
- Start with a synthetic or explicitly approved supplier submission and confirm
  the reviewer can access only that company's records and files.
- Demonstrate report exports, reminders and notification behavior, including
  their current language and delivery limitations.
- Review access and pending invitations with the company owner at each check-in.

## Routine operator checks

Until monitoring automation is selected and implemented, assign a named
operator to perform and record these checks:

- Review failed reminder deliveries and Resend delivery errors; retry only
  after investigating the cause.
- Verify scheduled reminders, Vault secrets, application secrets and sender
  domain remain configured. Do not put secret values in tickets or logs.
- Check Supabase Auth, hosting, storage, backup and scanner provider alerts.
- Review access changes, workspace membership, invitation status and unusual
  export/download activity.
- Confirm backup completion and periodically test restore in isolation.
- Track open incidents, customer requests and unresolved product decisions.

Company-level billing, suspension and coordinated storage/database deletion
are implemented, but remain inactive until Stripe, Vault, the lifecycle
schedule, monitoring and retention communications have been configured and
verified. Do not promise these controls during a pilot before that go/no-go
check is complete.

## Incident and stop conditions

Pause onboarding and disable affected access through the hosting, Supabase,
storage or scanner provider if any of these occurs:

- A cross-company record or file becomes visible.
- A supplier link, employee invitation token, service credential or private
  document appears in an unintended log or recipient's inbox.
- The scanner, trusted client-IP source, private storage policy, email
  verification or backup process is unavailable or cannot be verified.
- A payment failure, cancellation or retention event cannot be handled under
  the approved customer agreement.

Preserve relevant timestamps and provider event identifiers, restrict access to
incident evidence, notify the designated incident contact, and follow the
approved response and notification obligations. Do not delete evidence or
attempt a production repair without recording the action and verifying tenant
isolation afterward.
