import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile } from 'node:fs/promises';
import contract from './contract.json' with { type: 'json' };
import { binary, error, harness, idempotencyKey, jobId as id, json, ok, processing, projectId, quoteId } from './helpers.mjs';

const input = 'source.pdf';
const url = 'https://imazeo.com/';
const html = '<h1>Project overview</h1>';
const confirm = true;
const secret = 'private-document-secret';
const encoded = Buffer.from('document bytes').toString('base64');
const box = { left: 10, right: 900, top: 20, bottom: 800 };
const png = 'image/png';
const pdf = 'application/pdf';
const preview = { pdf: encoded, firstPage: encoded, pageCount: 2 };

function verifyRequest(r) {
  const route = r.method + ' ' + r.url.pathname.replace(projectId, '{projectId}').replace(id, '{id}');
  const rule = contract.routes[route];
  assert.ok(rule, route);
  for (const field of r.url.searchParams.keys()) assert.ok(rule.query?.includes(field), route + ' query ' + field);
  for (const header of rule.headers ?? []) assert.ok(r.headers.get(header), route + ' header ' + header);
  if (rule.body) {
    const form = rule.type === 'multipart/form-data';
    assert.equal(r.body instanceof FormData, form, route);
    const fields = form ? [...r.body.keys()] : Object.keys(JSON.parse(r.body));
    for (const name of fields) assert.ok(rule.body.includes(name), route + ' body ' + name);
    for (const name of rule.required ?? []) assert.ok(fields.includes(name), route + ' missing ' + name);
    if (form && !/\/(merge|organize)$/.test(route)) assert.equal(r.body.getAll('file').length, 1, route);
  }
  return route;
}

test('the installed Imazeo SDK matches the reviewed project-key contract', () => {
  execFileSync(process.execPath, ['scripts/contract.mjs', 'node_modules/@imazeo/sdk/openapi/backend.json'], {
    cwd: new URL('../', import.meta.url),
  });
});

