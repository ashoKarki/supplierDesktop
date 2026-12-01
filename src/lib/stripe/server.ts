import "server-only";

import Stripe from "stripe";
import { z } from "zod";

export const billingPlanSchema = z.enum(["starter", "growth", "pro"]);
export type BillingPlan = z.infer<typeof billingPlanSchema>;

export function createStripeClient() {
  const secretKey = z.string().regex(/^sk_(test|live)_/).parse(process.env.STRIPE_SECRET_KEY);
  return new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 10_000 });
}

export function getStripePriceId(plan: BillingPlan) {
  const variable = {
    starter: "STRIPE_PRICE_STARTER",
    growth: "STRIPE_PRICE_GROWTH",
    pro: "STRIPE_PRICE_PRO",
  }[plan];
  return z.string().regex(/^price_/).parse(process.env[variable]);
}

export function getPlanForStripePriceId(priceId: string): BillingPlan | null {
  return billingPlanSchema.options.find((plan) => getStripePriceId(plan) === priceId) ?? null;
}

export function getStripePortalConfigurationId() {
  return z.string().regex(/^bpc_/).parse(process.env.STRIPE_BILLING_PORTAL_CONFIGURATION_ID);
}

export function getStripeWebhookSecret() {
  return z.string().min(32).parse(process.env.STRIPE_WEBHOOK_SECRET);
}
