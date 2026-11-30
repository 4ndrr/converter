// Builds the app and publishes dist/ to the gh-pages branch, which GitHub Pages serves.
// Each deploy replaces the branch with a single commit, so the 31 MB ffmpeg core
// doesn't pile up in the repository history.
//
// Custom domain: put the domain in public/CNAME (e.g. "converter.example.com");
// Vite copies it into dist/ so GitHub Pages keeps the domain after every deploy.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const read = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, encoding: 'utf8' }).trim();

const remote = read('git', ['remote', 'get-url', 'origin']);
const sha = read('git', ['rev-parse', '--short', 'HEAD']);
const dirty = read('git', ['status', '--porcelain']) !== '';

run('npm', ['test']); // never publish a version that fails the unit tests
run('npm', ['run', 'build']);

const out = mkdtempSync(join(tmpdir(), 'converter-deploy-'));
try {
  cpSync(join(root, 'dist'), out, { recursive: true });
  writeFileSync(join(out, '.nojekyll'), ''); // serve files as-is (no Jekyll processing)
  run('git', ['init', '-q', '-b', 'gh-pages'], out);
  run('git', ['add', '-A'], out);
  run('git', ['commit', '-q', '-m', `Deploy ${sha}${dirty ? ' (with uncommitted changes)' : ''}`], out);
  run('git', ['push', '-q', '-f', remote, 'gh-pages'], out);
} finally {
  rmSync(out, { recursive: true, force: true });
}

const domain = existsSync(join(root, 'public', 'CNAME')) ? read('cat', [join(root, 'public', 'CNAME')]) : null;
console.log(`\nDeployed ${sha}. GitHub Pages updates in about a minute:`);
console.log(domain ? `  https://${domain}/` : '  https://4ndrr.github.io/converter/');
