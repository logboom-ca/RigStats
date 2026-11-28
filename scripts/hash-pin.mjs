#!/usr/bin/env node
import crypto from 'node:crypto';

const [, , rawName, rawPin] = process.argv;

if (!rawName || !rawPin) {
  console.error('Usage: npm run hash-pin -- "<Household Name>" "<Household PIN>"');
  process.exit(1);
}

const name = rawName.trim();
const pin = rawPin.trim();

if (!name || pin.length < 4) {
  console.error('Household Name is required and PIN must be at least 4 characters.');
  process.exit(1);
}

const id = crypto.randomUUID();
const pinHash = crypto.createHash('sha256').update(pin, 'utf8').digest('hex').toLowerCase();
const createdAt = new Date().toISOString();
const escapedName = name.replace(/'/g, "''");

console.log('\nHousehold ID:  ', id);
console.log('Household Name:', name);
console.log('SHA-256 Hash:  ', pinHash);
console.log('\nRun this SQL against your Cloudflare D1 database:');
console.log(
  `INSERT INTO households (id, name, pinHash, createdAt) VALUES ('${id}', '${escapedName}', '${pinHash}', '${createdAt}');\n`
);
