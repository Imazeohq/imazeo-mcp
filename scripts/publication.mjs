import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export function publication(env, git) {
  const onTag = env.GITHUB_REF.startsWith('refs/tags/');
  assert.ok(onTag || env.GITHUB_REF === 'refs/heads/main', 'Select main or a release tag.');
  const refTag = onTag ? env.GITHUB_REF.slice('refs/tags/'.length) : '';
  const tag = env.RELEASE_TAG || refTag;
  assert.match(tag, /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/,
    'Enter an existing release tag such as v1.2.0 when running from main.');
  if (onTag) assert.equal(tag, refTag, 'The requested tag must match the selected GitHub ref.');
  const revision = git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}');
  assert.match(revision, /^[a-f0-9]{40}$/);
  if (onTag) assert.equal(revision, env.GITHUB_SHA, 'Release tag moved after dispatch.');
  if (env.RELEASE_REVISION) assert.equal(revision, env.RELEASE_REVISION, 'Unexpected release commit.');
  git('merge-base', '--is-ancestor', revision, 'refs/remotes/origin/main');
  const pkg = JSON.parse(git('show', revision + ':package.json'));
  assert.equal(pkg.name, '@imazeo/mcp');
  assert.equal(tag, 'v' + pkg.version, 'Release tag and package version disagree.');

  const registry = env.REGISTRY;
  assert.ok(['both', 'npm', 'jsr'].includes(registry), 'Select both, npm or jsr.');
  const publish = env.GITHUB_EVENT_NAME === 'push'
    ? onTag && tag !== 'v1.0.0'
    : env.PUBLISH === 'true';
  const jsr = publish && registry !== 'npm';
  if (jsr) assert.ok(env.GITHUB_ACTOR && !env.GITHUB_ACTOR.endsWith('[bot]'),
    'Start a new JSR release as an @imazeo scope member.');
  return { tag, revision, npm: publish && registry !== 'jsr', jsr };
}

export async function needsJsrPublish(version, request = fetch) {
  const response = await request('https://jsr.io/@imazeo/mcp-server/meta.json', {
    redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  assert.ok(response.ok, 'JSR metadata lookup failed (HTTP ' + response.status + ').');
  const meta = await response.json();
  assert.equal(meta.scope, 'imazeo');
  assert.equal(meta.name, 'mcp-server');
  assert.equal(meta.githubRepository?.owner, 'Imazeohq');
  assert.equal(meta.githubRepository?.name, 'imazeo-mcp');
  if (!Object.hasOwn(meta.versions, version)) return true;
  assert.ok(!meta.versions[version].yanked, 'This JSR version has been withdrawn. Review it before retrying.');
  return false;
}

if (import.meta.main) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const plan = publication(process.env, git);
  if (plan.jsr && !await needsJsrPublish(plan.tag.slice(1))) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `JSR already contains @imazeo/mcp-server ${plan.tag}.\n`);
    plan.jsr = false;
  }
  for (const [key, value] of Object.entries(plan)) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `Verified ${plan.tag} at ${plan.revision}. Publish to npm: ${plan.npm}. Publish to JSR: ${plan.jsr}.\n`);
}
