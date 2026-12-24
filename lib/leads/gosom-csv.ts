import { parse } from 'csv-parse/sync'

export interface GosomCsvLead {
  name: string
  category: string | null
  address: string | null
  phone: string | null
  website: string | null
  email: string | null
  emails: string[]
  reviewRating: number | null
  reviewCount: number | null
}

function value(row: Record<string, string>, key: string): string {
  return String(row[key] ?? '').trim()
}

function parseEmails(raw: string): string[] {
  if (!raw) return []

  let candidates: string[]
  try {
    const parsed: unknown = JSON.parse(raw)
    candidates = Array.isArray(parsed) ? parsed.map(String) : [raw]
  } catch {
    candidates = raw.split(/[;,]/)
  }

  return [...new Set(candidates.map((email) => email.trim()).filter(Boolean))]
}

function parseNumber(raw: string): number | null {
  if (!raw) return null
  const parsed = Number(raw.replace(/,/g, ''))
  return Number.isFinite(parsed) ? parsed : null
}

export function parseGosomCsv(text: string): GosomCsvLead[] {
  const records = parse(text, {
    bom: true,
    columns: (headers: string[]) => headers.map((header) => header.trim().toLowerCase()),
    skip_empty_lines: true,
    trim: true,
  }) as Record<string, string>[]

  if (records.length === 0) throw new Error('The CSV file contains no data rows.')

  return records.map((row, index) => {
    const name = value(row, 'title')
    if (!name) throw new Error(`Row ${index + 2} is missing the required title.`)
    const emails = parseEmails(value(row, 'emails'))

    return {
      name,
      category: value(row, 'category') || null,
      address: value(row, 'address') || null,
      phone: value(row, 'phone') || null,
      website: value(row, 'website') || null,
      email: emails[0] ?? null,
      emails,
      reviewRating: parseNumber(value(row, 'review_rating')),
      reviewCount: parseNumber(value(row, 'review_count')),
    }
  })
}

export function normalizeLeadName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')
}

export function normalizeLeadWebsite(website: string | null | undefined): string | null {
  const raw = website?.trim()
  if (!raw) return null

  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return raw.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '') || null
  }
}

export function excludeDuplicateGosomLeads(
  rows: GosomCsvLead[],
  existing: { name: string; website: string | null }[]
): GosomCsvLead[] {
  const names = new Set(existing.map((lead) => normalizeLeadName(lead.name)))
  const websites = new Set(
    existing.map((lead) => normalizeLeadWebsite(lead.website)).filter(Boolean)
  )

  return rows.filter((row) => {
    const nameKey = normalizeLeadName(row.name)
    const websiteKey = normalizeLeadWebsite(row.website)
    if (names.has(nameKey) || (websiteKey && websites.has(websiteKey))) return false
    names.add(nameKey)
    if (websiteKey) websites.add(websiteKey)
    return true
  })
}
