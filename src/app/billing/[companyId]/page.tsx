import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";
import { AuthShell } from "@/components/auth-shell";
import { can } from "@/lib/security/permissions";
import { requireUser } from "@/lib/supabase/require-user";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { supplierRepository } from "@/lib/supabase/suppliers";
import { beginCompanyCheckout, openCompanyBillingPortal } from "./actions";

const companyIdSchema = z.string().uuid();
const plans = [
  { id: "starter", name: "Starter", price: "€39", suppliers: 25, members: 3, storage: "5 GiB" },
  { id: "growth", name: "Growth", price: "€79", suppliers: 100, members: 10, storage: "25 GiB" },
  { id: "pro", name: "Pro", price: "€149", suppliers: 300, members: 25, storage: "100 GiB" },
] as const;

const errorMessages: Record<string, string> = {
  "checkout-pending": "A checkout is already open for this workspace. Finish it or wait for it to expire before trying again.",
  "retention-expired": "This workspace has passed its data-retention period and can no longer be reactivated.",
  "checkout-unavailable": "Checkout could not be started. Please try again later.",
  "portal-unavailable": "Billing management is temporarily unavailable. Please try again later.",
};

export default async function CompanyBilling({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{ error?: string; billing?: string }>;
}) {
  await connection();
  const parsedCompanyId = companyIdSchema.safeParse((await params).companyId);
  if (!parsedCompanyId.success) notFound();

  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, parsedCompanyId.data);
  if (!role || !can(role, "manage_billing")) notFound();

  const [{ data: company, error: companyError }, usageResult] = await Promise.all([
    client.from("companies").select("id, name").eq("id", parsedCompanyId.data).maybeSingle(),
    client.rpc("company_plan_usage", { target_company: parsedCompanyId.data }),
  ]);
  if (companyError) {
    console.error("Billing workspace lookup failed", { code: companyError.code });
    throw new Error("Unable to load billing workspace");
  }
  if (!company) notFound();
  if (usageResult.error) {
    console.error("Company billing usage lookup failed", { code: usageResult.error.code });
    throw new Error("Unable to load company billing usage");
  }
  const usage = usageResult.data[0];
  if (!usage) throw new Error("Company billing usage is unavailable");

  const service = createSupabaseServiceClient();
  const billingResult = await service.from("company_billing")
    .select("status, stripe_customer_id, stripe_subscription_id")
    .eq("company_id", company.id).maybeSingle();
  if (billingResult.error) {
    console.error("Company subscription lookup failed", { code: billingResult.error.code });
    throw new Error("Unable to load company subscription");
  }
  const search = await searchParams;
  const canChoosePlan = !["active", "trialing", "past_due"].includes(billingResult.data?.status ?? "")
    && (!billingResult.data?.stripe_subscription_id || billingResult.data.status === "canceled");

  return (
    <AuthShell
      eyebrow="COMPANY BILLING"
      title={`${company.name} plan`}
      description="Subscriptions and usage limits are managed for the company workspace, not per employee."
    >
      <p className="role-pill">{usage.status.replaceAll("_", " ")}</p>
      {search.error && <p role="alert" className="form-alert">{errorMessages[search.error] ?? "Billing could not be updated."}</p>}
      {search.billing === "success" && <p role="status" className="supplier-upload-success">Checkout completed. Subscription status will update after Stripe confirms the payment.</p>}
      {search.billing === "cancelled" && <p role="status">Checkout was cancelled; no plan change was made.</p>}
      {usage.status === "trialing" && usage.trial_ends_at && <p>Trial ends {new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(usage.trial_ends_at))} (UTC).</p>}
      {usage.grace_until && <p role="alert">Payment is past due. Access will be suspended after {new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(usage.grace_until))} (UTC).</p>}
      {usage.status === "suspended" && <p role="alert">Workspace access is suspended. Reactivate the subscription to restore access. Data is retained for six months after suspension.</p>}

      <section className="directory-card requirement-create" aria-labelledby="current-plan-title">
        <h2 id="current-plan-title">Current usage</h2>
        <p>{usage.plan.charAt(0).toUpperCase() + usage.plan.slice(1)} plan · {usage.supplier_count} of {usage.supplier_limit} suppliers · {usage.member_count} of {usage.member_limit} members</p>
        <p>{(usage.storage_used_bytes / (1024 ** 3)).toFixed(2)} of {(usage.storage_limit_bytes / (1024 ** 3)).toFixed(2)} GiB stored</p>
        {usage.cancel_at_period_end && usage.current_period_end && <p>Subscription ends {new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(new Date(usage.current_period_end))} (UTC).</p>}
      </section>

      {billingResult.data?.stripe_customer_id && (
        <form action={openCompanyBillingPortal}>
          <input type="hidden" name="companyId" value={company.id} />
          <button className="button button-outline" type="submit">Manage payment method or cancellation</button>
        </form>
      )}

      {canChoosePlan && (
        <section className="directory-card requirement-create" aria-labelledby="plans-title">
          <h2 id="plans-title">Choose a monthly plan</h2>
          <div className="summary-grid">
            {plans.map((plan) => (
              <article className="directory-card" key={plan.id}>
                <h3>{plan.name}</h3>
                <p><strong>{plan.price}</strong> per month per company</p>
                <p>{plan.suppliers} suppliers · {plan.members} members · {plan.storage} storage</p>
                <form action={beginCompanyCheckout}>
                  <input type="hidden" name="companyId" value={company.id} />
                  <input type="hidden" name="plan" value={plan.id} />
                  <button className="button button-dark button-small" type="submit">
                    {usage.status === "suspended" ? "Reactivate" : "Choose"} {plan.name}
                  </button>
                </form>
              </article>
            ))}
          </div>
        </section>
      )}
      <p><Link className="back-link" href="/workspace">Return to workspaces</Link></p>
    </AuthShell>
  );
}
