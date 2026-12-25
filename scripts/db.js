// npm run db -- <migrate | demo | remove-demo | super-admin you@example.com "Your Name">
import { config } from '../src/lib/config.js';
import { db } from '../src/db/connection.js';
import { migrate } from '../src/db/migrations.js';
import { importSite } from '../src/db/site-import.js';
import { removeDemo, seedBase, seedDemo } from '../src/db/seed.js';

const [command, email, name] = process.argv.slice(2);
const commands = {
  migrate: async () => { const done = await migrate(db); await seedBase(db); await importSite(db); return done.length ? `Updated: ${done.join(', ')}` : 'Already up to date.'; },
  demo: async () => { await commands.migrate(); await seedDemo(db); return 'Demo books added.'; },
  'remove-demo': async () => { await removeDemo(db); return 'Demo books removed.'; },
  'super-admin': async () => {
    if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new Error('Add the email address: npm run db -- super-admin you@example.com "Your Name"');
    await commands.migrate(); const { grantRole } = await import('../src/services/auth.js');
    const { link } = await grantRole(null, { email, name, role: 'super_admin' }, config.appUrl || 'http://localhost:3000');
    return `Open this link to choose a password. It works once, for 3 days. Do not share it.\n${link}`;
  },
};
try {
  if (!db) throw new Error('Set DB_HOST, DB_NAME, DB_USER and DB_PASSWORD first.');
  if (!Object.hasOwn(commands, command || '')) throw new Error(`Choose one of: ${Object.keys(commands).join(', ')}`);
  console.log(await commands[command]());
} catch (err) { console.error(err.message); process.exitCode = 1; } finally { await db?.destroy(); }
