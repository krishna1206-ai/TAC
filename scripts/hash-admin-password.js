#!/usr/bin/env node
// Creates the values for the admin login's Vercel environment variables.
//
//   node scripts/hash-admin-password.js
//
// It asks for the password without showing it, then prints:
//   ADMIN_PASSWORD_HASH  (safe to store; the password itself is never saved)
//   SESSION_SECRET       (a fresh random secret)
const crypto = require('crypto');
const readline = require('readline');
const { hashPassword } = require('../api/_lib/auth');

function ask(question) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => rl.output.write(s.includes(question) ? s : ''); // hide typed characters
    rl.question(question, answer => {
      rl.close();
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

(async () => {
  const password = await ask('Admin password (at least 12 characters): ');
  if (password.length < 12) {
    console.error('Too short. Use at least 12 characters.');
    process.exit(1);
  }
  const again = await ask('Type it again: ');
  if (again !== password) {
    console.error('The passwords did not match.');
    process.exit(1);
  }
  console.log('\nAdd these in Vercel → Project → Settings → Environment Variables:\n');
  console.log('ADMIN_EMAIL=<the admin email address>');
  console.log(`ADMIN_PASSWORD_HASH=${hashPassword(password)}`);
  console.log(`SESSION_SECRET=${crypto.randomBytes(32).toString('base64url')}`);
  console.log('\nThen redeploy the project so the new values take effect.');
})();
