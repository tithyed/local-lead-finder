import { describe, expect, it } from 'vitest'
import {
  excludeDuplicateGosomLeads,
  parseGosomCsv,
} from '@/lib/leads/gosom-csv'

describe('gosom CSV import', () => {
  it('parses the 38-column gosom export header with large quoted fields', () => {
    const header =
      'input_id,link,title,category,address,open_hours,popular_times,website,phone,plus_code,review_count,review_rating,reviews_per_rating,latitude,longitude,cid,status,descriptions,reviews_link,thumbnail,timezone,price_range,data_id,street_view_url,place_id,images,reservations,order_online,menu,owner,complete_address,credit_cards_accepted,about,user_reviews,user_reviews_extended,emails,review_collection,social_links'
    const fields = Array(38).fill('')
    fields[0] = 'input-1'
    fields[2] = 'Sample Cafe'
    fields[3] = 'Cafe'
    fields[4] = '12 Main St'
    fields[7] = 'https://example.com'
    fields[8] = '+1 555 0100'
    fields[10] = '125'
    fields[11] = '4.7'
    fields[25] = JSON.stringify([{ url: 'https://example.com/image.jpg', caption: 'Front, entrance' }])
    fields[32] = `About this cafe, with quoted "details".\n${'Long description text. '.repeat(1000)}`
    fields[33] = 'A review with commas, quotes, and multiple lines:\n"Great coffee," said a customer.'
    fields[35] = '["hello@example.com"]'
    const csvField = (field: string) =>
      /[",\r\n]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field

    const result = parseGosomCsv(`\uFEFF${header}\n${fields.map(csvField).join(',')}`)

    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      name: 'Sample Cafe',
      category: 'Cafe',
      address: '12 Main St',
      phone: '+1 555 0100',
      website: 'https://example.com',
      email: 'hello@example.com',
      reviewRating: 4.7,
      reviewCount: 125,
    })
    expect(result.skippedRows).toBe(0)
  })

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
