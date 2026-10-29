// Generates fixtures/transcripts/*.json from compact dialogue definitions.
// Run: node scripts/gen-fixtures.mjs
import fs from 'node:fs';
import path from 'node:path';

const WPM = 150;
function build(lines) {
  let t = 0;
  return lines.map(([speaker, text], i) => {
    const words = text.split(/\s+/).length;
    const dur = Math.max(1200, Math.round((words / WPM) * 60_000));
    const gap = i % 7 === 6 ? 6000 : 1200; // occasional longer pause
    const seg = { speaker, text, startTime: t, endTime: t + dur, isFinal: true };
    t += dur + gap;
    return seg;
  });
}

const mobileBanking = {
  description: 'Mobile banking app: gateway, auth, core services, Kafka, fraud, notifications.',
  lines: [
    ['Tom', 'Morning everyone, can you all hear me okay?'],
    ['Priya', 'Yes, loud and clear. Did you have a good weekend, Tom?'],
    ['Tom', 'Pretty quiet, mostly getting the garden ready. Anyway, shall we get started?'],
    ['Priya', 'Sure. Today I want to sketch the architecture for the new mobile banking app so we can agree before the sprint starts.'],
    ['Priya', 'The customer-facing piece is the Mobile App, native on iOS and Android.'],
    ['Priya', 'Everything the mobile app does goes through a single API Gateway. No direct calls to backend services.'],
    ['Marcus', 'Agreed. We will use Kong for the gateway, and it terminates TLS and does rate limiting.'],
    ['Elena', 'And authentication? I do not want each service validating passwords.'],
    ['Priya', 'Right, so we have a separate Auth Service. The gateway calls the Auth Service to validate tokens, using OAuth 2 and OpenID Connect.'],
    ['Elena', 'Good. Tokens should be short lived, and the Auth Service owns the refresh flow.'],
    ['Marcus', 'Behind the gateway we have two core services to start with. An Accounts Service and a Payments Service.'],
    ['Priya', 'Accounts Service handles balances, statements and account details.'],
    ['Marcus', 'It reads from the Core Banking Database. That is the existing Oracle system, and we only read through the Accounts Service, nobody else touches it.'],
    ['Tom', 'Sorry, quick question, is the Oracle database something we are changing in this release?'],
    ['Marcus', 'No, it stays as is. We just wrap it.'],
    ['Priya', 'The Payments Service handles transfers and bill payments. It validates the request and then publishes a payment event.'],
    ['Marcus', 'We publish to Kafka. A topic called payment events.'],
    ['Elena', 'Who consumes those events?'],
    ['Priya', 'First the Fraud Service. It subscribes to the payment events topic and scores every payment asynchronously.'],
    ['Elena', 'Does fraud block the payment?'],
    ['Priya', 'For high value transfers the Payments Service waits for the fraud decision event, but it is still over Kafka, not a direct call.'],
    ['Marcus', 'Second consumer is the Notification Service. It reads the same topic and sends push notifications and emails to the customer.'],
    ['Tom', 'Do notifications go through the mobile app?'],
    ['Priya', 'Push notifications go out through Apple and Google push services, so the Notification Service talks to those external providers.'],
    ['Elena', 'Okay. What about edge protection? We have had issues with bots on the login endpoint.'],
    ['Marcus', 'Good point. We should put a CDN with a web application firewall in front of the API Gateway.'],
    ['Priya', 'Yes, so traffic flows from the Mobile App to the CDN and WAF, and then to the API Gateway.'],
    ['Elena', 'Great, that covers my concerns. Is the Auth Service backed by anything?'],
    ['Marcus', 'Its own user store, a PostgreSQL database, separate from the core banking system.'],
    ['Tom', 'Right, and what about monitoring, do we need it on the diagram?'],
    ['Priya', 'Let us leave observability out of this picture, it is the same for every service.'],
    ['Tom', 'Fine by me. Timelines, can we have the gateway and auth ready by the end of the month?'],
    ['Marcus', 'Auth is easy, we are reusing the identity platform. Gateway should be fine too.'],
    ['Tom', 'Perfect. Anything else before we wrap up?'],
    ['Elena', 'Nothing from me. Thanks everyone.'],
    ['Priya', 'Thanks all, I will send the diagram around after the call. Have a good day.'],
    ['Tom', 'Bye everyone.'],
  ],
  expected: {
    // Terms may list alternatives with "|" (e.g. the edge layer might be drawn as CDN, WAF or firewall).
    mustContainLabels: ['mobile app', 'cdn|waf|firewall', 'api gateway', 'auth', 'accounts', 'payments', 'kafka', 'fraud', 'notification', 'core banking'],
    mustContainEdges: [
      ['mobile', 'cdn|waf|firewall'],
      ['cdn|waf|firewall', 'gateway'],
      ['gateway', 'auth'],
      ['gateway', 'accounts'],
      ['gateway', 'payments'],
      ['payments', 'kafka'],
      ['kafka', 'fraud'],
      ['kafka', 'notification'],
      ['accounts', 'core banking'],
    ],
    mustNotContainEdges: [],
    mustNotContainLabels: [],
  },
};

