import { z } from 'zod';

export const id = z.uuidv4();
export const pathInput = z.string().min(1).max(500)
  .describe('File path relative to IMAZEO_INPUT_DIR. Use forward slashes.');
export const output = z.string().min(1).max(120)
  .describe('New filename, including the media extension, under IMAZEO_OUTPUT_DIR.');
export const confirmation = z.literal(true)
  .describe('Set only after the user authorizes this action and the associated data transfer.');
export const idempotencyKey = id.describe('Caller-generated UUID v4. Retain it for recovery of this exact request.');
export const processing = {
  quoteId: id.describe('Unexpired quote for the same operation, units and remote setting.'),
  idempotencyKey,
  confirm: confirmation,
};
export const quoteKinds = [
  'code.qr', 'code.barcode', 'pdf.info', 'pdf.render', 'pdf.merge', 'pdf.extract',
  'pdf.compress', 'pdf.flatten', 'pdf.repair', 'pdf.text', 'pdf.images', 'pdf.ocr', 'pdf.pdfa',
  'pdf.metadata', 'pdf.form-fields', 'pdf.organize', 'pdf.watermark', 'pdf.page-numbers',
  'pdf.crop', 'pdf.resize', 'pdf.split', 'pdf.protect', 'pdf.unlock', 'pdf.redact',
  'image.transform', 'image.to-pdf', 'docx.render', 'xlsx.render', 'pptx.render', 'website.capture',
  'html.capture', 'pdf.html-to-pdf', 'pdf.website-to-pdf', 'docx.to-pdf', 'xlsx.to-pdf', 'pptx.to-pdf',
] as const;
export const pagination = {
  page: z.int().min(1).optional(),
  limit: z.int().min(1).max(100).optional(),
};
export const httpUrl = z.url({ protocol: /^https?$/ }).max(2048)
  .refine((value) => {
    const url = URL.parse(value);
    return url !== null && !url.username && !url.password;
  }, 'Embedded URL credentials are unsupported.')
  .describe('Public HTTP(S) URL without embedded credentials.');
export const rasterFormat = z.enum(['png', 'jpeg', 'webp']);
const color = z.string().regex(/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i);
const rasterQuality = z.int().min(1).max(100);
const dimension = z.int().min(1).max(10000);
const padding = z.int().min(0).max(10000);
const codeStyle = {
  format: z.enum(['png', 'svg']).optional(),
  foreground: color.optional(),
  background: color.optional(),
  transparent: z.boolean().optional(),
};

const qrContent = z.string().min(1).max(2048).refine((value) => Buffer.byteLength(value) <= 2048);

const qrInput = z.strictObject({
  content: qrContent,
  ...codeStyle,
  size: z.int().min(128).max(1024).optional(),
  margin: z.int().min(0).max(16).optional(),
  errorCorrection: z.enum(['L', 'M', 'Q', 'H']).optional(),
});

const designLabel = (length: number) => z.string().max(length).regex(/^[^\x00-\x1f\x7f<>]*$/);
const designColor = z.string().regex(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/);
const qrDesign = z.strictObject({
  schemaVersion: z.literal(1),
  template: z.enum(['classic', 'rounded', 'dots', 'label']),
  templateVersion: z.literal(1),
  moduleShape: z.enum(['square', 'rounded', 'dots', 'soft', 'classy']).optional(),
  finderOuter: z.enum(['square', 'rounded', 'circle']).optional(),
  finderInner: z.enum(['square', 'rounded', 'dot']).optional(),
  fill: z.enum(['solid', 'linear']).optional(),
  textAlign: z.enum(['left', 'center', 'right']).optional(),
  fontFamily: z.enum(['sans', 'serif', 'mono']).optional(),
  fontWeight: z.enum(['normal', 'bold']).optional(),
  moduleScale: z.int().min(85).max(100).optional(),
  gradientAngle: z.int().min(0).max(180).optional(),
  logoScale: z.int().min(8).max(20).optional(),
  logoPadding: z.int().min(0).max(2).optional(),
  captionSize: z.int().min(8).max(24).optional(),
  finderColor: designColor.optional(),
  finderInnerColor: designColor.optional(),
  gradientColor: designColor.optional(),
  frameColor: designColor.optional(),
  captionColor: designColor.optional(),
  headline: designLabel(60).optional(),
  subtitle: designLabel(100).optional(),
  frame: z.enum(['none', 'line', 'rounded', 'brackets', 'badge']).optional(),
  caption: designLabel(60).optional(),
  logoImageId: id.optional(),
});

