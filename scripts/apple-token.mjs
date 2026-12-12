#!/usr/bin/env node
// Creates an Apple Music developer token (ES256 JWT) for the playlist importer.
// Usage: node scripts/apple-token.mjs --key AuthKey_ABC123.p8 --kid ABC123 --team TEAMID [--origin https://you.github.io] [--days 180]
// Keep the .p8 key private: never commit it. The token itself is public once deployed, so pass --origin.
import { readFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
if (!args.key || !args.kid || !args.team) {
    console.error('usage: node scripts/apple-token.mjs --key AuthKey_XXXX.p8 --kid KEY_ID --team TEAM_ID [--origin https://site] [--days 180]');
    process.exit(1);
}
const days = Math.min(Number(args.days || 180), 180); // Apple allows at most 6 months
const now = Math.floor(Date.now() / 1000);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const header = b64({ alg: 'ES256', kid: args.kid });
const payload = b64({ iss: args.team, iat: now, exp: now + days * 86400, ...(args.origin ? { origin: args.origin.split(',') } : {}) });
const key = createPrivateKey(readFileSync(args.key));
const sig = sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
console.log(`${header}.${payload}.${sig}`);
console.error(`valid until ${new Date((now + days * 86400) * 1000).toISOString().slice(0, 10)}${args.origin ? ' for ' + args.origin : ' (no origin limit!)'}`);
