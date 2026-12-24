import type { AiClient } from './provider'

// Kaynaktan bağımsız skorlama: OSM, AI araması veya içe aktarılmış adaylar aynı hattan geçer.

export interface ScorableItem {
  id: string
  name: string
  category?: string | null
  address?: string | null
  city?: string | null
  website?: string | null
  websiteHealth: string
}

export interface AiScore {
  aiScore: number
  aiNote: string
  aiReason: string
}

const BATCH_SIZE = 25

const SYSTEM = `You are a B2B sales scoring specialist. You receive real business data.
Your task is ONLY to produce a conversion score and short notes for each business.
NEVER change names, phone numbers, or addresses, or fabricate new businesses. Return one complete record for each business.`

const SUBMIT_TOOL = {
  name: 'submit_scores',
  description: 'Return conversion scores and short notes for every business.',
  schema: {
    type: 'object',
    properties: {
      scores: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Use the exact id provided to you' },
            aiScore: {
              type: 'integer',
              description: 'Conversion likelihood from 1-10 (10 = hottest lead)',
            },
            aiNote: { type: 'string', description: 'One short sentence, no more than 15 words' },
            aiReason: { type: 'string', description: 'Reason for the score, no more than 12 words' },
          },
          required: ['id', 'aiScore', 'aiNote', 'aiReason'],
          additionalProperties: false,
        },
      },
    },
    required: ['scores'],
    additionalProperties: false,
  } as Record<string, unknown>,
}

const HEALTH_LABELS: Record<string, string> = {
  no_website: 'No website',
  red: 'Website is inaccessible or broken',
  yellow: 'Website is problematic (slow, certificate, or mobile issue)',
  green: 'Website is working',
  unknown: 'Website status unknown',
}

function buildPrompt(product: string, items: ScorableItem[]): string {
  const payload = items.map((i) => ({
    id: i.id,
    isletme: i.name,
    kategori: i.category ?? '',
    adres: [i.address, i.city].filter(Boolean).join(', '),
    website: i.website ?? '',
    site_durumu: HEALTH_LABELS[i.websiteHealth] ?? i.websiteHealth,
  }))

  return `Product/service being sold: ${product}

Produce a score for each of the following ${items.length} businesses.

SCORING PRINCIPLES:
- "No website" → high score (8-10): highest digital need.
- "Website is inaccessible or broken" → high score (7-9): urgent need.
- "Website is problematic" → medium-high score (5-7): improvement is saleable.
- "Website is working" → low score (2-4): weak need.
- If contact information such as address or phone is missing, reduce the score by 1 point (harder to reach).
- aiNote should describe the business's current situation; aiReason should explain the score.

Return EXACTLY one record for every id; do not omit any.

İşletme verisi:
${JSON.stringify(payload)}`
}

function coerceScore(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return null
  return Math.min(10, Math.max(1, Math.round(n)))
}

function trimText(value: unknown, max: number): string {
  const raw = typeof value === 'string' ? value.trim() : ''
  return raw.length > max ? `${raw.slice(0, max - 1)}…` : raw
}

/**
 * Verilen adayları AI ile skorlar. Kısmi başarı normaldir: skorlanamayan
 * kayıtlar map'te yer almaz, çağıran taraf onları null bırakır.
 */
export async function scoreProspects(
  client: AiClient,
  product: string,
  items: ScorableItem[],
  onProgress?: (done: number, total: number) => void
): Promise<Map<string, AiScore>> {
  const out = new Map<string, AiScore>()
  if (items.length === 0) return out

  const byId = new Map(items.map((i) => [i.id, i]))

  let lastError: unknown = null

  for (let offset = 0; offset < items.length; offset += BATCH_SIZE) {
    const batch = items.slice(offset, offset + BATCH_SIZE)
    let result: { scores?: unknown[] }
    try {
      result = await client.run<{ scores?: unknown[] }>({
        system: SYSTEM,
        user: buildPrompt(product, batch),
        tool: SUBMIT_TOOL,
        webSearch: false,
        effort: 'low',
        maxTokens: 8000,
      })
    } catch (e) {
      // Tek partinin hatası diğerlerini götürmemeli — kısmi skorlama her zaman
      // skorsuz kalmaktan iyidir. Hiçbiri tutmazsa hata en sonda yükseltilir.
      lastError = e
      continue
    }

    for (const row of Array.isArray(result?.scores) ? result.scores : []) {
      const rec = row as Record<string, unknown>
      const id = typeof rec?.id === 'string' ? rec.id : ''
      if (!byId.has(id)) continue
      const score = coerceScore(rec.aiScore)
      if (score == null) continue
      out.set(id, {
        aiScore: score,
        aiNote: trimText(rec.aiNote, 160),
        aiReason: trimText(rec.aiReason, 120),
      })
    }

    onProgress?.(Math.min(offset + BATCH_SIZE, items.length), items.length)
  }

  if (out.size === 0 && lastError) throw lastError

  return out
}
