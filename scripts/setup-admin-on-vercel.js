#!/usr/bin/env node
// One-step admin login setup on Vercel.
//
//   1. npx vercel login                      (once; signs in to YOUR Vercel account)
//   2. node scripts/setup-admin-on-vercel.js
//
// Asks for the admin email and password (hidden), creates the password hash and a
// session secret, and saves ADMIN_EMAIL, ADMIN_PASSWORD_HASH and SESSION_SECRET as
// Production environment variables of the linked Vercel project. Values are passed
// to the Vercel CLI on stdin, never on the command line, and never printed.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');
const { hashPassword } = require('../api/_lib/auth');

const ROOT = path.join(__dirname, '..');
const isWin = process.platform === 'win32';

// Run npx through Node itself (no shell), so nothing is passed through cmd.exe.
const NPX_CLI = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');

/** Runs the Vercel CLI. `input` (if given) is sent on stdin; otherwise the user can interact. */
function vercel(args, input) {
  const [cmd, pre] = fs.existsSync(NPX_CLI) ? [process.execPath, [NPX_CLI]] : [isWin ? 'npx.cmd' : 'npx', []];
  return spawnSync(cmd, [...pre, '--yes', 'vercel', ...args], {
    cwd: ROOT,
    input,
    stdio: input === undefined ? 'inherit' : ['pipe', 'pipe', 'pipe'],
    encoding: 'utf8',
  });
}

function ask(question, { hidden = false } = {}) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => rl.output.write(s.includes(question) ? s : '');
    let answered = false;
    rl.question(question, answer => {
      answered = true;
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
    // If the input closes without an answer, say so instead of exiting silently.
    rl.on('close', () => {
      if (!answered) fail('No input received. Run the script again in the VS Code terminal and type your answers.');
    });
  });
}

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

(async () => {
  console.log('TAC admin login setup on Vercel\n');

  // 1. Signed in to Vercel?
  const who = vercel(['whoami'], '');
  if (who.status !== 0) fail('You are not signed in to Vercel. Run:  npx vercel login   then run this script again.');
  console.log(`Signed in to Vercel as: ${who.stdout.trim().split('\n').pop()}`);

  // 2. Linked to the project? (creates .vercel/project.json; it is git-ignored)
  // Older CLIs write .vercel/project.json; newer git-linked ones write .vercel/repo.json.
  const linked = ['project.json', 'repo.json'].some(f => fs.existsSync(path.join(ROOT, '.vercel', f)));
  if (!linked) {
    console.log('\nLinking this folder to your Vercel project. Choose the project that serves tac-eight.vercel.app.\n');
    if (vercel(['link']).status !== 0) fail('Linking failed. Run  npx vercel link  and pick the "tac" project.');
    // The interactive link step can leave the terminal's input closed for this
    // process, so stop here; the next run skips linking and asks for the details.
    console.log('\n✔ Linked. Now run this script once more to set the admin email and password:');
    console.log('   node scripts/setup-admin-on-vercel.js\n');
    process.exit(0);
  }

  // 3. Details
  const email = (await ask('\nAdmin email: ')).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('That is not a valid email address.');
  const password = await ask('Admin password (at least 12 characters, hidden): ', { hidden: true });
  if (password.length < 12) fail('Too short. Use at least 12 characters.');
  if ((await ask('Type the password again: ', { hidden: true })) !== password) fail('The passwords did not match.');

  const values = {
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD_HASH: hashPassword(password),
    SESSION_SECRET: crypto.randomBytes(32).toString('base64url'),
  };

  // 4. Save each as a Production variable (replacing any old value).
  for (const [name, value] of Object.entries(values)) {
    vercel(['env', 'rm', name, 'production', '--yes'], ''); // ignore "not found"
    const r = vercel(['env', 'add', name, 'production'], value);
    if (r.status !== 0) fail(`Could not save ${name}:\n${(r.stderr || r.stdout || '').trim()}`);
    console.log(`✔ ${name} saved`);
  }

  console.log('\nDone. The settings apply to the next deployment.');
  console.log('Tell Claude "redeploy" (or click Redeploy on the latest deployment in Vercel).');
})();
