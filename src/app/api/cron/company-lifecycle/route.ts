import { timingSafeEqual } from "node:crypto";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

const bucket = "supplierdesk-documents";
const pathBatchSize = 100;

function isAuthorized(request: Request, secret: string | undefined) {
  const supplied = request.headers.get("x-company-lifecycle-secret");
  if (!secret || Buffer.byteLength(secret) < 32 || !supplied) return false;
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length
    && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST(request: Request) {
  const secret = process.env.COMPANY_LIFECYCLE_CRON_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    console.error("Company lifecycle worker secret is not configured");
    return new Response("Lifecycle worker is not configured", { status: 503 });
  }
  if (!isAuthorized(request, secret)) return new Response("Unauthorized", { status: 401 });

  const service = createSupabaseServiceClient();
  const lifecycle = await service.rpc("process_company_lifecycle");
  if (lifecycle.error) {
    console.error("Company lifecycle processing failed", { code: lifecycle.error.code });
    return new Response("Lifecycle processing failed", { status: 500 });
  }
  const claimed = await service.rpc("claim_due_company_deletions", { batch_size: 5 });
  if (claimed.error) {
    console.error("Company deletion claim failed", { code: claimed.error.code });
    return new Response("Company deletion claim failed", { status: 500 });
  }

  let deleted = 0;
  let failed = 0;
  for (const claim of claimed.data) {
    let storageFailed = false;
    for (let offset = 0; offset < claim.object_paths.length; offset += pathBatchSize) {
      const paths = claim.object_paths.slice(offset, offset + pathBatchSize);
      try {
        const { error } = await service.storage.from(bucket).remove(paths);
        if (error) {
          console.error("Company document cleanup failed", { code: error.name });
          storageFailed = true;
          break;
        }
      } catch (error) {
        console.error("Company document cleanup request failed", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
        storageFailed = true;
        break;
      }
    }
    if (storageFailed) {
      failed += 1;
      continue;
    }
    const completion = await service.rpc("complete_company_deletion", {
      target_company: claim.company_id,
      target_lease: claim.lease_token,
    });
    if (completion.error) {
      console.error("Company data deletion failed", { code: completion.error.code });
      failed += 1;
    } else if (completion.data) {
      deleted += 1;
    } else {
      console.warn("Company deletion lease expired before completion");
      failed += 1;
    }
  }

  const result = {
    companiesSuspended: lifecycle.data,
    deletionsClaimed: claimed.data.length,
    companiesDeleted: deleted,
    deletionFailures: failed,
  };
  return Response.json(result, {
    status: failed ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
