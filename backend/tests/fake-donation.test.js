import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { baseUrl, close, createCampaign, createDonor, createOrg, prisma } from "./helpers.js";

process.env.STRIPE_SECRET_KEY = "sk_test_unused";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";

const script = fileURLToPath(new URL("../src/scripts/fake-donation.js", import.meta.url));
const run = (args, env = {}) =>
  new Promise((resolve) => {
    const options = { env: { ...process.env, PORT: new URL(baseUrl).port, ...env } };
    execFile(process.execPath, [script, ...args.map(String)], options, (err, stdout, stderr) =>
      resolve({ code: err?.code ?? 0, stdout, stderr })
    );
  });

let campaign, email;
before(async () => {
  const { org } = await createOrg();
  campaign = await createCampaign(org);
  email = (await createDonor()).user.username;
});
after(close);

const total = async () =>
  (await prisma.campaigns.findUnique({ where: { id: campaign.id } })).collected_amount;

test("pays and refunds through the webhook", async () => {
  const paid = await run(["pay", campaign.id, 50, email]);
  assert.equal(paid.code, 0, paid.stderr);
  assert.equal(await total(), 50);

  const donation = await prisma.donations.findFirst({ where: { campaigns_id: campaign.id } });
  assert.equal((await run(["refund", donation.id, 20])).code, 0);
  assert.equal(await total(), 30);
  assert.equal((await run(["refund", donation.id, 31])).code, 1);
  assert.equal((await run(["refund", donation.id])).code, 0);
  assert.equal(await total(), 0);
  assert.equal((await run(["refund", donation.id])).code, 1);
});

test("refuses a database that is not local, and production", async () => {
  const args = ["pay", campaign.id, 50, email];
  const hosted = await run(args, { DATABASE_URL: "postgresql://u:p@db.example.com:5432/x" });
  assert.equal(hosted.code, 1);
  assert.match(hosted.stderr, /Refusing to run/);
  assert.match((await run(args, { NODE_ENV: "production" })).stderr, /Refusing to run/);
});
