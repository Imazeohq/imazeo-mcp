import { z } from 'zod';
import { passwordRef } from '../passwords.js';
import { prepareDocument, savePdf } from '../documents.js';
import { documentTypes } from '../files.js';
import {
  docxOptions, xlsxOptions, pptxOptions, websiteOptions, validCapture, validSheet,
  pathInput, output, processing, httpUrl, id, imagePdfTransform,
} from '../schemas.js';
import type { Register } from '../server.js';

const margin = z.number().min(0).max(50).optional();
const layout = z.strictObject({
  paperSize: z.enum(['A4', 'Letter', 'Legal', 'A3', 'A5']).optional(),
  orientation: z.enum(['portrait', 'landscape']).optional(),
  marginTop: margin, marginBottom: margin, marginLeft: margin, marginRight: margin,
  preview: z.boolean().optional(),
  passwordRef,
  usePassword: z.boolean().optional().describe('Set true to encrypt with the default secret. A passwordRef also enables encryption.'),
}).refine((value) => value.passwordRef === undefined || value.usePassword !== false)
  .describe('PDF output settings. Margins are in millimeters. Preview requests a separate -preview.png.');
const markup = z.string().max(262144).refine((text) => !text.includes('\0'));
const html = {
  html: markup.refine((text) => Boolean(text.trim())).describe('Self-contained HTML. Use inline CSS and embedded data images.'),
  css: markup.optional(),
};
function withinLimit({ html, css = '' }: { html: string; css?: string }) {
  return Buffer.byteLength(html) + Buffer.byteLength(css) <= 262144;
}

const capture = websiteOptions.omit({ format: true, quality: true }).refine(validCapture);
const print = {
  printBackground: z.boolean().optional(), cssMedia: z.enum(['print', 'screen']).optional(),
  scale: z.number().min(0.5).max(2).optional(),
  capture: capture.optional().describe('Use capture settings for a screenshot-based PDF. Omit for paginated printing.'),
};
const captureDefaults: z.output<typeof capture> = {
  mode: 'viewport', width: 1440, height: 900, scale: 1.5, selector: '',
  clipX: 0, clipY: 0, clipWidth: 800, clipHeight: 600, colorScheme: 'light',
  omitBackground: false, reducedMotion: true, freezeAnimations: true, javascriptEnabled: true,
  blockTrackers: true, autoScroll: true, waitUntil: 'domcontentloaded', waitMs: 250,
};
const image = {
  transform: imagePdfTransform.optional(), maxOutputBytes: z.int().min(1).max(104857600).optional(),
};
const rasterOnly = { quality: true, format: true } as const;
const source = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('html'), ...html, ...print }).refine(withinLimit),
  z.strictObject({ type: z.literal('website'), url: httpUrl, ...print,
    device: z.enum(['desktop', 'tablet', 'mobile']).optional(),
    colorScheme: z.enum(['light', 'dark']).optional(), javascriptEnabled: z.boolean().optional() }),
  z.strictObject({ type: z.literal('original'), imageId: id, ...image }),
  z.strictObject({ type: z.literal('image-url'), url: httpUrl, ...image }),
  z.strictObject({ type: z.literal('docx'), input: pathInput, options: docxOptions.omit(rasterOnly).optional() }),
  z.strictObject({ type: z.literal('xlsx'), input: pathInput, options: xlsxOptions.omit(rasterOnly).refine(validSheet).optional() }),
  z.strictObject({ type: z.literal('pptx'), input: pathInput, options: pptxOptions.omit(rasterOnly).optional() }),
]);

export function registerCreation(register: Register) {
  register('create_pdf',
    'Create a PDF and optional PNG preview. Confirm one credit quote for pdf.html-to-pdf, pdf.website-to-pdf, docx.to-pdf, xlsx.to-pdf, pptx.to-pdf or image.to-pdf. Use remote for image-url. Office inputs are uploaded.',
    z.strictObject({ source, layout: layout.optional(), output, ...processing }), 'create',
    async ({ source, output, layout, ...request }, ctx) => {
      const { usePassword, passwordRef, ...options } = layout ?? {};
      const pdf = usePassword || passwordRef !== undefined
        ? { ...options, password: ctx.api.password(passwordRef) } : options;
      await prepareDocument(ctx, output, pdf.preview);
      if ('input' in source) {
        const extension = ('.' + source.type) as keyof typeof documentTypes;
        const [file] = await ctx.files.readMany([source.input], { [extension]: documentTypes[extension] }, ctx.signal);
        const { pdf: documents } = await ctx.api.project();
        const result = await documents.fromOffice(source.type, file!, {
          ...request, signal: ctx.signal, source: source.options, pdf: Object.keys(pdf).length ? pdf : undefined,
        });
        return savePdf(ctx, output, result);
      }
      const { pdf: documents } = await ctx.api.project();
      const operation = { ...request, signal: ctx.signal };
      if (source.type === 'html' || source.type === 'website') {
        const capture = source.capture && { ...captureDefaults, ...source.capture };
        if (source.type === 'html') {
          const { type: _type, ...html } = source;
          return savePdf(ctx, output, await documents.fromHtml({ ...html, capture, ...pdf }, operation));
        }
        const { type: _type, ...website } = source;
        return savePdf(ctx, output, await documents.fromWebsite({ ...website, capture, ...pdf }, operation));
      }
      const { type: _type, ...image } = source;
      return savePdf(ctx, output, await documents.fromImage({ ...image, ...pdf }, operation));
    });

  register('capture_html',
    'Render self-contained HTML and CSS to a local PNG, JPEG or WebP. Confirm transmission and one html.capture quote. For a public website image use submit_conversion.',
    z.strictObject({
      ...html, output, ...processing,
      options: websiteOptions.omit({ javascriptEnabled: true, blockTrackers: true, autoScroll: true, waitUntil: true, waitMs: true })
        .refine(validCapture).optional(),
    }).refine(withinLimit), 'create', async ({ output, html, css, options, ...request }, ctx) => {
      await ctx.files.prepare(output, 'image/' + (options?.format ?? 'png'));
      const { conversions } = await ctx.api.project();
      const result = await conversions.captureHtml({ html, css, ...options }, { ...request, signal: ctx.signal });
      return ctx.files.save(output, [result], ctx.signal);
    });
}
