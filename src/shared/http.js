// Dış servislere giden isteklerin ortak kuralları.
// Geçici hatada (ağ, 401, 408, 409, 429, 5xx) iş yeniden denenir; diğerlerinde platform isteği kesin reddetmiştir.
export class PlatformError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; this.permanent = status >= 400 && status < 500 && ![401, 403, 408, 409, 429].includes(status); }
}
export async function http(url, { method = 'GET', headers = {}, body, form, name = 'Platform' } = {}) {
  let res; let raw;
  try {
    res = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json', ...headers, ...(body && { 'content-type': 'application/json' }) }, body: form ? new URLSearchParams(form) : body && JSON.stringify(body) });
    raw = await res.text();
  } catch (e) { throw new PlatformError(e.name === 'TimeoutError' ? `${name} yanıt vermedi` : `${name} servisine ulaşılamıyor`); }
  let data = null; try { data = JSON.parse(raw); } catch { /* hata gövdesi düz metin olabilir */ }
  if (!res.ok) {
    const why = data?.errors?.[0]?.message ?? (data?.Errors?.[0] && [data.Errors[0].Description, data.Errors[0].Detail].filter(Boolean).join(': ')) ?? data?.message ?? data?.error ?? '';
    throw new PlatformError(res.status === 401 || res.status === 403 ? `${name} anahtarları kabul etmedi (${res.status})` : `${name} ${res.status} döndü${why ? `: ${String(why).slice(0, 200)}` : ''}`, res.status, data);
  }
  if (raw && data === null) throw new PlatformError(`${name} yanıtı anlaşılamadı`);
  return data ?? {};
}
