import { AsyncLocalStorage } from 'node:async_hooks';
import { Imazeo, ImazeoError } from '@imazeo/sdk';
import type { ConversionRequestOptions, DocxOptions, UploadSource } from '@imazeo/sdk';
import { ToolError } from './errors.js';
import { pdfPasswordResolver } from './passwords.js';

const API_ORIGIN = 'https://api.imazeo.com';
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;
const UUID_V4 = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
export const REQUEST_TIMEOUT_MS = 120_000;

export interface RequestScope {
  signal: AbortSignal;
  mutationSent?: boolean;
  mutationAccepted?: boolean;
  requestId?: string;
  operationId?: string;
  retryAfter?: string;
  status?: number;
}

export function createApi(
  apiKey: string, fetcher: typeof fetch = globalThis.fetch,
  pdfPassword?: string, pdfPasswords?: ReadonlyMap<string, string>,
) {
  const scopes = new AsyncLocalStorage<RequestScope>();
  const secretForms = new Set([apiKey, encodeURIComponent(apiKey)]);
  let projectId: string | undefined;

  function redact(text: string) {
    for (const secret of secretForms) text = text.replaceAll(secret, '[redacted]');
    return text;
  }

  const boundedFetch: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.origin !== API_ORIGIN || !url.pathname.startsWith('/v1/')) {
      throw new Error('Invalid Imazeo API destination');
    }

    const scope = scopes.getStore();
    const signal = AbortSignal.any([
      AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      ...(scope ? [scope.signal] : []),
      ...(init?.signal ? [init.signal] : []),
    ]);
    signal.throwIfAborted();
    const method = init?.method ?? 'GET';
    const mutation = method === 'PATCH' || method === 'DELETE' ||
      (method === 'POST' && !/\/(?:quote|lookup|source|organize\/thumbnails)$/.test(url.pathname));

    if (scope && mutation) {
      scope.mutationSent = true;
      scope.status = undefined;
      scope.requestId = undefined;
    }
    const response = await fetcher(url, { ...init, redirect: 'error', signal });
    if (scope) {
      scope.status = response.status;
      const requestId = response.headers.get('x-request-id');
      scope.requestId = requestId && /^[\w-]{1,120}$/.test(requestId) ? requestId : undefined;
      const operationId = response.headers.get('x-operation-id');
      scope.operationId = operationId && UUID_V4.test(operationId) ? operationId : undefined;
      const retryAfter = response.headers.get('retry-after');
      scope.retryAfter = response.status === 429 && retryAfter &&
        (/^\d{1,8}$/.test(retryAfter) || /^[A-Za-z0-9,: -]{24,40} GMT$/.test(retryAfter))
        ? retryAfter : undefined;
      if (mutation && response.ok) scope.mutationAccepted = true;
    }

    // The Imazeo SDK buffers bodies. Apply a decoded-byte cap and keep the
    // cancellation signal active until the body has been read.
    if (!response.body) return response;
    const reader = response.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const maxBytes = response.ok ? MAX_RESPONSE_BYTES : 256 * 1024;
    let bytes = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > maxBytes) {
          await reader.cancel();
          if (!response.ok) {
            return new Response(null, { status: response.status, headers: response.headers });
          }
          throw new Error('Imazeo response size limit exceeded');
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    return new Response(new Blob(chunks), {
      status: response.status,
      headers: response.headers,
    });
  };

  const options = {
    apiKey, baseUrl: API_ORIGIN, timeoutMs: REQUEST_TIMEOUT_MS,
    appName: 'Imazeo-MCP', fetch: boundedFetch,
  };
  const unscoped = new Imazeo(options);

  async function context() {
    const result = await unscoped.context.get();
    if (typeof result.projectId !== 'string' || !UUID_V4.test(result.projectId)) {
      throw new ToolError('INVALID_PROJECT', 'Imazeo returned an invalid project ID.');
    }
    projectId = result.projectId;
    return { projectId, keyId: result.keyId };
  }

  async function project(fetch = boundedFetch) {
    const id = projectId ?? (await context()).projectId;
    return new Imazeo({ ...options, projectId: id, fetch });
  }

  // Only server-defined endpoints can reach this adapter. Reuse the SDK transport's
  // origin guard, request scope, response cap and cancellation policy.
  async function post(path: string, body: FormData | object, query: object = {},
    processing?: { quoteId: string; idempotencyKey: string }, uploadLength?: number) {
    const id = projectId ?? (await context()).projectId;
    const url = new URL('/v1/projects/' + id + '/' + path, API_ORIGIN);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers = new Headers({ 'X-API-Key': apiKey, 'User-Agent': 'Imazeo-MCP' });
    if (processing) {
      headers.set('X-Quote-ID', processing.quoteId);
      headers.set('Idempotency-Key', processing.idempotencyKey);
    }
    if (uploadLength !== undefined) headers.set('X-Upload-Length', String(uploadLength));
    if (!(body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const response = await boundedFetch(url, {
      method: 'POST', headers, body: body instanceof FormData ? body : JSON.stringify(body),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null);
      throw new ImazeoError({ status: response.status, message: 'Imazeo request failed',
        code: typeof failure?.error?.code === 'string' ? failure.error.code : undefined });
    }
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
    if (contentType === 'application/json') {
      const envelope = await response.json().catch(() => null);
      if (!envelope?.success || !envelope.data || typeof envelope.data !== 'object' || Array.isArray(envelope.data)) {
        throw new ToolError('INVALID_RESULT', 'Expected an Imazeo JSON result.');
      }
      return { json: envelope.data as Record<string, unknown> };
    }
    if (!contentType) throw new ToolError('INVALID_RESULT', 'Missing output media type.');
    return { binary: { contentType, data: new Uint8Array(await response.arrayBuffer()) } };
  }

  return {
    post,
    async postJson(path: string, body: object, uploadLength?: number) {
      const result = await post(path, body, {}, undefined, uploadLength);
      if (!result.json) throw new ToolError('INVALID_RESULT', 'Expected a JSON response.');
      return result.json;
    },
    password: pdfPasswordResolver(pdfPassword, pdfPasswords),
    context,
    project,
    async outputSummary(scope?: 'all' | 'generated') {
      if (!scope) return (await project()).outputs.summary();
      const client = await project((input, init) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        url.searchParams.set('scope', scope);
        return boundedFetch(url, init);
      });
      return client.outputs.summary();
    },
    async submitDocx(file: UploadSource, request: ConversionRequestOptions, renderOptions?: DocxOptions) {
      const id = projectId ?? (await context()).projectId;
      const client = new Imazeo({
        ...options,
        projectId: id,
        // Keep SDK upload encoding and response handling for this explicit destination.
        fetch(input, init) {
          const sdkUrl = new URL(input instanceof Request ? input.url : input.toString());
          const url = new URL(`/v1/projects/${id}/conversions/docx`, API_ORIGIN);
          url.search = sdkUrl.search;
          return boundedFetch(url, init);
        },
      });
      return client.conversions.docx(file, request, renderOptions);
    },
    run<T>(scope: RequestScope, action: () => Promise<T>) {
      return scopes.run(scope, action);
    },
    redact,
    containsSecret(text: string) {
      return [...secretForms].some((secret) => text.includes(secret));
    },
  };
}

export type Api = ReturnType<typeof createApi>;
