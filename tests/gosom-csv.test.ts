import { describe, expect, it } from 'vitest'
import {
  excludeDuplicateGosomLeads,
  parseGosomCsv,
} from '@/lib/leads/gosom-csv'

describe('gosom CSV import', () => {
  it('normalizes BOM/case in headers, preserves quoted multiline fields, and skips blank rows', () => {
    const result = parseGosomCsv(
      '\uFEFFTITLE,CATEGORY,ADDRESS,PHONE,WEBSITE,REVIEW_RATING,REVIEW_COUNT,EMAILS\n' +
        '"North, South Cafe",Cafe,"123 Main\nSt, Suite 4",555-0100,https://example.com/,4.7,125,"[""hello@example.com"",""sales@example.com""]"\n' +
        '\n' +
        ',Cafe,,,,,,\n'
    )

    expect(result.rows[0]).toMatchObject({
      name: 'North, South Cafe',
      category: 'Cafe',
      address: '123 Main\nSt, Suite 4',
      phone: '555-0100',
      website: 'https://example.com/',
      email: 'hello@example.com',
      emails: ['hello@example.com', 'sales@example.com'],
      reviewRating: 4.7,
      reviewCount: 125,
    })
    expect(result.skippedRows).toBe(2)
  })

  it('skips rows without a title and rejects files without a title column', () => {
    expect(parseGosomCsv('title,category\n,Cafe').skippedRows).toBe(1)
    expect(() => parseGosomCsv('name,category\nShop,Cafe')).toThrow(
      'The CSV file is missing the required "title" column.'
    )
  })

  it('skips duplicates by normalized name or website, including duplicates in the file', () => {
    const rows = parseGosomCsv(
      'title,category,address,phone,website,review_rating,review_count,emails\n' +
        'Same Name,Cafe,,,,,,\n' +
        'Different Name,Cafe,,,,,,\n' +
        'Different Name,Other,,,,,,\n' +
        'New Business,Cafe,,,https://www.example.com/,,,'
    )
    const newRows = excludeDuplicateGosomLeads(rows.rows, [
      { name: ' same   name ', website: null },
      { name: 'Existing', website: 'https://example.com' },
    ])

    expect(newRows.map((row) => row.name)).toEqual(['Different Name'])
  })
})