const corrections = {
  description: 'Orders platform discussion with mid-call corrections (Kafka instead of direct, Redis dropped, Accounts renamed Ledger).',
  lines: [
    ['Dana', 'Hi all. Sorry I am a couple of minutes late, the previous call ran over.'],
    ['Sam', 'No problem. Dana, shall I start with the diagram from last week?'],
    ['Dana', 'Please do.'],
    ['Sam', 'So the entry point is the Web App. It talks to an API Gateway.'],
    ['Sam', 'Behind the gateway we have an Orders Service, a Payments Service and an Accounts Service.'],
    ['Dana', 'Let us keep it to those three for now.'],
    ['Lee', 'For sessions, I suggest we use Redis. The API Gateway keeps user sessions in a Redis cluster.'],
    ['Sam', 'That works. So the gateway reads and writes sessions in Redis.'],
    ['Dana', 'Next the payment flow. When the Payments Service takes a payment, it calls the Fraud Service directly over gRPC.'],
    ['Lee', 'Okay, so Payments to Fraud, synchronous.'],
    ['Sam', 'The Orders Service also calls the Payments Service when an order is confirmed.'],
    ['Dana', 'Right. And the Orders Service stores its data in an Orders Database, a PostgreSQL instance.'],
    ['Lee', 'The Accounts Service uses its own database too. Let us call it the Accounts Database.'],
    ['Sam', 'Do we need anything for emails?'],
    ['Dana', 'Yes, a Notification Service that sends order confirmation emails.'],
    ['Sam', 'How does it learn about orders?'],
    ['Dana', 'The Orders Service calls it directly after the order is confirmed.'],
    ['Lee', 'Hmm, wait. I am not comfortable with Payments calling Fraud directly. If fraud is slow, payments stall.'],
    ['Dana', 'Fair point. Actually no, that goes through Kafka, not direct. Payments publishes a payment event to Kafka and the Fraud Service consumes it.'],
    ['Sam', 'So I remove the direct gRPC link between Payments and Fraud, and put Kafka in between.'],
    ['Dana', 'Exactly. Payments to Kafka, Kafka to Fraud.'],
    ['Lee', 'While we are on Kafka, the Notification Service should consume from it too rather than being called directly by Orders.'],
    ['Dana', 'Yes, that is cleaner. Orders publishes an order confirmed event to Kafka and the Notification Service reads it.'],
    ['Sam', 'Got it. So Orders no longer calls Notification.'],
    ['Dana', 'Correct.'],
    ['Lee', 'On the Redis point, I talked to the platform team yesterday. They said Redis is a pain to operate for us.'],
    ['Dana', 'What do they suggest?'],
    ['Lee', 'The gateway has a built in token cache. So scratch Redis, we are using the gateway token cache instead.'],
    ['Sam', 'Okay, so Redis comes off the diagram entirely.'],
    ['Dana', 'Yes, drop Redis.'],
    ['Sam', 'One more thing. The name Accounts Service is confusing with the customer accounts in the CRM.'],
    ['Lee', 'Agreed. Let us call it the Ledger Service instead of Accounts Service, since it keeps the ledger of balances.'],
    ['Dana', 'Good. Ledger Service it is. Its database becomes the Ledger Database.'],
    ['Sam', 'So rename Accounts Service and Accounts Database to Ledger Service and Ledger Database.'],
    ['Dana', 'Right.'],
    ['Lee', 'Does the Payments Service talk to the Ledger Service?'],
    ['Dana', 'Yes, Payments calls the Ledger Service to post the debit once fraud has cleared it.'],
    ['Sam', 'Fine. I think that is everything for the diagram.'],
    ['Dana', 'Great. Thanks both, let us call it there. Talk soon.'],
    ['Lee', 'Bye.'],
  ],
  expected: {
    mustContainLabels: ['web app', 'api gateway', 'orders', 'payments', 'kafka', 'fraud', 'notification', 'ledger'],
    mustContainEdges: [
      ['web', 'gateway'],
      ['gateway', 'orders'],
      ['gateway', 'payments'],
      ['gateway', 'ledger'],
      ['payments', 'kafka'],
      ['kafka', 'fraud'],
      ['kafka', 'notification'],
      ['payments', 'ledger'],
    ],
    mustNotContainEdges: [['payments', 'fraud'], ['orders', 'notification']],
    mustNotContainLabels: ['redis', 'accounts'],
  },
};

const outDir = path.resolve('fixtures/transcripts');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, def] of Object.entries({ 'mobile-banking': mobileBanking, 'corrections-kafka': corrections })) {
  const segments = build(def.lines);
  const doc = { description: def.description, durationMs: segments.at(-1).endTime, segments, expected: def.expected };
  fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(doc, null, 2) + '\n');
  console.log(name, segments.length, 'segments', Math.round(doc.durationMs / 1000), 's');
}
