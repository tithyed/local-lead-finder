// Web sitesi sağlık kontrolü — lib/system-detect.ts'in kanıtlanmış fetch çekirdeği üstüne
// yeşil/sarı/kırmızı sınıflaması ekler.
//
// green  : 2xx/3xx + anlamlı içerik
// yellow : park edilmiş domain, çok küçük gövde, sertifika hatası — "fiilen ölü" sinyalleri
// red    : DNS hatası, timeout, bağlantı reddi, 4xx/5xx
// no_website : URL yok

const FETCH_TIMEOUT_MS = 6000
const MAX_HTML_BYTES = 250_000
const MIN_MEANINGFUL_BYTES = 512

const PARKED_HINTS = [
  'buy this domain',
  'domain is for sale',
  'parked free',
  'this domain may be for sale',
  'bu alan adı satılıktır',
  'bu domain satılıktır',
  'alan adı satın al',
  'parked domain',
  'domain parking',
  'sedoparking',
  'bu site yapım aşamasında',
  'under construction',
  'hosting hizmeti sona ermiştir',
  'hesap askıya alınmıştır',
  'account suspended',
]

const CERT_ERROR_CODES = new Set([
  'CERT_HAS_EXPIRED',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
])

export type HealthStatus = 'green' | 'yellow' | 'red' | 'no_website' | 'unknown'

export interface HealthDetail {
  httpStatus?: number
  reason: string
  bodyBytes?: number
  parkedHint?: string
  errorCode?: string
  sslValid?: boolean
  sslError?: string
  dnsFailure?: boolean
  botBlocked?: boolean
  socialOnly?: boolean
  copyrightYear?: number
  mobileViewport?: boolean
  usesHttps?: boolean
}

export interface HealthResult {
  status: HealthStatus
  detail: HealthDetail
}

export function normalizeWebsiteUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'Bilinmiyor' || trimmed === 'Unknown') return null
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`)
    if (!u.hostname.includes('.')) return null
    return u.toString()
  } catch {
    return null
  }
}

const SOCIAL_HOSTS = [
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  'linktr.ee',
  'linkedin.com',
  'youtube.com',
  'x.com',
  'twitter.com',
  'beacons.ai',
  'bio.site',
]

function isSocialUrl(url: URL): boolean {
  const hostname = url.hostname.toLowerCase().replace(/^www\./, '')
  return SOCIAL_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
}

function readCopyrightYear(html: string): number | undefined {
  const footer = html.match(/<footer\b[\s\S]*?<\/footer>/i)?.[0] ?? html
  const matches = footer.matchAll(
    /(?:©|&copy;|copyright)\s*((?:19|20)\d{2})(?:\s*[-–—]\s*((?:19|20)\d{2}))?/gi
  )
  let latest: number | undefined
  for (const match of matches) {
    const year = Number(match[2] ?? match[1])
    if (latest == null || year > latest) latest = year
  }
  return latest
}

function hasMobileViewport(html: string): boolean {
  return (html.match(/<meta\b[^>]*>/gi) ?? []).some((tag) =>
    /\bname\s*=\s*["']viewport["']/i.test(tag)
  )
}

function isBotChallenge(res: Response, body: string): boolean {
  if (res.status === 403 || res.status === 429) return true
  if (/challenge/i.test(res.headers.get('cf-mitigated') ?? '')) return true
  return /cf-chl-|challenge-platform|checking your browser|verify you are human|attention required|bot detection|just a moment\.\.\.|enable javascript and cookies to continue|cloudflare.{0,40}(?:challenge|security|verify)|(?:challenge|security|verify).{0,40}cloudflare/i.test(
    body
  )
}

async function readResponseBody(res: Response): Promise<{ html: string; bytes: number }> {
  const reader = res.body?.getReader()
  if (!reader) {
    const html = (await res.text()).slice(0, MAX_HTML_BYTES)
    return { html, bytes: new TextEncoder().encode(html).byteLength }
  }

  const decoder = new TextDecoder('utf-8', { fatal: false })
  let html = ''
  let bytes = 0
  while (bytes < MAX_HTML_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    html += decoder.decode(value, { stream: true })
  }
  try {
    await reader.cancel()
  } catch {}
  return { html, bytes }
}

export async function checkWebsiteHealth(rawUrl: string | null | undefined): Promise<HealthResult> {
  const url = normalizeWebsiteUrl(rawUrl)
  if (!url) {
    return { status: 'no_website', detail: { reason: 'No website' } }
  }

  const parsedUrl = new URL(url)
  const usesHttps = parsedUrl.protocol === 'https:'
  if (isSocialUrl(parsedUrl)) {
    return {
      status: 'yellow',
      detail: { reason: 'Social Link Only', socialOnly: true, usesHttps },
    }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; LocalLeadFinder/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    })
    const { html, bytes } = await readResponseBody(res)
    const lower = html.toLowerCase()
    const copyrightYear = readCopyrightYear(html)
    const responseUsesHttps = new URL(res.url || url).protocol === 'https:'
    const commonDetail = {
      httpStatus: res.status,
      bodyBytes: bytes,
      usesHttps: responseUsesHttps,
      ...(responseUsesHttps ? { sslValid: true } : {}),
      ...(copyrightYear != null ? { copyrightYear } : {}),
      mobileViewport: hasMobileViewport(html),
    }

    if (isBotChallenge(res, lower)) {
      return {
        status: 'yellow',
        detail: { ...commonDetail, reason: 'Blocked by Firewall (check manually)', botBlocked: true },
      }
    }

    const parkedHit = PARKED_HINTS.find((hint) => lower.includes(hint))
    if (parkedHit) {
      return {
        status: 'yellow',
        detail: {
          ...commonDetail,
          reason: 'Parked / for-sale domain',
          parkedHint: parkedHit,
        },
      }
    }

    if (!res.ok) {
      return {
        status: 'red',
        detail: { ...commonDetail, reason: `Website returned an error (${res.status})` },
      }
    }

    if (bytes < MIN_MEANINGFUL_BYTES) {
      return {
        status: 'yellow',
        detail: { ...commonDetail, reason: 'Nearly empty page' },
      }
    }
    return {
      status: 'green',
      detail: { ...commonDetail, reason: 'Website is working' },
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return {
        status: 'red',
        detail: { reason: 'Timeout — website did not respond', usesHttps },
      }
    }
    const code: string | undefined = err?.cause?.code ?? err?.code
    if (code && CERT_ERROR_CODES.has(code)) {
      return {
        status: 'yellow',
        detail: {
          reason: code === 'CERT_HAS_EXPIRED' ? 'SSL certificate expired' : 'Invalid SSL certificate',
          errorCode: code,
          sslValid: false,
          sslError: code,
          usesHttps: true,
        },
      }
    }
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENODATA') {
      return {
        status: 'red',
        detail: { reason: 'DNS lookup failed', errorCode: code, dnsFailure: true, usesHttps },
      }
    }
    return {
      status: 'red',
      detail: { reason: 'Website could not be reached', errorCode: code, usesHttps },
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function checkWebsiteHealthBatch<T extends { website?: string | null }>(
  items: T[],
  concurrency = 6
): Promise<Map<T, HealthResult>> {
  const results = new Map<T, HealthResult>()
  let cursor = 0

  async function worker(): Promise<void> {
    while (true) {
      const i = cursor++
      if (i >= items.length) return
      const item = items[i]
      try {
        results.set(item, await checkWebsiteHealth(item.website))
      } catch {
        results.set(item, { status: 'red', detail: { reason: 'Check failed' } })
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  return results
}
