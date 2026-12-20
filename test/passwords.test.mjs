import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { namedPdfPasswords, pdfPasswordResolver } from '../dist/passwords.js';
import { binary, error, harness, json, ok, processing } from './helpers.mjs';

const incoming = ' current opening secret ';
const delivery = 'new delivery secret';
const fallback = 'default secret';
const passwords = namedPdfPasswords({
  IMAZEO_PDF_PASSWORD_INCOMING: incoming,
  IMAZEO_PDF_PASSWORD_DELIVERY: delivery,
  IMAZEO_PDF_PASSWORD: fallback,
  IMAZEO_PDF_PASSWORD_bad: 'invalid',
  IMAZEO_API_KEY: 'unrelated',
});
const input = 'report.pdf';
const task = { input, action: 'unlock', output: 'opened.pdf', ...processing };
const artifact = { input, kind: 'pdf_protect', name: 'Report', confirm: true };
const create = { source: { type: 'html', html: '<h1>Report</h1>' }, output: 'report.pdf', ...processing };

test('only PDF aliases are selectable and both secret sources obey the backend byte limit', () => {
  assert.deepEqual([...passwords.keys()].sort(), ['DELIVERY', 'INCOMING']);
  const maximum = 'é'.repeat(63) + 'x';
  for (const value of [maximum, ' ', maximum + 'x', 'bad\nvalue', 'bad\x7f']) {
    const resolve = pdfPasswordResolver(value, new Map([['TEST', value]]));
    for (const ref of [undefined, 'TEST']) {
      if (value === maximum) assert.equal(resolve(ref), maximum);
      else assert.throws(() => resolve(ref), { code: 'PDF_PASSWORD_REQUIRED' });
    }
  }
});

test('concurrent unlock and protect requests use separate passwords and leave the default intact', async (t) => {
  const h = await harness(t, () => binary('document', 'application/pdf'), fallback, passwords);
  await writeFile(path.join(h.input, input), 'document');
  await writeFile(path.join(h.input, 'other.pdf'), 'other');
  const results = await Promise.all([
    h.call('secure_pdf', { ...task, passwordRef: 'INCOMING' }),
    h.call('secure_pdf', { ...task, action: 'protect', input: 'other.pdf', output: 'protected.pdf',
      passwordRef: 'DELIVERY', quoteId: randomUUID(), idempotencyKey: randomUUID() }),
  ]);
  for (const result of results) assert.doesNotMatch(JSON.stringify(ok(result)), /secret|INCOMING|DELIVERY/);
  const uploads = h.requests.filter((r) => r.body instanceof FormData);
  assert.equal(uploads.length, 2);
  for (const [action, expected] of [['unlock', incoming], ['protect', delivery]]) {
    const r = uploads.find((request) => request.url.pathname.endsWith('/' + action));
    assert.deepEqual(r.body.getAll('password'), [expected]);
    assert.equal(r.body.has('passwordRef'), false);
    assert.doesNotMatch(r.url.href, /secret|INCOMING|DELIVERY/);
  }
  ok(await h.call('secure_pdf', { ...task, output: 'default.pdf', quoteId: randomUUID(), idempotencyKey: randomUUID() }));
  assert.deepEqual(h.requests.at(-1).body.getAll('password'), [fallback]);
  assert.doesNotMatch(JSON.stringify(await h.client.listTools()), /INCOMING|DELIVERY|opening secret|delivery secret/);
});

test('protected and generated artifacts use a named secret without a default or a retained reference', async (t) => {
  const h = await harness(t, () => json({ name: 'Report', password: delivery, passwordRef: 'DELIVERY',
    requestSnapshot: { password: delivery } }), undefined, passwords);
  await writeFile(path.join(h.input, input), 'document');
  for (const kind of ['pdf_protect', 'pdf_html']) {
    const result = ok(await h.call('save_artifact', { ...artifact, kind, passwordRef: 'DELIVERY' }));
    assert.deepEqual(result.artifact, { name: 'Report' });
    const { body } = h.requests.at(-1);
    assert.deepEqual(body.getAll('password'), [delivery]);
    assert.equal(body.has('passwordRef'), false);
    assert.equal(body.getAll('file').length, 1);
  }
});

test('a configured default does not turn on optional encryption', async (t) => {
  const h = await harness(t, () => binary('document', 'application/pdf'), fallback, passwords);
  ok(await h.call('create_pdf', create));
  assert.equal(Object.hasOwn(JSON.parse(h.requests.at(-1).body), 'password'), false);
});

test('missing or invalid references never fall back or send a request', async (t) => {
  const h = await harness(t, () => assert.fail('Unexpected request'), fallback, passwords);
  for (const passwordRef of ['UNKNOWN', 'IMAZEO_API_KEY']) {
    for (const [name, args] of [
      ['secure_pdf', { ...task, passwordRef }],
      ['create_pdf', { ...create, layout: { passwordRef } }],
      ['save_artifact', { ...artifact, passwordRef }],
    ]) {
      const result = error(await h.call(name, args), 'PDF_PASSWORD_REQUIRED');
      assert.ok(!JSON.stringify(result).includes(passwordRef));
    }
  }
  const passwordRef = 'DELIVERY';
  for (const [name, args] of [
    ...['', 'lower', '1BAD', 'A'.repeat(65), 'A.B'].map((ref) => ['secure_pdf', { ...task, passwordRef: ref }]),
    ['secure_pdf', { ...task, password: delivery }],
    ['create_pdf', { ...create, layout: { passwordRef, usePassword: false } }],
    ['save_artifact', { ...artifact, passwordRef, usePassword: false }],
    ['save_artifact', { ...artifact, passwordRef, kind: 'pdf_unlock' }],
  ]) error(await h.call(name, args), 'INVALID_INPUT');
  await writeFile(path.join(h.input, input), 'document');
  error(await h.call('save_artifact', { ...artifact, requestSnapshot: { layout: { passwordRef } } }), 'INVALID_INPUT');
  assert.equal(h.requests.length, 0);
});
