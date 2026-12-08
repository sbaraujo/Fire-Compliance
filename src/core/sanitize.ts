/**
 * Sanitization & safe export helpers.
 * - Blocks prototype pollution keys on parsed backup JSON payloads.
 * - Escapes HTML entities for standalone downloadable HTML documents.
 * - Neutralizes CSV spreadsheet formula injection.
 * - Strictly validates attachment MIME types and data URLs.
 */

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripDangerousKeys<T>(input: T): T {
  if (input === null || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(value);
  }
  return clean as T;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '""';
  let text = String(value);
  // Neutralize spreadsheet formula triggers (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildCsv(headers: string[], rows: Array<Array<string | number | boolean | null | undefined>>): string {
  const bom = '\uFEFF'; // UTF-8 BOM for proper Brazilian Portuguese accents in Excel
  const headLine = headers.map((h) => csvCell(h)).join(';');
  const bodyLines = rows.map((r) => r.map((c) => csvCell(c)).join(';'));
  return bom + [headLine, ...bodyLines].join('\r\n');
}

export const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/vnd.dxf',
  'application/dxf',
]);

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB local attachment cap
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024; // 20 MB backup file cap

export function isSafeMediaSrc(src: string): boolean {
  if (src.startsWith('/assets/') || src.startsWith('/pwa-') || src.startsWith('/favicon')) {
    return !src.includes('..');
  }
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src);
}

export function isSafeDownloadDataUrl(dataUrl: string): boolean {
  return /^data:(image\/(png|jpeg|webp)|application\/pdf|text\/plain|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/octet-stream);base64,[A-Za-z0-9+/=]+$/.test(
    dataUrl
  );
}

export function triggerFileDownload(content: string | Blob, fileName: string, mimeType = 'application/octet-stream'): void {
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
