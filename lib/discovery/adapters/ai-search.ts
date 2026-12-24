import crypto from 'crypto'
import type { AiClient } from '@/lib/ai/provider'
import { AiError } from '@/lib/ai/provider'
import type { Prospect, SearchQuery, SourceAdapter } from '../types'
import { findOsmCategory } from '../osm-categories'

// LLM + web araması ile aday keşfi. Model veri "üretmez" — yalnız web aramasında
// gördüğü gerçek işletmeleri raporlar; doğrulanamayan alanlar boş bırakılır.

const SYSTEM = `You are a B2B field researcher working for the Turkey market.
Your task is to find and list real, active businesses for the given city/district and sector using web search.

Strict rules:
- NEVER fabricate a business. List only businesses whose sources you found during web research.
- Write the phone number, address, and website exactly as shown in the source. Leave fields you cannot verify blank; do not guess.
- List the same business once (separate branches by address).
- Prefer local, independent businesses over chain or franchise headquarters.
- Write phone numbers in Turkey format: +90XXXXXXXXXX.
- Do not enter a social media profile in the website field; only enter a website with its own domain.
- Do not list businesses you found to be closed.`

interface AiLead {
  name: string
  category?: string
  address?: string
  district?: string
  phone?: string
  website?: string
  note?: string
}

const SUBMIT_TOOL = {
  name: 'submit_leads',
  description: 'Return the businesses you verified through web search using this tool.',
  schema: {
    type: 'object',
    properties: {
      leads: {
        type: 'array',
        description: 'List of verified businesses',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Business name' },
            category: { type: 'string', description: 'Sector/category, e.g. Hair Salon' },
            address: { type: 'string', description: 'Full address; use an empty string if unknown' },
            district: { type: 'string', description: 'District; use an empty string if unknown' },
            phone: { type: 'string', description: '+90XXXXXXXXXX; use an empty string if unknown' },
            website: { type: 'string', description: 'https://...; use an empty string if unknown' },
            note: { type: 'string', description: 'One-sentence observation; use an empty string if none' },
          },
          required: ['name', 'category', 'address', 'district', 'phone', 'website', 'note'],
          additionalProperties: false,
        },
      },
    },
    required: ['leads'],
    additionalProperties: false,
  } as Record<string, unknown>,
}

function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || trimmed === '-') return undefined
  const lowered = trimmed.toLocaleLowerCase('tr-TR')
  if (lowered === 'unknown' || lowered === 'bilinmiyor' || lowered === 'none' || lowered === 'yok' || lowered === 'n/a') return undefined
  return trimmed
}

function normalizePhone(value: unknown): string | undefined {
  const raw = clean(value)
  if (!raw) return undefined
  const digits = raw.replace(/[^\d+]/g, '')
  if (digits.startsWith('+90')) return digits.length === 13 ? digits : undefined
  if (digits.startsWith('0') && digits.length === 11) return `+9${digits}`
  if (digits.length === 10) return `+90${digits}`
  return undefined
}

function normalizeWebsite(value: unknown): string | undefined {
  const raw = clean(value)
  if (!raw) return undefined
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  try {
    const url = new URL(withScheme)
    // Sosyal medya profilleri "web sitesi" sayılmaz — site sağlığı kontrolünü yanıltır.
    if (/(facebook|instagram|twitter|x)\.com$|linkedin\.com$|youtube\.com$/i.test(url.hostname)) {
      return undefined
    }
    return url.toString().replace(/\/$/, '')
  } catch {
    return undefined
  }
}

/** Aynı işletmenin tekrar tekrar kaydedilmemesi için kararlı kimlik. */
function sourceRecordId(name: string, city: string): string {
  const key = `${name.toLocaleLowerCase('tr-TR')}|${city.toLocaleLowerCase('tr-TR')}`.replace(
    /\s+/g,
    ' '
  )
  return `ai:${crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)}`
}

function buildPrompt(q: SearchQuery): string {
  const category = q.categoryKey ? findOsmCategory(q.categoryKey)?.label : undefined
  const sector = category ?? q.categoryText ?? 'local business'
  const location = [q.district, q.city].filter(Boolean).join(', ') || 'Turkey'
  return `Location: ${location}
Sector: ${sector}
Target count: ${q.limit}

Research ${sector} businesses in this location using web search. Return no more than ${q.limit} businesses.
Use local directories, map services, industry directories, and the businesses' own websites as sources.
Return every business you find using the submit_leads tool.`
}

export function createAiSearchAdapter(client: AiClient): SourceAdapter {
  return {
    code: 'ai_search',
    kind: 'api',
    async search(q: SearchQuery): Promise<Prospect[]> {
      const result = await client.run<{ leads?: AiLead[] }>({
        system: SYSTEM,
        user: buildPrompt(q),
        tool: SUBMIT_TOOL,
        webSearch: true,
        effort: 'high',
        maxTokens: 24000,
      })

      const rows = Array.isArray(result?.leads) ? result.leads : []
      if (rows.length === 0) {
        throw new AiError(
          'AI search found no businesses matching these criteria. Check the city/district spelling or broaden the sector.'
        )
      }

      const city = q.city ?? ''
      const seen = new Set<string>()
      const prospects: Prospect[] = []

      for (const row of rows) {
        const name = clean(row?.name)
        if (!name) continue
        const id = sourceRecordId(name, city)
        if (seen.has(id)) continue
        seen.add(id)

        prospects.push({
          name,
          category: clean(row.category),
          address: clean(row.address),
          city: city || undefined,
          district: clean(row.district) ?? q.district,
          phone: normalizePhone(row.phone),
          website: normalizeWebsite(row.website),
          sourceRecordId: id,
          raw: { note: clean(row.note), model: client.model, provider: client.provider },
        })
        if (prospects.length >= q.limit) break
      }

      return prospects
    },
  }
}
