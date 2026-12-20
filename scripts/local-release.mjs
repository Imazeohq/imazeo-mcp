import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const root = new URL('../', import.meta.url);
const run = (command, args, stdio = 'pipe') =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8', stdio })?.trim();
const git = (...args) => run('git', args);
const head = () => git('rev-parse', 'HEAD');
const files = ['package.json', 'package-lock.json', 'server.json', 'src/server.ts',
  'README.md', 'docs/clients.md', 'CHANGELOG.md'];

function checkSource() {
  assert.equal(git('branch', '--show-current'), 'main', 'Release from main.');
  assert.equal(git('status', '--porcelain'), '', 'Commit or set aside local edits first.');
  const origin = git('remote', 'get-url', '--push', '--all', 'origin');
  if (!/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)Imazeohq\/imazeo-mcp(?:\.git)?$/i.test(origin)) {
    throw Error('Expected the official Imazeo MCP repository as the only push destination.');
  }
  git('fetch', '--tags', 'origin', 'main:refs/remotes/origin/main');
  assert.equal(head(), git('rev-parse', 'origin/main'), 'Synchronize main with origin/main first.');
  return head();
}

export async function localRelease({ ask, check = checkSource, execute = run, revision = head }) {
  const original = check();
  const bump = (await ask('Version increase (patch, minor or major): ')).trim();
  assert.ok(['patch', 'minor', 'major'].includes(bump), 'Select patch, minor or major.');
  const args = ['scripts/release.mjs', bump];
  const version = execute(process.execPath, args);
  const tag = 'v' + version;
  const answer = await ask(`Push main and ${tag} to publish to npm and JSR? Type ${tag} to confirm: `);
  if (answer.trim() !== tag) return 'Cancelled before changing the release files.';
  assert.equal(check(), original, 'Source changed during confirmation.');
  assert.equal(execute(process.execPath, [...args, '--apply']), version);
  const changes = () => execute('git', ['diff', '--binary', 'HEAD', '--', ...files]);
  const prepared = changes();
  for (const task of ['lint', 'typecheck', 'test', 'check:package', 'check:registry']) {
    execute(process.execPath, [process.env.npm_execpath, 'run', task], 'inherit');
  }
  assert.equal(revision(), original, 'Source changed during release checks.');
  assert.equal(execute('git', ['branch', '--show-current']), 'main');
  if (changes() !== prepared) throw Error('Release files changed during checks. Review the changes before retrying.');
  execute('git', ['commit', '--only', '-m', 'Release @imazeo/mcp ' + version, '--', ...files]);
  const commit = revision();
  execute('git', ['tag', '-a', tag, '-m', '@imazeo/mcp ' + version, commit]);
  execute('git', ['push', '--atomic', '--no-follow-tags', 'origin',
    commit + ':refs/heads/main', 'refs/tags/' + tag], 'inherit');
  return `Pushed ${tag}. Follow Release MCP package in GitHub Actions for both registry results.`;
}

if (import.meta.main) {
  if (process.env.RELEASE_MODE !== 'true') {
    process.stdout.write('Open https://github.com/Imazeohq/imazeo-mcp/actions/workflows/release.yml or set RELEASE_MODE=true for an interactive local release.\n');
  } else {
    assert.ok(process.stdin.isTTY && process.env.npm_execpath, 'Use npm run release in an interactive terminal.');
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try {
      process.stdout.write(await localRelease({ ask: (prompt) => input.question(prompt) }) + '\n');
    } finally {
      input.close();
    }
  }
}
