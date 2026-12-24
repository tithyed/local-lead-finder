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

export interface GosomCsvParseResult {
  rows: GosomCsvLead[]
  skippedRows: number
}

function normalizeHeader(header: string): string {
  return header.replace(/\uFEFF/g, '').trim().toLocaleLowerCase('en-US')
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

export function parseGosomCsv(text: string): GosomCsvParseResult {
  let hasTitleColumn = false
  const records = parse(text, {
    bom: true,
    columns: (headers: string[]) => {
      const normalized = headers.map(normalizeHeader)
      hasTitleColumn = normalized.includes('title')
      return normalized
    },
    skip_empty_lines: false,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[]

  if (!hasTitleColumn) throw new Error('The CSV file is missing the required "title" column.')
  if (records.length === 0) throw new Error('The CSV file contains no data rows.')

  let skippedRows = 0
  const rows = records.flatMap((row) => {
    const name = value(row, 'title')
    if (!name || Object.values(row).every((field) => !String(field ?? '').trim())) {
      skippedRows++
      return []
    }
    const emails = parseEmails(value(row, 'emails'))

    return [{
      name,
      category: value(row, 'category') || null,
      address: value(row, 'address') || null,
      phone: value(row, 'phone') || null,
      website: value(row, 'website') || null,
      email: emails[0] ?? null,
      emails,
      reviewRating: parseNumber(value(row, 'review_rating')),
      reviewCount: parseNumber(value(row, 'review_count')),
    }]
  })

  return { rows, skippedRows }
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
