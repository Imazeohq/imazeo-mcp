import { z } from 'zod';
import { passwordRef } from '../passwords.js';
import { prepareDocument, saveDocument, savePdf, sibling } from '../documents.js';
import { ToolError } from '../errors.js';
import { documentTypes } from '../files.js';
import { confirmation, output, pathInput, processing } from '../schemas.js';
import type { Register, ToolContext } from '../server.js';
import { registerCreation } from './creation.js';

const pdf = { '.pdf': documentTypes['.pdf'] };
const marks = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const page = z.int().min(1).max(100);
const ranges = z.string().min(1).max(1200).refine((text) => {
  const entries = text.split(',');
  return entries.length <= 100 && entries.every((entry) => {
    const match = /^([1-9]\d{0,2})(?:[ \t]*-[ \t]*([1-9]\d{0,2}))?$/.exec(entry.trim());
    if (!match) return false;
    const end = Number(match[2] ?? match[1]);
    return end >= Number(match[1]) && end <= 100;
  });
}).describe('One-based pages and inclusive ranges, for example 1-3,5.');
const preview = z.boolean().optional().describe('Also request a PNG preview. Uses the PDF basename and -preview.png.');
const input = pathInput;
const task = { input, output, ...processing };
const selection = { ranges: ranges.optional() };
const edge = z.int().min(0).max(1000);
const edges = { left: edge, top: edge, right: edge, bottom: edge };
const ordered = (r: Record<keyof typeof edges, number>) => r.left < r.right && r.top < r.bottom;
const rectangle = z.strictObject(edges).refine(ordered)
  .describe('Edges in thousandths of the displayed page from the top left.');
const dimension = z.number().min(10).max(5080).multipleOf(0.01);
const font = {
  font: z.enum(['helvetica', 'helvetica-bold', 'times-roman', 'times-bold', 'courier', 'courier-bold']).optional(),
  fontSize: z.int().min(6).max(144).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
};
const positions = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'] as const;
const mark = {
  ...selection, preview,
  position: z.enum([...positions, 'middle-left', 'center', 'middle-right']).optional(),
  opacity: z.int().min(1).max(100).optional(),
  rotation: z.int().min(-180).max(180).optional(),
};
const metadata = z.string().max(2048).refine((text) => !/[\p{Cc}\p{Cs}\uFFFE\uFFFF]/u.test(text)).optional();
const fieldText = z.string().max(2048);
const changes = z.array(z.strictObject({
  name: z.string().min(1).max(1024),
  value: z.union([fieldText, z.boolean(), z.null(), z.array(fieldText).max(100)
    .refine((values) => new Set(values).size === values.length)]),
})).min(1).max(150).refine((items) => new Set(items.map((item) => item.name)).size === items.length &&
  Buffer.byteLength(JSON.stringify(items)) <= 65536);

const edit = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('metadata'), preview,
    fields: z.strictObject({ title: metadata, author: metadata, subject: metadata, keywords: metadata })
      .refine((fields) => Object.keys(fields).length > 0).describe('Omit unchanged fields. Empty strings clear values.') }),
  z.strictObject({ action: z.literal('form-fields'), preview, values: changes }),
  z.strictObject({ action: z.literal('crop'), preview, ...selection, box: rectangle }),
  z.strictObject({ action: z.literal('redact'), preview,
    boxes: z.array(z.strictObject({ page, ...edges }).refine(ordered)).min(1).max(50) }),
  z.strictObject({ action: z.literal('resize'), preview, ...selection,
    scaling: z.enum(['fit', 'fill', 'stretch']).optional(),
    size: z.union([
      z.strictObject({ pageSize: z.enum(['A4', 'Letter']), orientation: z.enum(['portrait', 'landscape']).optional() }),
      z.strictObject({ pageSize: z.literal('custom'), widthMm: dimension, heightMm: dimension }),
    ]) }),
  z.strictObject({ action: z.literal('page-numbers'), preview, ...selection, ...font,
    numberFormat: z.enum(['number', 'page', 'page-of-total']).optional(),
    position: z.enum(positions).optional(), startNumber: z.int().min(1).max(999999).optional() }),
  z.strictObject({ action: z.literal('watermark'), ...mark,
    watermark: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('text'), text: z.string().trim().min(1).max(120).regex(/^[^\x00-\x1f\x7f]+$/), ...font }),
      z.strictObject({ type: z.literal('image'), image: pathInput, size: z.int().min(25).max(400).optional() }),
    ]) }),
]);

