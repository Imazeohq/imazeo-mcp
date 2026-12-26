import { z } from 'zod';
import { passwordRef } from '../passwords.js';
import type { BinaryResult, ProcessingResult } from '@imazeo/sdk';
import type { Register, ToolContext } from '../server.js';
import { saveDocument } from '../documents.js';
import { ToolError } from '../errors.js';
import { imageTypes, documentTypes, pdfPages } from '../files.js';
import {
  barcodeOptions, confirmation, httpUrl, id, output, pathInput, pdfQuery, pdfSelection,
  pagination, processing, qrOptions, rasterFormat, renderPages, renderSelection, transformOptions,
} from '../schemas.js';

const pdf = { '.pdf': documentTypes['.pdf'] };
const codeMime = (format?: string) => format === 'svg' ? 'image/svg+xml' : 'image/png';
const previewTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const codeTypes = { '.png': 'image/png', '.svg': 'image/svg+xml' };
const generated = ['pdf_html', 'pdf_website', 'pdf_image', 'pdf_docx', 'pdf_xlsx', 'pdf_pptx'] as const;
const artifactTypes = {
  pdf_compress: pdf, pdf_flatten: pdf, pdf_repair: pdf, pdf_text: { '.txt': 'text/plain' },
  pdf_images: { '.png': 'image/png' }, pdf_ocr: pdf, pdf_pdfa: pdf, pdf_metadata: pdf,
  pdf_form_fields: pdf, pdf_organize: pdf, pdf_watermark: pdf, pdf_page_numbers: pdf,
  pdf_crop: pdf, pdf_resize: pdf, pdf_split: pdf, pdf_protect: pdf, pdf_unlock: pdf,
  pdf_redact: pdf, pdf_html: pdf, pdf_website: pdf, pdf_image: pdf, pdf_docx: pdf,
  pdf_xlsx: pdf, pdf_pptx: pdf, html_capture: previewTypes,
  qr: codeTypes, barcode: codeTypes, pdf_render: previewTypes,
  pdf_merge: pdf, pdf_extract: pdf, image_transform: imageTypes,
};
function isGeneratedPdf(kind: string): kind is typeof generated[number] {
  return generated.some((value) => value === kind);
}
const previewKind = z.enum(Object.keys(artifactTypes) as (keyof typeof artifactTypes)[]);
const artifactKind = z.enum([...previewKind.options, 'docx_render', 'xlsx_render', 'pptx_render', 'website_capture']);
const mediaSource = z.enum(['original', 'transform', 'artifact']);
const transformTag = z.string().regex(/^"[a-f0-9]{64}"$/i);

function binaryMetadata(result: BinaryResult) {
  const warnings = result.headers['x-code-warnings']?.split(',').map((value) => value.trim());
  return {
    contentType: result.contentType,
    transformationId: result.transformationId,
    cache: result.cache,
    etag: transformTag.safeParse(result.etag).data,
    scan: result.headers['x-code-scan'] === 'exact' ? {
      exact: true,
      warnings: ['dense', 'logo', 'stress-failed'].filter((warning) => warnings?.includes(warning)),
    } : undefined,
  };
}

export async function saveResult(result: ProcessingResult, name: string | undefined, ctx: ToolContext) {
  if ('data' in result) {
    if (!name) throw new ToolError('OUTPUT_REQUIRED', 'Specify an output filename to save this binary result.');
    return {
      ...await ctx.files.save(name, [{ ...result, pageNumber: result.pdfPage }], ctx.signal),
      ...binaryMetadata(result),
    };
  }
  if ('pages' in result && !('pageCount' in result)) {
    if (!name) throw new ToolError('OUTPUT_REQUIRED', 'Specify an output filename to save rendered pages.');
    return ctx.files.save(name, pdfPages(result.pages), ctx.signal);
  }
  if ('pdf' in result || 'parts' in result || 'images' in result) {
    if (!name) throw new ToolError('OUTPUT_REQUIRED', 'Choose an output name for the recovered document.');
    return saveDocument(ctx, name, result);
  }
  if ('pageCount' in result) return { info: result };
  throw new ToolError('INVALID_RESULT', 'Imazeo returned an unexpected processing result.');
}

