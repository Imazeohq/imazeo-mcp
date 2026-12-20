import { z } from 'zod';
import { ToolError } from './errors.js';

const prefix = 'IMAZEO_PDF_PASSWORD_';
const alias = /^[A-Z][A-Z0-9_]{0,63}$/;

export const passwordRef = z.string().regex(alias).optional().describe(
  'Use the name only. For example, INVOICE selects IMAZEO_PDF_PASSWORD_INVOICE. Never pass a password. A missing named secret fails without using the default.',
);

// Build the allowlist at startup. Tool arguments never select arbitrary environment variables.
export function namedPdfPasswords(env: NodeJS.ProcessEnv) {
  const passwords = new Map<string, string>();
  for (const key of Object.keys(env)) {
    if (!key.startsWith(prefix)) continue;
    const name = key.slice(prefix.length);
    if (!alias.test(name)) continue;
    const value = env[key];
    if (value !== undefined) passwords.set(name, value);
  }
  return passwords;
}

export function pdfPasswordResolver(fallback?: string, named?: ReadonlyMap<string, string>) {
  const passwords = new Map(named);
  return (ref?: string) => {
    const password = ref === undefined ? fallback : passwords.get(ref);
    if (!password?.trim() || Buffer.byteLength(password) > 127 || /[\x00-\x1f\x7f]/.test(password)) {
      const setting = ref === undefined ? 'IMAZEO_PDF_PASSWORD' : 'the selected named PDF secret';
      throw new ToolError('PDF_PASSWORD_REQUIRED',
        'Check ' + setting + ' in the server environment. Use a nonblank password of up to 127 UTF-8 bytes without control characters.');
    }
    return password;
  };
}