export const qrOptions = qrInput.extend({ design: qrDesign.optional() });

export const dynamicQrOptions = qrOptions.extend({
  content: qrContent.optional().describe('Managed redirect URL. MCP resolves it from the project when omitted.'),
}).refine((options) => Object.keys(options).length > 0, 'Specify at least one QR option.')
  .meta({ minProperties: 1 });

export const barcodeOptions = z.strictObject({
  type: z.enum(['code128', 'code39', 'ean13', 'ean8', 'upca', 'itf14']),
  content: z.string().min(1).max(80).describe('Barcode payload as text. Preserve leading zeroes.'),
  ...codeStyle,
  scale: z.int().min(1).max(6).optional(),
  height: z.int().min(4).max(40).optional(),
  includeText: z.boolean().optional(),
  design: qrDesign.pick({
    schemaVersion: true, templateVersion: true, frame: true, frameColor: true,
    caption: true, captionColor: true, captionSize: true, headline: true,
    subtitle: true, textAlign: true, fontFamily: true, fontWeight: true,
  }).extend({
    template: z.enum(['classic', 'label']),
    quietZone: z.int().min(12).max(32).optional(),
    barTextSize: z.int().min(8).max(20).optional(),
    barTextAlign: z.enum(['left', 'center', 'right']).optional(),
    barTextPosition: z.enum(['above', 'below']).optional(),
  }).optional(),
});

const transformFields = z.strictObject({
  width: dimension.optional(),
  height: dimension.optional(),
  fit: z.enum(['cover', 'contain', 'inside', 'fill']).optional(),
  crop: z.strictObject({
    left: z.int().min(0).max(25000000), top: z.int().min(0).max(25000000),
    width: dimension, height: dimension,
  }).optional(),
  format: z.enum(['jpeg', 'png', 'webp', 'avif', 'gif']).optional(),
  quality: rasterQuality.optional(),
  rotate: z.literal([-360, -270, -180, -90, 0, 90, 180, 270, 360]).optional(),
  flip: z.boolean().optional(),
  flop: z.boolean().optional(),
  optimize: z.boolean().optional(),
  stripMetadata: z.literal(true).optional(),
  grayscale: z.boolean().optional(),
  negate: z.boolean().optional(),
  blur: z.number().min(0.3).max(10).optional(),
  sharpen: z.number().min(0.5).max(5).optional(),
  brightness: z.number().min(0).max(3).optional(),
  saturation: z.number().min(0).max(3).optional(),
  hue: z.int().min(-180).max(180).optional(),
  trim: z.union([z.literal(true), z.strictObject({ threshold: rasterQuality })]).optional(),
  extend: z.strictObject({ top: padding, right: padding, bottom: padding, left: padding }).optional(),
  background: color.optional(),
  position: z.enum(['center', 'entropy', 'attention']).optional(),
});
function validFit({ fit, width, height }: z.output<typeof transformFields>) {
  return !fit || fit === 'inside' || Boolean(width && height);
}
export const transformOptions = transformFields.refine(validFit);
export const imagePdfTransform = transformFields.omit({ format: true, quality: true }).refine(validFit);

const pageNumber = z.int().min(1).max(100);
const pages = z.strictObject({
  mode: z.literal('pages'),
  pages: z.array(pageNumber).min(1).max(100)
    .refine((values) => values.join(',').length <= 200, 'Use a range or a page list of at most 200 characters.')
    .refine((values) => new Set(values).size === values.length, 'Page numbers must be unique.'),
});
const range = z.strictObject({
  mode: z.literal('range'),
  start: pageNumber,
  end: pageNumber,
}).refine(({ start, end }) => end >= start, 'Page range end must be at or after its start.');

export const pdfSelection = z.discriminatedUnion('mode', [pages, range]);
export const renderSelection = z.discriminatedUnion('mode', [
  pages, range,
  z.strictObject({ mode: z.literal('all').describe('Render from page 1 up to the service limit of at most 10 pages.') }),
]);

type Selection = z.output<typeof pdfSelection>;

export function pdfQuery(selection?: Selection) {
  if (selection?.mode === 'pages') return { pages: selection.pages.join(',') };
  if (selection?.mode === 'range') return { rangeStart: selection.start, rangeEnd: selection.end };
  return {};
}

export function renderPages(selection?: Selection) {
  if (selection?.mode === 'pages') return selection.pages;
  if (selection?.mode === 'range') {
    return Array.from({ length: selection.end - selection.start + 1 }, (_, i) => i + selection.start);
  }
  return [1];
}