test('exercise every project-key route through the MCP client and check wire fields', async (t) => {
  let response;
  const h = await harness(t, () => response, secret);
  const { tools } = await h.client.listTools();
  const schema = (name) => tools.find((tool) => tool.name === 'imazeo_' + name).inputSchema.properties;
  assert.deepEqual(schema('quote_credits').kind.enum.sort(), contract.quotes);
  assert.deepEqual(schema('save_artifact').kind.enum.sort(), contract.routes['POST /v1/projects/{projectId}/tools/artifacts'].kinds);
  assert.deepEqual(schema('get_operation').lookup.oneOf[1].properties.kind.enum.sort(), contract.lookup);
  for (const file of [input, 'second.pdf', 'mark.png', 'doc.docx', 'doc.xlsx', 'doc.pptx']) {
    await writeFile(path.join(h.input, file), file);
  }

  const visited = new Set();
  let index = 0;
  const filename = (extension) => 'result' + ++index + '.' + extension;
  async function call(tool, args, fixture = json({ id })) {
    response = fixture;
    const before = h.requests.length;
    const result = ok(await h.call(tool, args));
    assert.ok(h.requests.length > before, tool);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(secret + '|' + encoded));
    for (const r of h.requests.slice(before)) visited.add(verifyRequest(r));
    if (args.quoteId) {
      assert.equal(h.requests.at(-1).headers.get('x-quote-id'), quoteId);
      assert.equal(h.requests.at(-1).headers.get('idempotency-key'), idempotencyKey);
    }
    return result;
  }
  for (const detail of ['identity', 'conversions', 'dynamic_qr', 'outputs']) {
    await call('project_capabilities', { detail });
  }
  await call('quote_credits', { kind: 'image.to-pdf', units: 1, remote: true });
  await call('get_operation', { lookup: { by: 'id', id } });
  await call('get_operation', { lookup: { by: 'key', kind: 'pdf.ocr', idempotencyKey } });
  await call('get_operation_result', { id, output: 'recovered.pdf' }, json(preview));
  for (const name of ['originals', 'transformations', 'artifacts', 'outputs', 'dynamic_qr']) {
    await call('list_' + name, { page: 1, limit: 10 }, json([]));
  }
  await call('upload_image', { input: 'mark.png', confirm });
  await call('save_artifact', { input, kind: 'pdf_protect', name: 'Private', confirm });
  const artifact = h.requests.at(-1);
  assert.equal(artifact.body.get('password'), secret);
  assert.equal(artifact.headers.get('x-upload-length'), String(input.length));
  for (const source of ['original', 'transform', 'artifact', 'conversion']) {
    await call('download_output', { source, id, output: filename('png') }, binary('img', png));
    if (source === 'conversion') continue;
    await call('get_media', { source, id });
    await call('delete_media', { source, id, confirm });
  }
  await call('transform_image', { source: { type: 'original', imageId: id }, transform: { format: 'png' },
    output: filename('png'), ...processing }, binary('img', png));
  for (const kind of ['qr', 'barcode']) {
    await call('generate_' + kind, { options: kind === 'qr' ? { content: url } : { type: 'code128', content: '123' },
      output: filename('png'), ...processing }, binary('img', png));
  }
  for (const engine of ['docx', 'xlsx', 'pptx', 'website']) {
    await call('submit_conversion', { source: engine === 'website' ? { engine, url } : { engine, input: 'doc.' + engine }, ...processing });
  }
  await call('list_conversions', { engine: 'xlsx' }, json([]));
  await call('get_conversion', { lookup: { by: 'id', id } });
  await call('get_conversion', { lookup: { by: 'key', idempotencyKey } });
  await call('cancel_conversion', { id, confirm });
  await call('save_conversion', { id, confirm });
  await call('create_dynamic_qr', { name: 'Docs', destination: url, confirm, idempotencyKey });
  await call('get_dynamic_qr', { id });
  await call('update_dynamic_qr', { id, expectedRevision: 1, analyticsEnabled: false, confirm, idempotencyKey });
  await call('get_dynamic_qr_analytics', { id, days: 7 });
  await call('export_dynamic_qr_analytics', { id, output: 'analytics.csv', confirm }, binary('scans', 'text/csv'));

  const task = (ext = 'pdf') => ({ input, output: filename(ext), ...processing });
  const file = () => binary('%PDF-', pdf);
  await call('inspect_pdf', { input, ...processing }, json({ pageCount: 1, pages: [] }));
  await call('render_pdf', task('png'), binary('img', png));
  await call('extract_pdf_pages', { ...task(), selection: { mode: 'pages', pages: [1] } }, file());
  const inputs = [input, 'second.pdf'];
  await call('merge_pdfs', { inputs, output: filename('pdf'), ...processing }, file());
  for (const type of ['metadata', 'form-fields']) await call('read_pdf_source', { input, view: { type }, confirm });
  for (const type of ['crop', 'redact']) {
    await call('read_pdf_source', { input, view: { type, page: 2, output: filename('png') }, confirm },
      json({ png: encoded, pageNumber: 2, pageCount: 3 }));
  }
  const thumbs = await call('read_pdf_source', { input, view: { type: 'thumbnails', output: 'thumb.png' }, confirm },
    json({ thumbnails: [encoded, null, encoded], maxPages: 100 }));
  assert.deepEqual(thumbs.files.map((f) => f.name), ['thumb-p1.png', 'thumb-p3.png']);
  assert.deepEqual(thumbs.missingPages, [2]);
  for (const options of [{ action: 'compress', level: 'balanced' }, { action: 'repair' }, { action: 'flatten', target: 'forms' },
    { action: 'ocr', language: 'fra', ranges: '1,3-4' }, { action: 'pdfa', part: 2 }]) {
    await call('process_pdf', { ...task(), options }, file());
  }
  for (const edit of [
    { action: 'metadata', fields: { title: 'Internal', author: '' } },
    { action: 'form-fields', values: [{ name: 'accept', value: false }] },
    { action: 'crop', box }, { action: 'redact', boxes: [{ page: 1, ...box }] },
    { action: 'resize', size: { pageSize: 'custom', widthMm: 100.25, heightMm: 205 } },
    { action: 'page-numbers', startNumber: 2 },
    { action: 'watermark', watermark: { type: 'text', text: 'Internal' } },
    { action: 'watermark', watermark: { type: 'image', image: 'mark.png' } },
  ]) {
    await call('edit_pdf', { ...task(), edit }, file());
    const { body, url } = h.requests.at(-1);
    assert.ok(!url.search.includes('Internal'));
    if (edit.fields) assert.equal(body.get('author'), '');
    if (edit.values) assert.deepEqual(JSON.parse(body.get('values')), edit.values);
    if (edit.boxes) assert.deepEqual(JSON.parse(body.get('boxes')), edit.boxes);
    if (edit.watermark?.image) assert.equal(body.get('image').name, 'mark.png');
  }
  for (const action of ['protect', 'unlock']) {
    await call('secure_pdf', { ...task(), action }, file());
    assert.equal(h.requests.at(-1).body.get('password'), secret);
  }
  await call('organize_pdf', { inputs, pages: [{ page: 1 }, { page: 3, source: 2, rotation: 90 }],
    output: filename('pdf'), ...processing }, file());
  assert.equal(h.requests.at(-1).url.searchParams.get('layout'), '1:0,2/3:90');
  assert.deepEqual(h.requests.at(-1).body.getAll('file').map((f) => f.name), inputs);
  const split = await call('split_pdf', { ...task(), ranges: '1-2,4' },
    json({ parts: [{ pdf: encoded, start: 1, end: 2 }, { pdf: encoded, start: 4, end: 4 }] }));
  assert.equal(split.files[1].start, 4);
  await call('extract_pdf_content', { ...task('txt'), action: 'text' }, binary('text', 'text/plain; charset=utf-8'));
  const images = await call('extract_pdf_content', { ...task('png'), action: 'images' },
    json({ images: Array.from({ length: 11 }, () => ({ page: 2, png: encoded, width: 4, height: 8 })) }));
  assert.equal(images.files.length, 11);
  assert.match(images.files[10].name, /-image11.png$/);
  await call('capture_html', { html, output: filename('png'), ...processing }, binary('img', png));
  for (const source of [
    { type: 'original', imageId: id }, { type: 'image-url', url },
    { type: 'html', html, css: 'h1{color:navy}' }, { type: 'website', url, capture: { mode: 'fullPage' } },
    { type: 'docx', input: 'doc.docx', options: { renderHeaders: false } },
    { type: 'xlsx', input: 'doc.xlsx', options: { sheet: 2 } }, { type: 'pptx', input: 'doc.pptx' },
  ]) {
    const result = await call('create_pdf', { source, output: filename('pdf'),
      layout: { preview: true, marginTop: 0, usePassword: true }, ...processing }, json(preview));
    const req = h.requests.at(-1);
    const layout = JSON.parse(source.input ? req.body.get('pdf') : req.body);
    assert.equal(layout.password, secret);
    assert.equal(layout.marginTop, 0);
    assert.ok(!req.url.href.includes(secret));
    assert.equal(result.files[1].contentType, png);
    assert.equal(await readFile(path.join(h.output, result.files[0].name), 'utf8'), 'document bytes');
  }
  assert.deepEqual([...visited].sort(), Object.keys(contract.routes));
});

