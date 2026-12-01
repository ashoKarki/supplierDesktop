"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import Stripe from "stripe";
import { z } from "zod";
import { can } from "@/lib/security/permissions";
import {
  createStripeClient,
  billingPlanSchema,
  getStripePortalConfigurationId,
  getStripePriceId,
} from "@/lib/stripe/server";
import { getServerEnvironment } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { requireUser } from "@/lib/supabase/require-user";
import { supplierRepository } from "@/lib/supabase/suppliers";

const companyIdSchema = z.string().uuid();

async function requireBillingManager(companyId: string) {
  const client = await createSupabaseServerClient();
  const user = await requireUser(client);
  const role = await supplierRepository(client).roleFor(user.id, companyId);
  if (!role || !can(role, "manage_billing")) {
    redirect("/workspace");
  }
  return client;
}

export async function beginCompanyCheckout(form: FormData) {
  const companyId = companyIdSchema.safeParse(form.get("companyId"));
  const plan = billingPlanSchema.safeParse(form.get("plan"));
  if (!companyId.success || !plan.success) redirect("/workspace");
  const path = `/billing/${companyId.data}`;
  const client = await requireBillingManager(companyId.data);
  const stripe = createStripeClient();
  const price = getStripePriceId(plan.data);
  const { SITE_URL } = getServerEnvironment();
  const service = createSupabaseServiceClient();
  const billingResult = await service.from("company_billing")
    .select("stripe_customer_id").eq("company_id", companyId.data).maybeSingle();
  if (billingResult.error) {
    console.error("Company billing lookup failed", { code: billingResult.error.code });
    throw new Error("Unable to load company billing");
  }
  const now = Date.now();
  const expiresAt = new Date(now + 23 * 60 * 60 * 1000 + 55 * 60 * 1000);
  const proposedIdempotencyKey = `supplierdesk-checkout-${randomUUID()}`;
  const claim = await client.rpc("claim_company_checkout", {
    target_company: companyId.data,
    target_plan: plan.data,
    expires_at: expiresAt.toISOString(),
    idempotency_key: proposedIdempotencyKey,
  });
  if (claim.error) {
    const error = claim.error.code === "P1007" ? "checkout-pending"
      : claim.error.code === "P1008" ? "retention-expired" : "checkout-unavailable";
    redirect(`${path}?error=${error}`);
  }
  if (!claim.data) throw new Error("Company checkout idempotency key is unavailable");

  const checkoutState = await service.from("company_billing")
    .select("checkout_expires_at, checkout_trial_end")
    .eq("company_id", companyId.data).single();
  if (checkoutState.error || !checkoutState.data.checkout_expires_at) {
    console.error("Company checkout state lookup failed", {
      code: checkoutState.error?.code ?? "missing_expiration",
    });
    throw new Error("Unable to load company checkout state");
  }
  const checkoutExpiresAt = Math.floor(new Date(checkoutState.data.checkout_expires_at).getTime() / 1000);
  const trialEndSeconds = checkoutState.data.checkout_trial_end
    ? Math.floor(new Date(checkoutState.data.checkout_trial_end).getTime() / 1000)
    : undefined;
  const metadata = { company_id: companyId.data, plan: plan.data };
  let checkoutUrl: string;
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price, quantity: 1 }],
      client_reference_id: companyId.data,
      metadata,
      subscription_data: {
        metadata,
        ...(trialEndSeconds ? { trial_end: trialEndSeconds } : {}),
      },
      ...(billingResult.data?.stripe_customer_id
        ? { customer: billingResult.data.stripe_customer_id }
        : {}),
      success_url: `${SITE_URL}${path}?billing=success`,
      cancel_url: `${SITE_URL}${path}?billing=cancelled`,
      expires_at: checkoutExpiresAt,
    }, { idempotencyKey: claim.data });
    if (!session.url) throw new Error("Stripe returned no Checkout URL");
    checkoutUrl = session.url;
  } catch (error) {
    const statusCode = error instanceof Stripe.errors.StripeError ? error.statusCode : undefined;
    const definiteStripeRejection = typeof statusCode === "number"
      && statusCode >= 400
      && statusCode < 500
      && statusCode !== 429;
    if (definiteStripeRejection) {
      const release = await client.rpc("release_company_checkout", {
        target_company: companyId.data,
        target_key: claim.data,
      });
      if (release.error) {
        console.error("Company checkout claim release failed", { code: release.error.code });
      }
    }
    console.error("Stripe Checkout session creation failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    redirect(`${path}?error=checkout-unavailable`);
  }
  redirect(checkoutUrl);
}

export async function openCompanyBillingPortal(form: FormData) {
  const companyId = companyIdSchema.safeParse(form.get("companyId"));
  if (!companyId.success) redirect("/workspace");
  const path = `/billing/${companyId.data}`;
  await requireBillingManager(companyId.data);
  const service = createSupabaseServiceClient();
  const result = await service.from("company_billing")
    .select("stripe_customer_id").eq("company_id", companyId.data).maybeSingle();
  if (result.error) {
    console.error("Company billing lookup failed", { code: result.error.code });
    throw new Error("Unable to load company billing");
  }
  if (!result.data?.stripe_customer_id) redirect(`${path}?error=portal-unavailable`);
  const stripe = createStripeClient();
  const { SITE_URL } = getServerEnvironment();
  let portalUrl: string;
  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: result.data.stripe_customer_id,
      configuration: getStripePortalConfigurationId(),
      return_url: `${SITE_URL}${path}`,
    });
    portalUrl = session.url;
  } catch (error) {
    console.error("Stripe billing portal creation failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    redirect(`${path}?error=portal-unavailable`);
  }
  redirect(portalUrl);
}
