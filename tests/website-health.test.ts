import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkWebsiteHealth } from '@/lib/health/checker'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('website health details', () => {
  it('labels social URLs without making a network request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const result = await checkWebsiteHealth('https://www.instagram.com/example')

    expect(result.status).toBe('yellow')
    expect(result.detail.socialOnly).toBe(true)
    expect(result.detail.reason).toBe('Social Link Only')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('classifies blocked responses and collects HTTP, copyright, viewport, and HTTPS hints', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn()
        .mockResolvedValueOnce(new Response('<html>Forbidden</html>', { status: 403 }))
        .mockResolvedValueOnce(new Response('<html>Rate limited</html>', { status: 429 }))
        .mockResolvedValueOnce(
          new Response('<html><title>Cloudflare challenge</title></html>', { status: 200 })
        )
    )

    for (const responseStatus of [403, 429, 200]) {
      const blocked = await checkWebsiteHealth('https://example.com')
      expect(blocked.status).toBe('yellow')
      expect(blocked.detail.botBlocked).toBe(true)
      expect(blocked.detail.httpStatus).toBe(responseStatus)
    }

    const html = `<html><head><meta content="width=device-width" name="viewport"></head><body><main>${'content '.repeat(100)}</main><footer>© 2019–2024 Example</footer></body></html>`
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(html, { status: 200 }))
    )
    const healthy = await checkWebsiteHealth('https://example.com')

    expect(healthy.status).toBe('green')
    expect(healthy.detail.httpStatus).toBe(200)
    expect(healthy.detail.sslValid).toBe(true)
    expect(healthy.detail.usesHttps).toBe(true)
    expect(healthy.detail.copyrightYear).toBe(2024)
    expect(healthy.detail.mobileViewport).toBe(true)
  })

  it('flags parked domains, expired SSL, and DNS lookup failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<html><body>Buy this domain today</body></html>', { status: 200 })
      )
    )
    const parked = await checkWebsiteHealth('https://example.com')
    expect(parked.status).toBe('yellow')
    expect(parked.detail.parkedHint).toBe('buy this domain')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(Object.assign(new Error('fetch failed'), {
        cause: { code: 'CERT_HAS_EXPIRED' },
      }))
    )
    const expired = await checkWebsiteHealth('https://expired.example')
    expect(expired.detail.sslValid).toBe(false)
    expect(expired.detail.sslError).toBe('CERT_HAS_EXPIRED')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(Object.assign(new Error('fetch failed'), {
        cause: { code: 'ENOTFOUND' },
      }))
    )
    const dnsFailure = await checkWebsiteHealth('https://missing.example')
    expect(dnsFailure.detail.dnsFailure).toBe(true)
  })
})
