#!/usr/bin/env node
import crypto from 'node:crypto';

const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_KEY_LEN = 32;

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
const saltHex = crypto.randomBytes(PBKDF2_SALT_BYTES).toString('hex');
const derivedHex = crypto
  .pbkdf2Sync(pin, Buffer.from(saltHex, 'hex'), PBKDF2_ITERATIONS, PBKDF2_KEY_LEN, 'sha256')
  .toString('hex');
const pinHash = `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${derivedHex}`;
const createdAt = new Date().toISOString();
const escapedName = name.replace(/'/g, "''");

console.log('\nHousehold ID:  ', id);
console.log('Household Name:', name);
console.log('PBKDF2 Hash:   ', pinHash);
console.log('\nRun this SQL against your Cloudflare D1 database:');
console.log(
  `INSERT INTO households (id, name, pin_hash, created_at) VALUES ('${id}', '${escapedName}', '${pinHash}', '${createdAt}');\n`
);