export const conversionEngines = z.enum(['docx', 'xlsx', 'pptx', 'website']);
const conversionStyle = {
  page: z.int().min(1).max(50).optional(),
  scale: z.number().min(0.1).max(6).optional(),
  format: rasterFormat.optional(),
  quality: rasterQuality.optional(),
};


export const docxOptions = z.strictObject({
  ...conversionStyle,
  fitSinglePage: z.boolean().optional(),
  honorWordPageBreaks: z.boolean().optional(),
  renderHeaders: z.boolean().optional(),
  renderFooters: z.boolean().optional(),
  renderFootnotes: z.boolean().optional(),
  renderEndnotes: z.boolean().optional(),
  repairBrokenRelationships: z.boolean().optional(),
  unwrapSdt: z.boolean().optional(),
  collapseMcAlternate: z.boolean().optional(),
  ignoreImageWrap: z.boolean().optional(),
  ignoreTableWrap: z.boolean().optional(),
  applyWordChrome: z.boolean().optional(),
  normalizeTheme: z.boolean().optional(),
  renderChanges: z.boolean().optional(),
});

export const xlsxOptions = z.strictObject({
  ...conversionStyle,
  sheet: z.int().min(1).max(50).optional(),
  renderMode: z.enum(['sheet', 'print']).optional(),
  range: z.string().max(40).optional(),
  showGridLines: z.boolean().optional(),
  paperSize: z.enum(['saved', 'A3', 'A4', 'A5', 'Letter', 'Legal', 'Tabloid', 'B5']).optional(),
});

export const pptxOptions = z.strictObject(conversionStyle);

export const websiteOptions = z.strictObject({
  scale: z.number().min(0.5).max(4).optional(),
  format: conversionStyle.format,
  quality: conversionStyle.quality,
  mode: z.enum(['viewport', 'fullPage', 'element', 'clip']).optional(),
  width: z.int().min(240).max(3840).optional(),
  height: z.int().min(240).max(2160).optional(),
  selector: z.string().max(200).optional(),
  clipX: z.int().min(0).max(30000).optional(),
  clipY: z.int().min(0).max(30000).optional(),
  clipWidth: z.int().min(1).max(3840).optional(),
  clipHeight: z.int().min(1).max(16000).optional(),
  javascriptEnabled: z.boolean().optional(),
  blockTrackers: z.boolean().optional(),
  autoScroll: z.boolean().optional(),
  freezeAnimations: z.boolean().optional(),
  omitBackground: z.boolean().optional(),
  colorScheme: z.enum(['light', 'dark']).optional(),
  reducedMotion: z.boolean().optional(),
  waitUntil: z.enum(['load', 'domcontentloaded', 'networkidle2']).optional(),
  waitMs: z.int().min(0).max(3000).optional(),
});

export function validSheet({ page = 1, renderMode = 'sheet', range }: z.output<typeof xlsxOptions>) {
  if (renderMode === 'sheet' && page !== 1) return false;
  if (!range) return true;
  const match = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6}):\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/.exec(range);
  if (!match) return false;
  const column = (s: string) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const left = column(match[1]!), right = column(match[3]!);
  const top = Number(match[2]), bottom = Number(match[4]);
  return right >= left && right <= 16384 && right - left < 100 &&
    bottom >= top && bottom <= 1048576 && bottom - top < 1000;
}

export function validCapture(options: z.output<typeof websiteOptions>) {
  const { mode, selector = '', scale = 1.5, width = 1440, height = 900, clipWidth = 800, clipHeight = 600 } = options;
  const fits = (w: number, h: number) => Math.ceil(w * scale) * Math.ceil(h * scale) <= 16000000;
  return (mode === 'element' ? Boolean(selector.trim()) : selector === '') &&
    fits(width, height) && (mode !== 'clip' || fits(clipWidth, clipHeight));
}

export const conversion = z.discriminatedUnion('engine', [
  z.strictObject({
    engine: z.literal('docx'),
    input: pathInput,
    options: docxOptions.optional(),
  }),
  z.strictObject({
    engine: z.literal('xlsx'),
    input: pathInput,
    options: xlsxOptions.refine(validSheet).optional(),
  }),
  z.strictObject({
    engine: z.literal('pptx'),
    input: pathInput,
    options: pptxOptions.optional(),
  }),
  z.strictObject({
    engine: z.literal('website'),
    url: httpUrl,
    options: websiteOptions.refine(validCapture).optional(),
  }),
]);
