import path from 'node:path';
import { z } from 'zod';
import { ToolError } from './errors.js';
import type { ToolContext } from './server.js';

export function appendUpload(form: FormData, file: { data: Uint8Array; filename?: string; contentType?: string }, field = 'file') {
  form.append(field, new Blob([new Uint8Array(file.data)], { type: file.contentType }), file.filename);
}

export function sibling(name: string, suffix: string, extension?: string) {
  const parsed = path.parse(name);
  return parsed.name + '-' + suffix + (extension ?? parsed.ext);
}

function invalid(): never {
  throw new ToolError('INVALID_RESULT', 'Unexpected document result from Imazeo.');
}

function decode(encoded: string) {
  if (!encoded.length || encoded.length % 4 || !/^[a-z0-9+/]+={0,2}$/i.test(encoded)) invalid();
  return Buffer.from(encoded, 'base64');
}

const positive = z.int().positive();
const payload = z.union([
  z.object({ pdf: z.string(), firstPage: z.string().nullish(), pageCount: positive, previewPageNumber: positive.optional() }),
  z.object({ parts: z.array(z.object({ pdf: z.string(), start: positive, end: positive })).min(1).max(100) }),
  z.object({ images: z.array(z.object({ png: z.string(), page: positive, width: positive, height: positive })).min(1).max(64) }),
  z.object({ thumbnails: z.array(z.string().nullable()).min(1).max(100), maxPages: positive }),
  z.object({ png: z.string(), pageNumber: positive, pageCount: positive }),
]);

// Use sequence numbers for images and parts. Multiple outputs may share a source page.
export async function saveDocument(ctx: ToolContext, name: string, value: unknown) {
  const parsed = payload.safeParse(value);
  if (!parsed.success) invalid();
  const data = parsed.data;
  const png = 'image/png';
  const pdf = 'application/pdf';
  const save = (items: Parameters<typeof ctx.files.save>[1]) => ctx.files.save(name, items, ctx.signal);
  if ('pdf' in data) {
    const previewPageNumber = data.previewPageNumber ?? 1;
    return {
      ...await save([
        { filename: name, data: decode(data.pdf), contentType: pdf },
        ...(data.firstPage ? [{
          filename: sibling(name, 'preview', '.png'), data: decode(data.firstPage),
          pageNumber: previewPageNumber, contentType: png,
        }] : []),
      ]),
      pageCount: data.pageCount, previewAvailable: Boolean(data.firstPage),
    };
  }
  if ('parts' in data) {
    return save(data.parts.map((part, i) => ({
      filename: sibling(name, 'part' + (i + 1)), contentType: pdf,
      data: decode(part.pdf), start: part.start, end: part.end,
    })));
  }
  if ('images' in data) {
    return save(data.images.map((image, i) => ({
      filename: sibling(name, 'image' + (i + 1)), contentType: png, data: decode(image.png),
      pageNumber: image.page, width: image.width, height: image.height,
    })));
  }
  if ('thumbnails' in data) {
    const missingPages: number[] = [];
    const thumbnails = data.thumbnails.flatMap((item, i) => {
      if (item === null) {
        missingPages.push(i + 1);
        return [];
      }
      return [{ filename: sibling(name, 'p' + (i + 1)), data: decode(item), contentType: png, pageNumber: i + 1 }];
    });
    return {
      ...(thumbnails.length ? await save(thumbnails) : { files: [], complete: true }),
      missingPages, maxPages: data.maxPages,
    };
  }
  return { ...await save([{ data: decode(data.png), contentType: png, pageNumber: data.pageNumber }]), pageCount: data.pageCount };
}

export async function prepareDocument(ctx: ToolContext, output: string, preview?: boolean) {
  await ctx.files.prepare(output, 'application/pdf');
  if (preview) await ctx.files.prepare(sibling(output, 'preview', '.png'), 'image/png');
}

export async function processDocument(
  ctx: ToolContext, output: string, route: string, body: object, query: object,
  request: { quoteId: string; idempotencyKey: string },
) {
  const result = await ctx.api.post(route, body, query, request);
  if (result.binary) return ctx.files.save(output, [result.binary], ctx.signal);
  return saveDocument(ctx, output, result.json);
}
