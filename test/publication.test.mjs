import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publication, needsJsrPublish } from '../scripts/publication.mjs';
import { localRelease } from '../scripts/local-release.mjs';

const sha = 'a'.repeat(40);
const tag = 'v1.2.0';
const main = {
  GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'b'.repeat(40), GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_ACTOR: 'maintainer', RELEASE_TAG: tag, REGISTRY: 'both', PUBLISH: 'true',
};
const push = {
  ...main, GITHUB_REF: 'refs/tags/' + tag, GITHUB_EVENT_NAME: 'push', GITHUB_SHA: sha,
  RELEASE_TAG: '', PUBLISH: '',
};
function git(...args) {
  if (args[0] === 'rev-parse') {
    assert.deepEqual(args.slice(1), ['--verify', 'refs/tags/' + tag + '^{commit}']);
    return sha;
  }
  if (args[0] === 'merge-base') {
    assert.deepEqual(args.slice(1), ['--is-ancestor', sha, 'refs/remotes/origin/main']);
    return;
  }
  assert.deepEqual(args, ['show', sha + ':package.json']);
  return JSON.stringify({ name: '@imazeo/mcp', version: '1.2.0' });
}

test('a local tag push and the GitHub release both publish the verified commit to both registries', () => {
  const expected = { tag, revision: sha, npm: true, jsr: true };
  assert.deepEqual(publication(push, git), expected);
  assert.deepEqual(publication({ ...main, RELEASE_REVISION: sha }, git), expected);
});

test('main can retry JSR alone and the tagged npm dispatch never requests JSR', () => {
  assert.deepEqual(publication({ ...main, REGISTRY: 'jsr' }, git), { tag, revision: sha, npm: false, jsr: true });
  const bot = { ...main, GITHUB_REF: push.GITHUB_REF, GITHUB_SHA: sha, GITHUB_ACTOR: 'github-actions[bot]' };
  assert.deepEqual(publication({ ...bot, REGISTRY: 'npm' }, git), { tag, revision: sha, npm: true, jsr: false });
  assert.throws(() => publication(bot, git), /scope member/);
  assert.deepEqual(publication({ ...main, PUBLISH: 'false' }, git), { tag, revision: sha, npm: false, jsr: false });
});

test('invalid source, moved tags, unmatched versions and commits outside main stop publication', () => {
  for (const change of [{ RELEASE_TAG: '' }, { RELEASE_TAG: 'v1.2.0^{tree}' }, { GITHUB_REF: 'refs/heads/dev' },
    { RELEASE_REVISION: main.GITHUB_SHA }, { GITHUB_REF: push.GITHUB_REF }, { REGISTRY: 'other' }]) {
    assert.throws(() => publication({ ...main, ...change }, git));
  }
  assert.throws(() => publication(main, (...args) => {
    if (args[0] === 'merge-base') throw Error('outside main');
    return git(...args);
  }), /outside main/);
  assert.throws(() => publication(main, (...args) => args[0] === 'show'
    ? JSON.stringify({ name: '@imazeo/mcp', version: '1.1.0' }) : git(...args)), /disagree/);
});

test('JSR retries distinguish missing, published, withdrawn and unverified versions', async () => {
  const metadata = { scope: 'imazeo', name: 'mcp-server', githubRepository: { owner: 'Imazeohq', name: 'imazeo-mcp' },
    versions: { '1.1.0': {}, '1.0.0': { yanked: true } } };
  const request = async () => Response.json(metadata);
  assert.equal(await needsJsrPublish('1.2.0', request), true);
  assert.equal(await needsJsrPublish('1.1.0', request), false);
  await assert.rejects(needsJsrPublish('1.0.0', request), /withdrawn/);
  await assert.rejects(needsJsrPublish('1.2.0', async () => new Response('', { status: 503 })), /503/);
  await assert.rejects(needsJsrPublish('1.2.0', async () => Response.json({ ...metadata, githubRepository: null })));
});

function local(answer, failTask) {
  const calls = [];
  const answers = ['minor', answer];
  const result = localRelease({
    ask: async () => answers.shift(), check: () => sha, revision: () => sha,
    execute: (command, args) => {
      calls.push([command, ...args]);
      if (args[0] === 'scripts/release.mjs') return '1.2.0';
      if (args[0] === 'branch') return 'main';
      if (failTask && args.includes(failTask)) throw Error('check failed');
    },
  });
  return { calls, result };
}

test('local release pushes main and the tag together only after confirmation and checks', async () => {
  const cancel = local('no');
  assert.match(await cancel.result, /Cancelled/);
  assert.equal(cancel.calls.length, 1);
  const failed = local(tag, 'test');
  await assert.rejects(failed.result, /check failed/);
  assert.ok(!failed.calls.some(([cmd, action]) => cmd === 'git' && action !== 'diff'));
  const release = local(tag);
  await release.result;
  assert.deepEqual(release.calls.at(-1), ['git', 'push', '--atomic', '--no-follow-tags', 'origin',
    sha + ':refs/heads/main', 'refs/tags/' + tag]);
  assert.ok(!release.calls.flat().includes('publish'));
});
