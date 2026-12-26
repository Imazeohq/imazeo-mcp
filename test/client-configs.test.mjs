import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const doc = await readFile(new URL('../docs/clients.md', import.meta.url), 'utf8');
const [hosted, local] = doc.split(/^## Local stdio\r?$/m);
const jsonExamples = (section) => [...section.matchAll(/^~~~json\r?\n([\s\S]*?)^~~~/gm)]
  .map((match) => JSON.parse(match[1]));

test('hosted Codex, Claude Code and VS Code examples match the registry remote and use secret references', async () => {
  const { remotes: [remote] } = JSON.parse(await readFile(new URL('../server.json', import.meta.url), 'utf8'));
  assert.equal(remote.type, 'streamable-http');
  assert.equal(remote.url, 'https://mcp.imazeo.com/mcp');
  const [header] = remote.headers;
  assert.equal(header.name, 'X-API-Key');
  assert.ok(header.isRequired && header.isSecret);
  const toml = hosted.match(/^~~~toml\r?\n([\s\S]*?)^~~~/m)[1].trim().split(/\r?\n/);
  assert.deepEqual(toml, [
    '[mcp_servers.imazeo]', 'url = "' + remote.url + '"',
    'env_http_headers = { "' + header.name + '" = "IMAZEO_API_KEY" }',
  ]);
  const [claude, vscode] = jsonExamples(hosted);
  const server = (secret) => ({ type: 'http', url: remote.url, headers: { [header.name]: secret } });
  assert.deepEqual(claude.mcpServers.imazeo, server('${IMAZEO_API_KEY}'));
  assert.equal(vscode.inputs[0].type, 'promptString');
  assert.equal(vscode.inputs[0].password, true);
  assert.deepEqual(vscode.servers.imazeo, server('${input:' + vscode.inputs[0].id + '}'));
});

test('all local client configurations declare the pinned stdio launch and project key', async () => {
  const { name, version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const packageSpec = `${name}@${version}`;
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.split(/\r?\n/).includes(`npx --yes ${packageSpec}`));
  const configs = jsonExamples(local);
  const env = configs.pop();
  assert.deepEqual(env, {
    IMAZEO_API_KEY: '${env:IMAZEO_API_KEY}',
    IMAZEO_PDF_PASSWORD_INCOMING: '${env:IMAZEO_PDF_PASSWORD_INCOMING}',
    IMAZEO_PDF_PASSWORD_DELIVERY: '${env:IMAZEO_PDF_PASSWORD_DELIVERY}',
  });
  assert.equal(configs.length, 4);
  const expected = [
    '${env:IMAZEO_API_KEY}', '',
    '${IMAZEO_API_KEY}', '${input:imazeo-api-key}',
  ];
  for (const [index, config] of configs.entries()) {
    const { imazeo } = config.mcpServers ?? config.servers;
    assert.equal(imazeo.type ?? 'stdio', 'stdio');
    assert.equal(imazeo.command, 'npx');
    assert.deepEqual(imazeo.args, ['--yes', packageSpec]);
    assert.equal(imazeo.env.IMAZEO_API_KEY, expected[index]);
  }
  assert.equal(configs[3].inputs[0].password, true);
});
