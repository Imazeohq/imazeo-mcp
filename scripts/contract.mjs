import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [file, mode] = process.argv.slice(2);
if (!file || (mode && mode !== '--write')) {
  throw new Error('Pass the reviewed backend OpenAPI export and optionally --write to refresh the test fixture.');
}
const api = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''));
const schemas = api.components.schemas;
const routes = {};
const fixture = new URL('../test/contract.json', import.meta.url);
const sorted = (values) => [...values].sort();

for (const [path, methods] of Object.entries(api.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    if (!op.security?.some((auth) => Object.keys(auth).length === 1 && Object.hasOwn(auth, 'api-key'))) continue;
    const route = method.toUpperCase() + ' ' + path;
    const params = op.parameters ?? [];
    const content = op.requestBody?.content ?? {};
    const schema = Object.values(content)[0]?.schema;
    const body = schema?.$ref ? schemas[schema.$ref.split('/').at(-1)] : schema;
    const rule = {};
    if (body) {
      rule.type = Object.keys(content)[0];
      rule.body = sorted(Object.keys(body.properties ?? {}));
      if (body.required?.length) rule.required = sorted(body.required);
      if (path.endsWith('/tools/artifacts')) rule.kinds = sorted(body.properties.kind.enum);
    }
    const query = params.filter((p) => p.in === 'query').map((p) => p.name);
    // Some exports repeat the same HTTP header with different casing.
    const headers = new Set();
    const optional = new Set();
    for (const p of params.filter((p) => p.in === 'header')) {
      (p.required ? headers : optional).add(p.name.toLowerCase());
    }
    for (const name of headers) optional.delete(name);
    if (query.length) rule.query = sorted(query);
    if (headers.size) rule.headers = sorted(headers);
    if (optional.size) rule.optionalHeaders = sorted(optional);
    routes[route] = rule;
  }
}
assert.ok(routes['GET /v1/api-key/context']);
const contract = {
  quotes: sorted(schemas.CreditQuoteInputDto.properties.kind.enum),
  lookup: sorted(schemas.ProcessingLookupDto.properties.kind.enum),
  routes: Object.fromEntries(sorted(Object.keys(routes)).map((key) => [key, routes[key]])),
};
if (mode === '--write') writeFileSync(fixture, JSON.stringify(contract, null, 2) + '\n');
else assert.deepEqual(contract, JSON.parse(readFileSync(fixture, 'utf8')));
process.stdout.write('Compared ' + Object.keys(routes).length + ' project-key routes and ' + contract.quotes.length + ' quote kinds.\n');
