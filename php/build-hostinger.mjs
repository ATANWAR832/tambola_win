import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const gitDeploy = process.argv.includes('--git');
const vite = join(root, 'client', 'node_modules', 'vite', 'bin', 'vite.js');
const build = spawnSync(process.execPath, [vite, 'build'], {
  cwd: join(root, 'client'),
  env: {
    ...process.env,
    VITE_ROOM_POLLING: 'true',
    VITE_API_ORIGIN: '',
    VITE_FIREBASE_API_KEY: '',
    VITE_FIREBASE_AUTH_DOMAIN: '',
    VITE_FIREBASE_PROJECT_ID: '',
    VITE_FIREBASE_APP_ID: '',
  },
  stdio: 'inherit',
});
if (build.error) throw build.error;
if (build.status !== 0) process.exit(build.status ?? 1);

const output = join(root, 'build');
await mkdir(output, { recursive: true });
const staging = await mkdtemp(join(output, gitDeploy ? 'hostinger-git-' : 'hostinger-'));
const webRoot = gitDeploy ? staging : join(staging, 'public_html');
const privateRoot = join(staging, 'tambola-private');
await cp(join(root, 'client', 'dist'), webRoot, { recursive: true });
await cp(join(root, 'php', 'public_html'), webRoot, { recursive: true });
await cp(join(root, 'php', 'tambola-private'), privateRoot, {
  recursive: true,
  filter: (source) => basename(source) !== 'config.php',
});
if (gitDeploy) await writeFile(join(privateRoot, '.htaccess'), 'Require all denied\n');
await cp(join(root, 'php', 'HOSTINGER.md'), join(staging, gitDeploy ? 'README.md' : 'HOSTINGER.md'));
console.log(`Hostinger deployment files are ready in ${staging}`);