test('invalid document requests stop before any upload or credit use', async (t) => {
  const h = await harness(t, () => assert.fail('No request expected'));
  const task = { input, output: 'result.pdf', ...processing };
  for (const [name, args] of [
    ['read_pdf_source', { input, view: { type: 'metadata' } }],
    ['edit_pdf', { ...task, edit: { action: 'crop', box: { ...box, right: 5 } } }],
    ['split_pdf', { ...task, ranges: '6-3' }],
    ['process_pdf', { ...task, options: { action: 'compress' }, confirm: false }],
    ['create_pdf', { ...processing, source: { type: 'html', html, password: secret }, output: task.output }],
    ['capture_html', { ...processing, html, options: { mode: 'element' }, output: 'out.png' }],
    ['quote_credits', { kind: 'pdf.text', units: 2 }],
  ]) error(await h.call(name, args), 'INVALID_INPUT');
  error(await h.call('secure_pdf', { ...task, action: 'protect' }), 'PDF_PASSWORD_REQUIRED');
  await writeFile(path.join(h.output, 'result-preview.png'), 'keep');
  error(await h.call('create_pdf', { source: { type: 'html', html }, output: task.output,
    layout: { preview: true }, ...processing }), 'OUTPUT_EXISTS');
  assert.equal(h.requests.length, 0);
});