export function registerMedia(register: Register) {
  register('upload_image',
    'Send a local image to Imazeo and create a private stored original. Uses project storage. Confirm the upload.',
    z.strictObject({ input: pathInput, confirm: confirmation }), 'create',
    async ({ input }, { api, files, signal }) => {
      const [file] = await files.readMany([input], { ...imageTypes, '.svg': 'image/svg+xml' }, signal);
      return { image: await (await api.project()).images.upload(file!, { signal }) };
    });

  register('transform_image',
    'Resize, convert, or edit an owned Imazeo image or public remote image. Sends the request to Imazeo and may spend credits. Remote sources require a remote image.transform quote.',
    z.strictObject({
      source: z.discriminatedUnion('type', [
        z.strictObject({ type: z.literal('original'), imageId: id }),
        z.strictObject({ type: z.literal('url'), url: httpUrl }),
      ]),
      transform: transformOptions.optional(),
      mode: z.enum(['PERSIST', 'CACHE', 'EPHEMERAL']).optional(),
      maxOutputBytes: z.int().min(1).max(64 * 1024 * 1024).optional(),
      output,
      ...processing,
    }), 'create', async ({ source, transform, mode, maxOutputBytes, output, quoteId, idempotencyKey }, ctx) => {
      const format = transform?.format ?? 'webp';
      await ctx.files.prepare(output, 'image/' + format);
      const sourceOptions = source.type === 'original' ? { imageId: source.imageId } : { url: source.url };
      const result = await (await ctx.api.project()).transforms.create(
        { ...sourceOptions, transform, mode, maxOutputBytes }, ctx.signal, { quoteId, idempotencyKey },
      );
      return saveResult(result, output, ctx);
    });

  register('generate_qr',
    'Send text or a URL to Imazeo for static QR generation. May spend credits. Saves PNG or SVG locally.',
    z.strictObject({ options: qrOptions, output, ...processing }), 'create',
    async ({ options, output, quoteId, idempotencyKey }, ctx) => {
      await ctx.files.prepare(output, codeMime(options.format));
      const result = await (await ctx.api.project()).qr.generate(options, ctx.signal, { quoteId, idempotencyKey });
      return saveResult(result, output, ctx);
    });

  register('generate_barcode',
    'Send a barcode payload to Imazeo and generate a static barcode. May spend credits. Saves PNG or SVG locally.',
    z.strictObject({ options: barcodeOptions, output, ...processing }), 'create',
    async ({ options, output, quoteId, idempotencyKey }, ctx) => {
      await ctx.files.prepare(output, codeMime(options.format));
      const result = await (await ctx.api.project()).barcodes.generate(options, ctx.signal, { quoteId, idempotencyKey });
      return saveResult(result, output, ctx);
    });

  register('inspect_pdf',
    'Upload a local PDF to Imazeo to get its page count and dimensions. May spend credits.',
    z.strictObject({ input: pathInput, ...processing }), 'create',
    async ({ input, quoteId, idempotencyKey }, { api, files, signal }) => {
      const [file] = await files.readMany([input], pdf, signal);
      return { info: await (await api.project()).pdf.info(file!, { quoteId, idempotencyKey, signal }) };
    });

  register('render_pdf',
    'Upload a local PDF to Imazeo to render up to 10 selected pages as images. May spend credits. Multiple pages use a -pN filename suffix.',
    z.strictObject({
      input: pathInput, output, selection: renderSelection.optional(),
      format: rasterFormat.optional(), scale: z.number().min(0.5).max(2).optional(),
      quality: z.int().min(1).max(100).optional(), ...processing,
    }), 'create',
    async ({ input, output, selection, format, scale, quality, quoteId, idempotencyKey }, ctx) => {
      const all = selection?.mode === 'all';
      const pages = all ? Array.from({ length: 10 }, (_, i) => i + 1) : renderPages(selection);
      if (pages.length > 10) throw new ToolError('INVALID_SELECTION', 'Select up to 10 pages per render.');
      const mime = 'image/' + (format ?? 'png');
      // With all, either a single file or numbered pages may come back after billing.
      if (all) await ctx.files.prepare(output, mime);
      await ctx.files.prepare(output, mime, pages.length === 1 ? undefined : pages);
      const [file] = await ctx.files.readMany([input], pdf, ctx.signal);
      const result = await (await ctx.api.project()).pdf.render(file!, {
        ...(all ? { all: true } : pdfQuery(selection)), format, scale, quality, quoteId, idempotencyKey, signal: ctx.signal,
      });
      return ctx.files.save(output, 'data' in result
        ? [{ ...result, pageNumber: result.pdfPage }]
        : pdfPages(result.pages), ctx.signal);
    });

  register('merge_pdfs',
    'Upload two to ten local PDFs to Imazeo and merge them in the supplied order. May spend credits. Saves a PDF locally.',
    z.strictObject({ inputs: z.array(pathInput).min(2).max(10), output, ...processing }), 'create',
    async ({ inputs, output, quoteId, idempotencyKey }, ctx) => {
      await ctx.files.prepare(output, 'application/pdf');
      const files = await ctx.files.readMany(inputs, pdf, ctx.signal);
      const result = await (await ctx.api.project()).pdf.merge(files, { quoteId, idempotencyKey, signal: ctx.signal });
      return saveResult(result, output, ctx);
    });

  register('extract_pdf_pages',
    'Upload a local PDF to Imazeo to extract specified pages. May spend credits. Saves a PDF locally.',
    z.strictObject({ input: pathInput, output, selection: pdfSelection, ...processing }), 'create',
    async ({ input, output, selection, quoteId, idempotencyKey }, ctx) => {
      await ctx.files.prepare(output, 'application/pdf');
      const [file] = await ctx.files.readMany([input], pdf, ctx.signal);
      const result = await (await ctx.api.project()).pdf.extract(file!, {
        ...pdfQuery(selection), quoteId, idempotencyKey, signal: ctx.signal,
      });
      return saveResult(result, output, ctx);
    });

  register('download_output',
    'Download a private original, retained transformation, saved artifact, or completed conversion from Imazeo to a new local file. Project bandwidth limits can apply.',
    z.strictObject({
      source: z.enum(['original', 'transform', 'artifact', 'conversion']),
      id, output,
      ifNoneMatch: transformTag.optional().describe('Quoted etag from a previous transform download. If unchanged, no file is written.'),
    }).refine(({ source, ifNoneMatch }) => source === 'transform' || ifNoneMatch === undefined,
      'Only transform downloads accept ifNoneMatch.'), 'download',
    async ({ source, id, output, ifNoneMatch }, ctx) => {
      await ctx.files.prepare(output);
      const sdk = await ctx.api.project();
      const downloads = {
        original: async () => {
          const result = await sdk.images.download(id, ctx.signal);
          if (result.contentType === 'application/octet-stream' && result.format === 'svg') {
            return { ...result, contentType: 'image/svg+xml' };
          }
          return result;
        },
        transform: () => sdk.transforms.download(id, { signal: ctx.signal, ifNoneMatch }),
        artifact: () => sdk.artifacts.download(id),
        conversion: () => sdk.conversions.download(id),
      };
      const result = await downloads[source]();
      if (result.notModified) return { notModified: true, etag: ifNoneMatch, files: [] };
      return saveResult(result, output, ctx);
    });

  register('list_originals',
    'List originals uploaded to the key’s project. Use an image ID in transform_image or download_output.',
    z.strictObject({
      page: z.int().min(1).optional(), limit: z.int().min(1).max(100).optional(),
      q: z.string().min(1).max(100).optional(),
    }), 'read', async (query, { api, signal }) => (await api.project()).images.list(query, signal));

  register('list_transformations',
    'List retained image transformations with project metadata and pagination.',
    z.strictObject(pagination), 'read',
    async (query, { api, signal }) => (await api.project()).transforms.list(query, signal));

  register('list_artifacts',
    'List private saved artifacts by name prefix or artifact kind.',
    z.strictObject({ ...pagination, q: z.string().max(100).optional(), kind: artifactKind.optional() }), 'read',
    async (query, { api }) => {
      const { items, ...page } = await (await api.project()).artifacts.list(query);
      return { ...page, items: items.map(({ requestSnapshot: _snapshot, ...artifact }) => artifact) };
    });

  register('get_media',
    'Read project metadata for an original image, retained transformation, or saved artifact.',
    z.strictObject({ source: mediaSource, id }), 'read',
    async ({ source, id }, { api, signal }) => {
      const sdk = await api.project();
      if (source === 'original') return { image: await sdk.images.get(id, signal) };
      if (source === 'transform') return { transform: await sdk.transforms.get(id, signal) };
      const { requestSnapshot: _snapshot, ...artifact } = await sdk.artifacts.get(id);
      return { artifact };
    });

  register('delete_media',
    'Delete an original image, retained transformation, or saved artifact from the configured project. Confirm the source and record ID before deleting.',
    z.strictObject({ source: mediaSource, id, confirm: confirmation }), 'destructive',
    async ({ source, id }, { api, signal }) => {
      const sdk = await api.project();
      if (source === 'original') return sdk.images.delete(id, signal);
      if (source === 'transform') return sdk.transforms.delete(id, signal);
      return sdk.artifacts.delete(id);
    });

  register('list_outputs',
    'List private outputs and originals associated with the key’s project. Use each item’s downloadSource and ID to download it.',
    z.strictObject({
      page: z.int().min(1).optional(), limit: z.int().min(1).max(100).optional(),
      q: z.string().min(1).max(100).optional(),
      type: z.enum(['all', 'original', 'transform', 'qr', 'barcode', 'pdf', 'docx', 'xlsx', 'pptx', 'website']).optional(),
      scope: z.enum(['all', 'generated']).optional(),
    }), 'read', async (query, { api }) => {
      const { items, ...page } = await (await api.project()).outputs.list(query);
      return {
        ...page,
        items: items.map(({ meta: _meta, ...item }) => ({
          ...item,
          downloadSource: item.kind === 'original' || item.kind === 'transform' ? item.kind : 'artifact',
        })),
      };
    });

  register('save_artifact',
    'Upload a locally generated preview and optional generation settings to Imazeo as a private project artifact. Uses project storage. Confirm the upload.',
    z.strictObject({
      input: pathInput, name: z.string().trim().min(1).max(120),
      kind: previewKind,
      passwordRef,
      usePassword: z.boolean().optional().describe('Set true to validate encrypted generated PDFs with the default password. A passwordRef selects a named password. pdf_protect always requires a password.'),
      sourceImageId: id.optional(), confirm: confirmation,
      requestSnapshot: z.record(z.string(), z.unknown())
        .refine((value) => Buffer.byteLength(JSON.stringify(value)) <= 65_536, 'Generation settings exceed the multipart field limit.')
        .optional().describe('Generation settings to retain for re-running the preview. Include only fields for the selected artifact kind.'),
    }), 'create',
    async ({ input, name, kind, sourceImageId, requestSnapshot, usePassword, passwordRef }, { api, files, signal }) => {
      if (passwordRef !== undefined && usePassword === false) {
        throw new ToolError('INVALID_INPUT', 'Remove usePassword: false when selecting a password reference.');
      }
      const generatedPdf = isGeneratedPdf(kind);
      const needsPassword = kind === 'pdf_protect' || usePassword || passwordRef !== undefined;
      if (needsPassword && kind !== 'pdf_protect' && !generatedPdf) {
        throw new ToolError('INVALID_INPUT', 'Only protected or generated PDFs accept a password.');
      }
      const password = needsPassword ? api.password(passwordRef) : undefined;
      const [file] = await files.readMany([input], artifactTypes[kind], signal);
      if (!file?.contentType) {
        throw new ToolError('INVALID_FILE_TYPE', 'The preview must have a supported media extension.');
      }
      if (requestSnapshot && /"(?:password|passwordRef|apiKey|authorization)"\s*:/i.test(JSON.stringify(requestSnapshot))) {
        throw new ToolError('INVALID_INPUT', 'Exclude credentials and passwords from saved settings.');
      }
      const settings = { displayName: name, contentType: file.contentType, sourceImageId, requestSnapshot };
      const inputOptions = kind === 'pdf_protect'
        ? { ...settings, kind, password: password! }
        : generatedPdf
          ? { ...settings, kind, password }
          : { ...settings, kind };
      const { requestSnapshot: _snapshot, ...metadata } = await (await api.project()).artifacts.save(file, inputOptions);
      return { artifact: metadata };
    });
}
