import { describe, expect, it } from 'vitest'
import {
  excludeDuplicateGosomLeads,
  parseGosomCsv,
} from '@/lib/leads/gosom-csv'

describe('gosom CSV import', () => {
  it('parses scraper headers, quoted fields, review values, and email lists', () => {
    const rows = parseGosomCsv(
      '\uFEFFtitle,category,address,phone,website,review_rating,review_count,emails\n' +
        '"North, South Cafe",Cafe,"123 Main St, Suite 4",555-0100,https://example.com/,4.7,125,"[""hello@example.com"",""sales@example.com""]"\n'
    )

    expect(rows[0]).toMatchObject({
      name: 'North, South Cafe',
      category: 'Cafe',
      address: '123 Main St, Suite 4',
      phone: '555-0100',
      website: 'https://example.com/',
      email: 'hello@example.com',
      emails: ['hello@example.com', 'sales@example.com'],
      reviewRating: 4.7,
      reviewCount: 125,
    })
  })

  it('rejects rows without a title', () => {
    expect(() => parseGosomCsv('title,category\n,Cafe')).toThrow('Row 2 is missing the required title.')
  })

  it('skips duplicates by normalized name or website, including duplicates in the file', () => {
    const rows = parseGosomCsv(
      'title,category,address,phone,website,review_rating,review_count,emails\n' +
        'Same Name,Cafe,,,,,,\n' +
        'Different Name,Cafe,,,,,,\n' +
        'Different Name,Other,,,,,,\n' +
        'New Business,Cafe,,,https://www.example.com/,,,'
    )
    const newRows = excludeDuplicateGosomLeads(rows, [
      { name: ' same   name ', website: null },
      { name: 'Existing', website: 'https://example.com' },
    ])

    expect(newRows.map((row) => row.name)).toEqual(['Different Name'])
  })
})