async function readPdf(ctx: ToolContext, input: string) {
  const [file] = await ctx.files.readMany([input], pdf, ctx.signal);
  return file!;
}

export function registerDocuments(register: Register) {
  register('read_pdf_source',
    'Send a PDF to inspect metadata or form fields, or save PNG thumbnails or a crop/redaction preview. Metadata and fields may contain sensitive document text. Confirm upload. No processing quote.',
    z.strictObject({ input, confirm: confirmation, view: z.discriminatedUnion('type', [
      z.strictObject({ type: z.literal('metadata') }),
      z.strictObject({ type: z.literal('form-fields') }),
      z.strictObject({ type: z.literal('thumbnails'), output }),
      z.strictObject({ type: z.literal('crop'), output, page: page.optional() }),
      z.strictObject({ type: z.literal('redact'), output, page: page.optional() }),
    ]) }), 'create', async ({ input, view }, ctx) => {
      if ('output' in view) await ctx.files.prepare(view.output, 'image/png');
      if (view.type === 'thumbnails') await ctx.files.prepare(sibling(view.output, 'p1'), 'image/png');
      const file = await readPdf(ctx, input);
      const { pdf: documents } = await ctx.api.project();
      const { signal } = ctx;
      switch (view.type) {
        case 'metadata': return { source: await documents.metadataSource(file, { signal }) };
        case 'form-fields': return { source: await documents.formFieldsSource(file, { signal }) };
        case 'thumbnails': return saveDocument(ctx, view.output, await documents.thumbnails(file, { signal }));
        case 'crop': return saveDocument(ctx, view.output, await documents.cropSource(file, { page: view.page, signal }));
        case 'redact': return saveDocument(ctx, view.output, await documents.redactSource(file, { page: view.page, signal }));
      }
    });

  register('edit_pdf',
    'Upload and edit a PDF. Quote pdf.<action> for one unit. Coordinates use 0–1000 from top left. Crop changes visibility. Use redact for sensitive content. Confirm processing and any watermark upload.',
    z.strictObject({ ...task, edit }), 'create', async ({ input, output, edit, ...request }, ctx) => {
      await prepareDocument(ctx, output, edit.preview);
      const image = edit.action === 'watermark' && edit.watermark.type === 'image' ? edit.watermark.image : undefined;
      const [file, logo] = await ctx.files.readMany(image ? [input, image] : [input], image ? [pdf, marks] : pdf, ctx.signal);
      const { pdf: documents } = await ctx.api.project();
      const options = { ...request, signal: ctx.signal, preview: edit.preview };
      switch (edit.action) {
        case 'metadata':
          return savePdf(ctx, output, await documents.metadata(file!, { ...options, ...edit.fields }));
        case 'form-fields':
          return savePdf(ctx, output, await documents.formFields(file!, { ...options, values: edit.values }));
        case 'crop':
          return savePdf(ctx, output, await documents.crop(file!, { ...options, cropBox: edit.box, ranges: edit.ranges }));
        case 'redact':
          return savePdf(ctx, output, await documents.redact(file!, { ...options, boxes: edit.boxes }));
        case 'resize':
          return savePdf(ctx, output, await documents.resize(file!, {
            ...options, ...edit.size, scaling: edit.scaling, ranges: edit.ranges,
          }));
        case 'page-numbers':
          return savePdf(ctx, output, await documents.pageNumbers(file!, { ...options, ...edit }));
        case 'watermark': {
          const mark = edit.watermark.type === 'image' ? { ...edit.watermark, image: logo! } : edit.watermark;
          return savePdf(ctx, output, await documents.watermark(file!, {
            ...options, ...mark, opacity: edit.opacity, rotation: edit.rotation, position: edit.position, ranges: edit.ranges,
          }));
        }
      }
    });

  register('process_pdf',
    'Upload a PDF for compression, flattening, repair, OCR or PDF/A. Quote one unit of pdf.<action> and confirm processing.',
    z.strictObject({ ...task, options: z.discriminatedUnion('action', [
      z.strictObject({ action: z.literal('compress'), level: z.enum(['lossless', 'balanced', 'strong']).optional() }),
      z.strictObject({ action: z.literal('flatten'), preview, target: z.enum(['both', 'forms', 'annotations']).optional() }),
      z.strictObject({ action: z.literal('repair'), preview }),
      z.strictObject({ action: z.literal('ocr'), preview, ...selection, language: z.enum(['eng', 'spa', 'fra']).optional(),
        recognitionQuality: z.enum(['standard', 'high']).optional() }),
      z.strictObject({ action: z.literal('pdfa'), preview, part: z.literal([1, 2, 3]).optional() }),
    ]) }), 'create', async ({ input, output, options, ...request }, ctx) => {
      await prepareDocument(ctx, output, 'preview' in options && options.preview);
      const file = await readPdf(ctx, input);
      const { pdf: documents } = await ctx.api.project();
      const result = await documents[options.action](file, { ...options, ...request, signal: ctx.signal });
      return savePdf(ctx, output, result);
    });

  register('secure_pdf',
    'Protect a PDF with a new password or unlock it with its current password. Restricted PDFs require the owner password. Select passwordRef or omit it for IMAZEO_PDF_PASSWORD. Confirm sending the password and document to Imazeo. Quote pdf.protect or pdf.unlock.',
    z.strictObject({ ...task, action: z.enum(['protect', 'unlock']), passwordRef }), 'create',
    async ({ input, output, action, passwordRef, ...request }, ctx) => {
      const password = ctx.api.password(passwordRef);
      await prepareDocument(ctx, output);
      const file = await readPdf(ctx, input);
      const { pdf: documents } = await ctx.api.project();
      return savePdf(ctx, output, await documents[action](file, { ...request, signal: ctx.signal, password }));
    });

  register('extract_pdf_content',
    'Upload a PDF to extract UTF-8 text (.txt) or embedded PNG images (-imageN.png). Quote pdf.text or pdf.images and confirm processing.',
    z.strictObject({ ...task, action: z.enum(['text', 'images']), ...selection }), 'create',
    async ({ input, output, action, ranges, ...request }, ctx) => {
      await ctx.files.prepare(output, action === 'text' ? 'text/plain' : 'image/png');
      if (action === 'images') await ctx.files.prepare(sibling(output, 'image1'), 'image/png');
      const file = await readPdf(ctx, input);
      const { pdf: documents } = await ctx.api.project();
      const options = { ...request, signal: ctx.signal, ranges };
      if (action === 'images') return saveDocument(ctx, output, await documents.images(file, options));
      return savePdf(ctx, output, await documents.text(file, options));
    });

  register('split_pdf',
    'Upload and split a PDF into numbered -partN.pdf files. Omit ranges for one PDF per page. Quote pdf.split and confirm processing.',
    z.strictObject({ ...task, ...selection }), 'create', async ({ input, output, ranges, ...request }, ctx) => {
      await prepareDocument(ctx, output);
      const expectedParts = ranges?.split(',').length ?? 1;
      for (let part = 1; part <= expectedParts; part++) {
        await ctx.files.prepare(sibling(output, 'part' + part), 'application/pdf');
      }
      const file = await readPdf(ctx, input);
      const { pdf: documents } = await ctx.api.project();
      const selection = ranges ? { splitMode: 'ranges' as const, ranges } : { splitMode: 'pages' as const };
      return saveDocument(ctx, output, await documents.split(file, { ...request, signal: ctx.signal, ...selection }));
    });

  register('organize_pdf',
    'Upload one to ten PDFs in order. Build the output page list using one-based source and page numbers and clockwise rotation. Quote pdf.organize and confirm processing.',
    z.strictObject({
      inputs: z.array(input).min(1).max(10), output, ...processing,
      pages: z.array(z.strictObject({ source: z.int().min(1).max(10).optional(), page, rotation: z.literal([0, 90, 180, 270]).optional() })).min(1).max(100),
    }), 'create', async ({ inputs, output, pages, ...request }, ctx) => {
      const sources = new Set([1, ...pages.map((item) => item.source ?? 1)]);
      if (sources.size !== inputs.length || Math.max(...sources) !== inputs.length) {
        throw new ToolError('INVALID_INPUT', 'Reference every supplemental PDF in the page list.');
      }
      await prepareDocument(ctx, output);
      const files = await ctx.files.readMany(inputs, pdf, ctx.signal);
      const { pdf: documents } = await ctx.api.project();
      const layout = pages.map(({ source = 1, page, rotation = 0 }) => ({ source, page, rotation }));
      return savePdf(ctx, output, await documents.organize(files, { ...request, signal: ctx.signal, layout }));
    });
  registerCreation(register);
}
