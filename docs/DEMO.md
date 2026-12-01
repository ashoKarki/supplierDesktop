# Local demo data

The demo seed creates two fictional company workspaces with separate owners,
team roles, suppliers, requirements, requests, document review states, expiry
dates, billing trials, notifications, and private sample PDFs. Names,
addresses, certifications, and contact details are fictional.

Start the local Supabase stack and run:

```sh
npm run demo:seed
```

This command targets the local Supabase URL only. It refuses to upload demo
files to any other host. It recreates the demo accounts, upserts the sample
database rows, and replaces the private demo PDFs. It can be run again without
resetting local database volumes. After `supabase db reset`, run it again to
recreate the demo data and files.

To download demo documents, configure `SUPABASE_SERVICE_ROLE_KEY` in
`.env.local` with the local service-role key from `npx supabase status` and
restart the development server. Keep this key server-only and never use a
production key for the demo.

Use one of these local-only accounts:

| Workspace | Email | Role |
| --- | --- | --- |
| Alpine Precision Components GmbH | `elena@alpine-demo.supplierdesk.test` | Owner |
| Alpine Precision Components GmbH | `marco@alpine-demo.supplierdesk.test` | Quality Manager |
| Alpine Precision Components GmbH | `sofia@alpine-demo.supplierdesk.test` | Procurement Manager |
| Cedar Ridge Industrial Ltd | `noah@cedar-demo.supplierdesk.test` | Owner |

All demo accounts use `SupplierDeskDemo2026!`. These accounts and this shared
password are only for a local development database. Never import the demo seed
into a hosted or production project.
