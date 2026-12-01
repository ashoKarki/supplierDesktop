import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import PDFDocument from "pdfkit";
import { createClient } from "@supabase/supabase-js";

const localEnv = execFileSync("npx", ["supabase", "status", "--output", "env"], { encoding: "utf8" });
const values = new Map(
  localEnv.split(/\r?\n/).flatMap((line) => {
    const splitAt = line.indexOf("=");
    if (splitAt < 0) return [];
    const value = line.slice(splitAt + 1).replace(/^["']|["']$/g, "");
    return [[line.slice(0, splitAt), value]];
  }),
);
const url = values.get("API_URL");
const key = values.get("SERVICE_ROLE_KEY");
const anonKey = values.get("ANON_KEY");
if (!url || !key || !anonKey || new URL(url).hostname !== "127.0.0.1" || new URL(url).port !== "54321") {
  throw new Error("Demo documents can only be uploaded to the local Supabase stack.");
}

function runSql(statement) {
  try {
    execFileSync("npx", ["supabase", "db", "query", statement], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const output = error instanceof Error && "stdout" in error
      ? String(error.stdout || error.stderr || error.message)
      : String(error);
    throw new Error(`Demo SQL seed failed: ${output.trim()}`);
  }
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const accounts = [
  ["d1000000-0000-4000-8000-000000000001", "elena@alpine-demo.supplierdesk.test", "Elena Fischer"],
  ["d1000000-0000-4000-8000-000000000002", "marco@alpine-demo.supplierdesk.test", "Marco Schneider"],
  ["d1000000-0000-4000-8000-000000000003", "sofia@alpine-demo.supplierdesk.test", "Sofia Weber"],
  ["d1000000-0000-4000-8000-000000000004", "noah@cedar-demo.supplierdesk.test", "Noah Keller"],
];
const demoEmails = accounts.map(([, email]) => `'${email}'`).join(", ");
runSql(`delete from auth.users where email in (${demoEmails})`);

const accountIds = new Map();
for (const [placeholderId, email, name] of accounts) {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: "SupplierDeskDemo2026!",
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (error || !data.user) throw new Error(`Unable to create local demo user ${email}: ${error?.message}`);
  accountIds.set(placeholderId, data.user.id);
}

let seedSql = readFileSync(new URL("../supabase/seed.sql", import.meta.url), "utf8");
for (const [placeholderId, userId] of accountIds) seedSql = seedSql.replaceAll(placeholderId, userId);
for (const statement of seedSql.split(";").map((part) => part.trim()).filter(Boolean)) runSql(statement);

const documents = [
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000001", "d6000000-0000-4000-8000-000000000001", "iso-9001-certificate.pdf", "ISO 9001 Quality Management Certificate"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000003", "d6000000-0000-4000-8000-000000000002", "rohs-declaration-revision-needed.pdf", "RoHS Compliance Declaration"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000004", "d6000000-0000-4000-8000-000000000003", "cybersecurity-questionnaire.pdf", "Supplier Cybersecurity Assessment"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000005", "d6000000-0000-4000-8000-000000000004", "expired-iso-9001-certificate.pdf", "ISO 9001 Quality Management Certificate"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000006", "d6000000-0000-4000-8000-000000000005", "reach-declaration.pdf", "REACH Declaration"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000008", "d6000000-0000-4000-8000-000000000006", "quality-management-certificate.pdf", "ISO 9001 Quality Management Certificate"],
  ["d0000000-0000-4000-8000-000000000001", "d5000000-0000-4000-8000-000000000009", "d6000000-0000-4000-8000-000000000007", "environmental-management-certificate.pdf", "ISO 14001 Environmental Management Certificate"],
  ["d0000000-0000-4000-8000-000000000002", "d5000000-0000-4000-8000-000000000011", "d6000000-0000-4000-8000-000000000008", "product-safety-certificate.pdf", "Product Safety Certificate"],
];

function createPdf(title, versionId) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const pdf = new PDFDocument({ size: "A4", margin: 56 });
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);
    pdf.fontSize(20).text("SupplierDesk Demo Document", { align: "center" });
    pdf.moveDown(2);
    pdf.fontSize(15).text(title);
    pdf.moveDown();
    pdf.fontSize(11).text("This fictional sample is provided for local product demonstration only.");
    pdf.moveDown();
    pdf.text(`Reference: ${versionId}`);
    pdf.text("No real supplier, certification, or compliance claim is represented.");
    pdf.end();
  });
}

for (const [companyId, itemId, versionId, filename, title] of documents) {
  const path = `${companyId}/${itemId}/${versionId}`;
  const { error } = await supabase.storage
    .from("supplierdesk-documents")
    .upload(path, await createPdf(title, versionId), {
      contentType: "application/pdf",
      upsert: true,
    });
  if (error) throw new Error(`Unable to upload demo file ${filename}: ${error.message}`);
}

const authClient = createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data: signedIn, error: signInError } = await authClient.auth.signInWithPassword({
  email: accounts[0][1],
  password: "SupplierDeskDemo2026!",
});
if (signInError || !signedIn.user) throw new Error("Local demo owner sign-in verification failed.");
await authClient.auth.signOut();
console.log(`Uploaded ${documents.length} fictional demo documents to local Supabase Storage.`);