test('document guide inputs run with a quote and produce local previews', async (t) => {
  const guide = await readFile(new URL('../docs/documents.md', import.meta.url), 'utf8');
  const examples = [...guide.matchAll(/^~~~json\r?\n([\s\S]*?)^~~~/gm)].map((match) => JSON.parse(match[1]));
  assert.equal(examples.length, 4);
  const [html, sheet, redact, layout] = examples;
  const h = await harness(t, () => json(preview), undefined, new Map([['DELIVERY', secret]]));
  await writeFile(path.join(h.input, sheet.input), 'spreadsheet');
  await writeFile(path.join(h.input, input), 'report');
  for (const source of [html, sheet]) {
    const result = ok(await h.call('create_pdf', { ...processing, source, output: source.type + '.pdf', layout }));
    const request = h.requests.at(-1);
    verifyRequest(request);
    const settings = JSON.parse(source.input ? request.body.get('pdf') : request.body);
    assert.equal(settings.password, secret);
    assert.equal(Object.hasOwn(settings, 'passwordRef'), false);
    assert.equal(Object.hasOwn(settings, 'usePassword'), false);
    assert.ok(!request.url.href.includes(secret));
    assert.equal(result.files[1].name, source.type + '-preview.png');
  }
  ok(await h.call('edit_pdf', { ...processing, input, edit: redact, output: 'redacted.pdf' }));
});

test('document processing handles malformed data, uncertain outcomes and secret fields safely', async (t) => {
  let next = json({ pdf: encoded, firstPage: 'invalid', pageCount: 1 });
  const h = await harness(t, () => next, secret);
  const task = { input, output: 'test.pdf', ...processing };
  await writeFile(path.join(h.input, input), 'private');
  const processed = error(await h.call('process_pdf', { ...task, options: { action: 'repair', preview: true } }), 'INVALID_RESULT');
  assert.equal(processed.remoteAccepted, true);
  await assert.rejects(readFile(path.join(h.output, task.output)), { code: 'ENOENT' });
  next = Response.json({ error: { code: 'TOOL_FAILED', message: secret } }, { status: 503 });
  const failure = error(await h.call('secure_pdf', { ...task, action: 'unlock' }), 'TOOL_FAILED');
  assert.equal(failure.outcomeUnknown, true);
  assert.ok(!JSON.stringify(failure).includes(secret));
  const count = h.requests.length;
  error(await h.call('save_artifact', { input, name: 'Private', kind: 'pdf_html', confirm,
    requestSnapshot: { layout: { password: secret } } }), 'INVALID_INPUT');
  await writeFile(path.join(h.output, 'test-part2.pdf'), 'original');
  error(await h.call('split_pdf', { ...task, ranges: '2,5' }), 'OUTPUT_EXISTS');
  assert.equal(h.requests.length, count);
});
