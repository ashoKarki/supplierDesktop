import type Stripe from "stripe";
import { z } from "zod";
import { createStripeClient, getStripeWebhookSecret, getPlanForStripePriceId } from "@/lib/stripe/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export const runtime = "nodejs";

const companyIdSchema = z.string().uuid();
function mapSubscriptionStatus(status: Stripe.Subscription.Status) {
  if (status === "active" || status === "trialing" || status === "past_due" || status === "incomplete" || status === "canceled") {
    return status;
  }
  if (status === "unpaid") return "past_due";
  if (status === "incomplete_expired") return "incomplete";
  return "suspended";
}

export async function POST(request: Request) {
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing Stripe signature", { status: 400 });

  let stripe: ReturnType<typeof createStripeClient>;
  let webhookSecret: string;
  try {
    stripe = createStripeClient();
    webhookSecret = getStripeWebhookSecret();
  } catch (error) {
    console.error("Stripe webhook configuration is invalid", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return new Response("Stripe webhook is not configured", { status: 503 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      await request.text(),
      signature,
      webhookSecret,
    );
  } catch (error) {
    console.warn("Stripe webhook signature verification failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return new Response("Invalid Stripe webhook", { status: 400 });
  }

  if (event.type !== "customer.subscription.created"
    && event.type !== "customer.subscription.updated"
    && event.type !== "customer.subscription.deleted"
    && event.type !== "customer.subscription.paused"
    && event.type !== "customer.subscription.resumed") {
    return Response.json({ received: true }, { headers: { "Cache-Control": "no-store" } });
  }

  const subscription = event.data.object;
  const companyId = companyIdSchema.safeParse(subscription.metadata.company_id);
  const subscriptionItem = subscription.items.data.length === 1 ? subscription.items.data[0] : null;
  const price = subscriptionItem?.price.id ?? null;
  let plan: ReturnType<typeof getPlanForStripePriceId>;
  try {
    plan = price ? getPlanForStripePriceId(price) : null;
  } catch (error) {
    console.error("Stripe price configuration is invalid", {
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return new Response("Stripe pricing is not configured", { status: 503 });
  }
  const customerId = typeof subscription.customer === "string"
    ? subscription.customer
    : subscription.customer.id;
  if (!companyId.success || !plan || !customerId || !subscriptionItem) {
    console.error("Stripe subscription event has invalid SupplierDesk metadata", { eventType: event.type });
    return new Response("Invalid subscription metadata", { status: 400 });
  }

  const service = createSupabaseServiceClient();
  const result = await service.rpc("apply_company_subscription_event", {
    event_id: event.id,
    event_type: event.type,
    event_created: event.created,
    target_company: companyId.data,
    target_plan: plan,
    subscription_id: subscription.id,
    customer_id: customerId,
    subscription_status: mapSubscriptionStatus(subscription.status),
    period_end: new Date(subscriptionItem.current_period_end * 1000).toISOString(),
    cancel_at_period_end: subscription.cancel_at_period_end,
  });
  if (result.error) {
    if (result.error.code === "23503") {
      console.warn("Stripe event refers to a company that no longer exists", { eventId: event.id });
      return Response.json({ received: true, ignored: true }, { headers: { "Cache-Control": "no-store" } });
    }
    console.error("Stripe subscription event processing failed", {
      eventId: event.id,
      code: result.error.code,
    });
    return new Response("Unable to process Stripe event", { status: 500 });
  }
  return Response.json({ received: true, outcome: result.data }, { headers: { "Cache-Control": "no-store" } });
}
