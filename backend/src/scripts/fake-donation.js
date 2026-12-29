// Local development only. Sends the running API the events that Stripe would send,
// so donations and refunds can be tested without Stripe keys or a connection.
//
//   npm run fake-donation -- list
//   npm run fake-donation -- pay <campaign id> <dollars> [donor email]
//   npm run fake-donation -- refund <donation id> [dollars]     (default: all that is left)
import "dotenv/config";
import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import prisma from "../config/db.js";

const USAGE = `Usage: npm run fake-donation -- list
       npm run fake-donation -- pay <campaign id> <dollars> [donor email]
       npm run fake-donation -- refund <donation id> [dollars]`;
const DEFAULT_DONOR = "donor@example.com";
const PREFIX = "pi_fake_";
// "db" is the database container in compose.yaml.
const LOCAL_DATABASES = ["localhost", "127.0.0.1", "[::1]", "db"];

const fakeId = (prefix) => prefix + randomUUID().replaceAll("-", "");

const positiveInt = (value) => {
  if (!/^[1-9]\d{0,8}$/.test(value ?? "")) throw new Error(USAGE);
  return Number(value);
};

// A local .env can point at a hosted database, where a fake donation would change
// a real campaign's total.
const assertLocal = () => {
  const { hostname } = new URL(process.env.DATABASE_URL);
  if (process.env.NODE_ENV === "production" || !LOCAL_DATABASES.includes(hostname)) {
    throw new Error(`Refusing to run: ${hostname} is not a local database, or NODE_ENV is production`);
  }
};

const sendEvent = async (type, object) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  const payload = JSON.stringify({ id: fakeId("evt_fake_"), object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  const url = `http://127.0.0.1:${process.env.PORT || 5000}/api/stripe/webhook`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "stripe-signature": signature },
    body: payload,
  }).catch((cause) => {
    throw new Error(`Can't reach the API at ${url}. Is it running?`, { cause });
  });
  if (!res.ok) throw new Error(`The API answered ${res.status}: ${await res.text()}`);
};

const findDonor = async (email) => {
  const user = await prisma.user.findUnique({ where: { username: email }, include: { donor: true } });
  if (user?.donor) return user.donor;
  if (user || email !== DEFAULT_DONOR) throw new Error(`${email} is not a registered donor`);
  const created = await prisma.user.create({
    data: {
      username: email,
      role: "DONOR",
      status: "ACTIVE",
      donor: { create: { name: "Test Donor", phone: "970590000000", country: "Palestine" } },
    },
    include: { donor: true },
  });
  return created.donor;
};

const printTotal = async (id) => {
  const { title, collected_amount, target_amount } = await prisma.campaigns.findUnique({ where: { id } });
  console.log(`Campaign ${id} "${title}": $${collected_amount} of $${target_amount}`);
};

const list = async () => {
  const campaigns = await prisma.campaigns.findMany({ orderBy: { id: "asc" } });
  console.log("Campaigns");
  console.table(campaigns.map((c) => ({
    id: c.id, title: c.title, status: c.status, collected: c.collected_amount, target: c.target_amount,
  })));
  const donations = await prisma.donations.findMany({
    where: { stripePaymentId: { startsWith: PREFIX } },
    orderBy: { id: "asc" },
    include: { donor: { include: { user: true } } },
  });
  console.log("Fake donations");
  console.table(donations.map((d) => ({
    id: d.id, campaign: d.campaigns_id, donor: d.donor.user.username, amount: d.amount,
    refunded: d.refunded_cents / 100,
  })));
};

const pay = async (campaignArg, dollarsArg, email = DEFAULT_DONOR) => {
  const campaignId = positiveInt(campaignArg);
  const dollars = positiveInt(dollarsArg);
  // The same limits as a payment made in the app.
  if (dollars > 999999) throw new Error("The most a donation can be is $999999");
  const campaign = await prisma.campaigns.findFirst({
    where: { id: campaignId, status: "ACTIVE", organization: { approval: "APPROVED" } },
  });
  if (!campaign) throw new Error(`There is no active campaign ${campaignId} from an approved organization`);
  const donor = await findDonor(email);

  const id = fakeId(PREFIX);
  await sendEvent("payment_intent.succeeded", {
    id,
    object: "payment_intent",
    amount_received: dollars * 100,
    currency: "usd",
    metadata: { donor_id: String(donor.id), campaign_id: String(campaignId) },
  });
  const donation = await prisma.donations.findUnique({ where: { stripePaymentId: id } });
  if (!donation) throw new Error("The API accepted the event, but the donation is not in this script's database");
  console.log(`Donation ${donation.id}: $${dollars} from ${email}`);
  await printTotal(campaignId);
};

const refund = async (donationArg, dollarsArg) => {
  const id = positiveInt(donationArg);
  const donation = await prisma.donations.findUnique({ where: { id } });
  // Stripe wouldn't know about a fake refund of a payment that it made.
  if (!donation?.stripePaymentId?.startsWith(PREFIX)) throw new Error(`There is no fake donation ${id}`);

  const left = donation.amount * 100 - donation.refunded_cents;
  const cents = dollarsArg === undefined ? left : positiveInt(dollarsArg) * 100;
  if (left === 0 || cents > left) throw new Error(`Donation ${id} has $${left / 100} left to refund`);

  await sendEvent("charge.refunded", {
    id: fakeId("ch_fake_"),
    object: "charge",
    payment_intent: donation.stripePaymentId,
    amount: donation.amount * 100,
    // Stripe reports the total refunded so far, not this refund alone.
    amount_refunded: donation.refunded_cents + cents,
    metadata: { donor_id: String(donation.donor_id), campaign_id: String(donation.campaigns_id) },
  });
  console.log(`Donation ${id}: refunded $${cents / 100}`);
  await printTotal(donation.campaigns_id);
};

const main = async ([command, ...args]) => {
  const run = { list, pay, refund }[command];
  if (!run) throw new Error(USAGE);
  assertLocal();
  await run(...args);
};

main(process.argv.slice(2))
  .catch((err) => { console.error(err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
