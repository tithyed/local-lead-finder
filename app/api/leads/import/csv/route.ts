import { createHash } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { apiError, getSessionContext, requireTenant } from '@/lib/auth-context'
import {
  excludeDuplicateGosomLeads,
  normalizeLeadName,
  normalizeLeadWebsite,
  parseGosomCsv,
  type GosomCsvLead,
} from '@/lib/leads/gosom-csv'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_FILE_SIZE = 10 * 1024 * 1024
const MAX_ROWS = 5000
const INSERT_BATCH_SIZE = 500

export async function POST(req: NextRequest) {
  try {
    const ctx = await getSessionContext()
    const tenantId = requireTenant(ctx)
    const form = await req.formData()
    const file = form.get('file')

    if (!(file instanceof File) || !file.name.toLowerCase().endsWith('.csv')) {
      return NextResponse.json({ error: 'Select a CSV file.' }, { status: 400 })
    }
    if (file.size === 0) {
      return NextResponse.json({ error: 'The CSV file is empty.' }, { status: 400 })
    }
    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'The CSV file exceeds the 10 MB limit.' }, { status: 400 })
    }

    let rows: GosomCsvLead[]
    let skippedMissingTitle: number
    try {
      const parsed = parseGosomCsv(await file.text())
      rows = parsed.rows
      skippedMissingTitle = parsed.skippedRows
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'The CSV file could not be parsed.' },
        { status: 400 }
      )
    }
    if (rows.length + skippedMissingTitle > MAX_ROWS) {
      return NextResponse.json(
        { error: `The CSV file cannot contain more than ${MAX_ROWS} rows.` },
        { status: 400 }
      )
    }

    const created = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.lead.findMany({
          where: { tenantId },
          select: { name: true, website: true },
        })
        const newRows = excludeDuplicateGosomLeads(rows, existing)
        const data = newRows.map((row) => {
          const nameKey = normalizeLeadName(row.name)
          const websiteKey = normalizeLeadWebsite(row.website)
          const sourceRecordId = createHash('sha256')
            .update(`${nameKey}\n${websiteKey ?? ''}`)
            .digest('hex')
          return {
            tenantId,
            name: row.name,
            category: row.category,
            address: row.address,
            phone: row.phone,
            email: row.email,
            website: row.website,
            websiteHealth: row.website ? ('unknown' as const) : ('no_website' as const),
            dataSource: 'csv_import',
            sourceRecordId,
            extra: {
              ...(row.reviewRating != null ? { review_rating: row.reviewRating } : {}),
              ...(row.reviewCount != null ? { review_count: row.reviewCount } : {}),
              ...(row.emails.length > 0 ? { emails: row.emails } : {}),
            },
          }
        })

        let count = 0
        for (let i = 0; i < data.length; i += INSERT_BATCH_SIZE) {
          const result = await tx.lead.createMany({
            data: data.slice(i, i + INSERT_BATCH_SIZE),
            skipDuplicates: true,
          })
          count += result.count
        }
        return count
      },
      { timeout: 30_000 }
    )

    return NextResponse.json({
      created,
      skipped: rows.length - created,
      skippedMissingTitle,
    })
  } catch (e) {
    return apiError(e)
  }
}
