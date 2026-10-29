import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { checkExpected, connected, idStability, type Expected } from './graphAssert.js';
import { extractGraph } from '../src/diagram/mermaidValidator.js';
import { ROOT } from './helpers.js';

const fixture = (name: string): { expected: Expected } => JSON.parse(fs.readFileSync(path.join(ROOT, 'fixtures/transcripts', name), 'utf8'));

const bankingGood = `flowchart LR
  mobile["Mobile App"] -->|HTTPS| cdn["CDN / WAF"]
  cdn --> apiGateway["API Gateway"]
  apiGateway --> authService["Auth Service"]
  authService --> authDb[("Auth DB")]
  apiGateway --> accountsService["Accounts Service"]
  apiGateway --> paymentsService["Payments Service"]
  accountsService --> coreDb[("Core Banking Database")]
  paymentsService -->|publishes| kafka[("Kafka: payment events")]
  kafka --> fraudService["Fraud Service"]
  kafka --> notificationService["Notification Service"]
`;

const correctionsGood = `flowchart LR
  web["Web App"] --> gw["API Gateway"]
  gw --> orders["Orders Service"]
  gw --> payments["Payments Service"]
  gw --> ledger["Ledger Service"]
  orders --> payments
  payments --> kafka[("Kafka")]
  kafka --> fraud["Fraud Service"]
  orders -->|order confirmed| kafka
  kafka --> notification["Notification Service"]
  payments --> ledger
  ledger --> ledgerDb[("Ledger Database")]
`;

describe('fixture expectations', () => {
  it('a correct banking diagram satisfies mobile-banking.json', () => {
    expect(checkExpected(bankingGood, fixture('mobile-banking.json').expected)).toEqual([]);
  });
  it('a correct corrected diagram satisfies corrections-kafka.json', () => {
    expect(checkExpected(correctionsGood, fixture('corrections-kafka.json').expected)).toEqual([]);
  });
  it('flags uncorrected diagrams (direct payments→fraud, Redis, Accounts, Orders→Notification)', () => {
    const stale = correctionsGood
      .replace('payments --> kafka[("Kafka")]', 'payments --> fraud')
      .replace('ledger["Ledger Service"]', 'ledger["Accounts Service"]')
      .concat('  gw --> redis[("Redis")]\n  orders --> notification\n');
    const problems = checkExpected(stale, fixture('corrections-kafka.json').expected);
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringContaining('unexpected direct connection payments — fraud'),
      expect.stringContaining('unexpected direct connection orders — notification'),
      expect.stringContaining('should not contain "redis"'),
      expect.stringContaining('should not contain "accounts"'),
      expect.stringContaining('missing connection gateway — ledger'),
    ]));
  });
  it('a kafka label mentioning payments does not count as a payments connection', () => {
    const g = extractGraph('flowchart LR\n k[("Kafka: payments.events")] --> f["Fraud Service"]');
    expect(connected(g, 'payments', 'fraud')).toBe(false);
    expect(connected(g, 'kafka', 'fraud')).toBe(true);
    expect(connected(g, 'fraud', 'kafka')).toBe(true);
  });
  it('supports alternatives with |', () => {
    const g = extractGraph('flowchart LR\n m["Mobile"] --> w["Web Application Firewall"]');
    expect(connected(g, 'mobile', 'cdn|waf|firewall')).toBe(true);
    expect(connected(g, 'mobile', 'cdn|waf')).toBe(false);
  });
  it('idStability measures how many ids survive', () => {
    expect(idStability('flowchart LR\n a-->b\n b-->c', 'flowchart LR\n a-->b\n b-->c\n c-->d')).toBe(1);
    expect(idStability('flowchart LR\n a-->b\n b-->c', 'flowchart LR\n a-->x')).toBeCloseTo(1 / 3);
  });
});
