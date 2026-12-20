require('dotenv').config();
const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');
const connectDB = require('../config/db');
const { users, q } = require('../src/store');

async function askHidden(question) {
  // Password input is hidden where the terminal supports raw mode.
  if (!input.isTTY || !input.setRawMode) {
    const rl = readline.createInterface({ input, output });
    try { return await rl.question(question); } finally { rl.close(); }
  }
  output.write(question);
  return new Promise((resolve) => {
    let value = '';
    const onData = (chunk) => {
      const key = chunk.toString('utf8');
      if (key === '\u0003') { input.setRawMode(false); input.off('data', onData); process.exit(1); }
      if (key === '\r' || key === '\n') {
        input.setRawMode(false);
        input.off('data', onData);
        output.write('\n');
        resolve(value);
      } else if (key === '\u007f' || key === '\b') {
        value = value.slice(0, -1);
      } else if (key >= ' ') {
        value += key;
      }
    };
    input.setRawMode(true);
    input.resume();
    input.on('data', onData);
  });
}

(async () => {
  try {
    await connectDB();
    const rl = readline.createInterface({ input, output });
    const username = (await rl.question('Admin username [admin]: ')).trim().toLowerCase() || 'admin';
    const name = (await rl.question('Admin display name [Store Administrator]: ')).trim() || 'Store Administrator';
    rl.close();
    const password = await askHidden('New password (minimum 6 characters): ');
    if (password.length < 6) throw new Error('Password must contain at least 6 characters.');

    const rows = await q('SELECT id FROM users WHERE username = ?', [username]);
    if (rows[0]) {
      await users.update(rows[0].id, { name, password, role: 'ADMIN', isActive: true });
      console.log(`Admin account "${username}" password has been reset.`);
    } else {
      await users.create({ name, username, password, role: 'ADMIN' });
      console.log(`Admin account "${username}" has been created.`);
    }
    console.log('You can now sign in at http://localhost:3000.');
  } catch (error) {
    console.error('Admin recovery failed:', error.message);
    process.exitCode = 1;
  } finally {
    process.exit(process.exitCode || 0);
  }
})();
