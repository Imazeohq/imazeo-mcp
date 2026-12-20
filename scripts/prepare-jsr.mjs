import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/prepare-jsr.mjs <new-directory>');

const { version, dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const name = '@imazeo/mcp-server';
const files = ['src', 'docs/clients.md', 'docs/documents.md', 'README.md', 'LICENSE', 'CHANGELOG.md', 'SECURITY.md'];
mkdirSync(output);
for (const file of files) cpSync(file, join(output, file), { recursive: true });

writeFileSync(join(output, 'deno.json'), JSON.stringify({
  name,
  version,
  exports: './src/cli.ts',
  unstable: ['sloppy-imports'],
  imports: Object.fromEntries(Object.entries(dependencies).map(
    ([dependency, range]) => [dependency, `npm:${dependency}@${range}`],
  )),
}, null, 2));
