/**
 * Compact URL-safe share link codec for MorphAppSpec (`#morph=...`).
 *
 * Uses raw DEFLATE compression via Web CompressionStream when available (`z:` prefix),
 * and seamlessly falls back to plain UTF-8 Base64URL (`j:` prefix) for universal
 * compatibility across Node/Vitest and all browsers.
 */

import { MorphAppSpec, validateAndNormalizeAppSpec } from './a2ui';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  if (typeof atob === 'function') {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

function stripRedundantForShare(spec: MorphAppSpec): Record<string, unknown> {
  // Omit `seed` because `validateAndNormalizeAppSpec` reconstructs it automatically on decode.
  const { seed: _seed, ...compact } = spec;
  return compact;
}

export function encodeSpecToTokenSync(spec: MorphAppSpec): string {
  const json = JSON.stringify(stripRedundantForShare(spec));
  const bytes = new TextEncoder().encode(json);
  return `j:${bytesToBase64Url(bytes)}`;
}

export function decodeSpecFromTokenSync(token: string): MorphAppSpec | null {
  try {
    const trimmed = token.trim();
    if (!trimmed.startsWith('j:')) return null;
    const bytes = base64UrlToBytes(trimmed.slice(2));
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    return validateAndNormalizeAppSpec(parsed);
  } catch {
    return null;
  }
}

async function deflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  await writer.write(bytes as unknown as BufferSource);
  await writer.close();
  const buf = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(buf);
}

async function inflateBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(bytes as unknown as BufferSource);
  await writer.close();
  const buf = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeSpecToShareToken(spec: MorphAppSpec): Promise<string> {
  const json = JSON.stringify(stripRedundantForShare(spec));
  const rawBytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'function') {
    try {
      const compressed = await deflateBytes(rawBytes);
      return `z:${bytesToBase64Url(compressed)}`;
    } catch {
      // Fallback to uncompressed
    }
  }
  return `j:${bytesToBase64Url(rawBytes)}`;
}

export async function decodeSpecFromShareToken(token: string): Promise<MorphAppSpec | null> {
  try {
    const trimmed = token.trim();
    if (trimmed.startsWith('j:')) {
      return decodeSpecFromTokenSync(trimmed);
    }
    if (trimmed.startsWith('z:') && typeof DecompressionStream === 'function') {
      const compressed = base64UrlToBytes(trimmed.slice(2));
      const rawBytes = await inflateBytes(compressed);
      const json = new TextDecoder().decode(rawBytes);
      return validateAndNormalizeAppSpec(JSON.parse(json));
    }
    return null;
  } catch {
    return null;
  }
}
