import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (process.env.NODE_ENV === 'production') process.exit(0); // hosts provide real variables
if (existsSync('.env')) {
  console.log('.env already exists, left unchanged.');
  process.exit(0);
}
const values = {
  JWT_SECRET: randomBytes(48).toString('base64url'),
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  SCANNER_SHARED_SECRET: randomBytes(32).toString('base64url'),
  SUPER_ADMIN_PASSWORD: randomBytes(15).toString('base64url')
};
let env = readFileSync('.env.example', 'utf8').replace(/\r/g, '');
for (const [key, value] of Object.entries(values)) env = env.replace(new RegExp(`^${key}=$`, 'm'), `${key}=${value}`);
writeFileSync('.env', env);
console.log('Created .env. Super admin is admin@sos.local; the password is SUPER_ADMIN_PASSWORD in .env.');
