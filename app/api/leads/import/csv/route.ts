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
    const formBatchName = form.get('batchName')
    if (formBatchName != null && typeof formBatchName !== 'string') {
      return NextResponse.json({ error: 'Invalid batch name.' }, { status: 400 })
    }
    const batchName = (formBatchName?.trim() || file.name.replace(/\.csv$/i, '')).trim()
    if (!batchName || batchName.length > 120) {
      return NextResponse.json(
        { error: 'Batch / List Name must be between 1 and 120 characters.' },
        { status: 400 }
      )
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
              batchName,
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
      batchName,
    })
  } catch (e) {
    return apiError(e)
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await getSessionContext()
    const tenantId = requireTenant(ctx)
    const batchName = req.nextUrl.searchParams.get('batchName')?.trim()
    if (!batchName || batchName.length > 120) {
      return NextResponse.json({ error: 'A valid batch name is required.' }, { status: 400 })
    }

    const csvLeads = await prisma.lead.findMany({
      where: { tenantId, dataSource: 'csv_import' },
      select: { id: true, extra: true },
    })
    const ids = csvLeads
      .filter(
        (lead) =>
          lead.extra != null &&
          typeof lead.extra === 'object' &&
          !Array.isArray(lead.extra) &&
          lead.extra.batchName === batchName
      )
      .map((lead) => lead.id)

    if (ids.length === 0) return NextResponse.json({ deleted: 0 })
    const result = await prisma.lead.deleteMany({ where: { tenantId, id: { in: ids } } })
    return NextResponse.json({ deleted: result.count })
  } catch (e) {
    return apiError(e)
  }
}
