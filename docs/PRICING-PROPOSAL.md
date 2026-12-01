# Approved subscription entitlement baseline

This baseline was approved on 2026-11-23 for implementation. The manufacturer
is the paying customer; supplier participants remain free. Prices are monthly
per company. The €79 blended ARPA remains a revenue-planning assumption, not a
requirement that every company buy Growth.

## Proposed launch limits

| Plan | Monthly price | Supplier records | Internal members | Company document storage |
| --- | ---: | ---: | ---: | ---: |
| Starter | €39 | 25 | 3 | 5 GB |
| Growth | €79 | 100 | 10 | 25 GB |
| Pro | €149 | 300 | 25 | 100 GB |

Supplier limits count archived suppliers as well as active suppliers, preserving
the current database-capacity behavior. Members include the owner. Supplier
accounts do not count as paid seats.

## Proposed common features and quota behavior

- Keep document requests, the supplier upload portal, role-based access,
  dashboards, scheduled reminders, and CSV/PDF reports available on every
  tier. Do not remove core compliance workflows to force an upgrade.
- Use supplier, member, and storage quotas as the initial plan differences.
  Treat advanced automation, reporting, and administration as future pricing
  dimensions only after those features and their operational costs are defined.
- Warn workspace administrators at 80% of a quota. At the hard limit, prevent
  new suppliers, invitations/acceptances, or uploads that exceed capacity.
  Preserve existing records and downloads; never delete customer data because
  of an overage or downgrade.
- On downgrade, keep existing data readable and block quota-increasing
  actions until usage falls within the new plan. Do not automatically archive,
  delete suppliers, or remove employees.
- During the existing 30-day trial, use Growth limits and features. If the
  company does not start a subscription, suspend workspace access at trial end,
  retain its data for six months, then schedule deletion.

## Implementation and deployment status

The limits, shared features, 80% warnings, hard-block behavior,
downgrade handling and Growth-equivalent trial are implemented in the
application and database. Company settings show current usage and warn when a
quota reaches 80%. Stripe Checkout and portal actions, signed subscription
webhooks, company-scoped entitlements, grace periods, suspension, and the
retention/deletion worker are implemented. Configure Stripe product/price IDs,
the portal configuration, webhook endpoint and lifecycle schedule in the
deployment environment before treating billing or lifecycle enforcement as
active.

Hosting is still undecided and production uploads remain disabled until a real
scanner is selected and validated. Do not deploy or enable production uploads
until those provider decisions are resolved.
