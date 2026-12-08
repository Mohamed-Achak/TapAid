export function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Server URL must be a valid https:// or http:// URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Server URL must start with https:// or http://.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

export function buildApiUrl(path: string, baseUrl?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const cleanBase = baseUrl ? normalizeApiBaseUrl(baseUrl) : '';
  return cleanBase ? `${cleanBase}${normalizedPath}` : normalizedPath;
}
