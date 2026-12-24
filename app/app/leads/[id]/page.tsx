import { notFound } from 'next/navigation'
import { getSessionContext, requireTenant } from '@/lib/auth-context'
import { prisma } from '@/lib/db'
import { LeadDetail, type LeadDetailData } from '@/app/_components/leads/lead-detail'
import type { HealthDetail } from '@/lib/health/checker'

export const dynamic = 'force-dynamic'

function toHealthDetail(value: unknown): HealthDetail | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  if (typeof source.reason !== 'string') return null

  const detail: HealthDetail = { reason: source.reason }
  if (typeof source.httpStatus === 'number') detail.httpStatus = source.httpStatus
  if (typeof source.bodyBytes === 'number') detail.bodyBytes = source.bodyBytes
  if (typeof source.parkedHint === 'string') detail.parkedHint = source.parkedHint
  if (typeof source.errorCode === 'string') detail.errorCode = source.errorCode
  if (typeof source.sslValid === 'boolean') detail.sslValid = source.sslValid
  if (typeof source.sslError === 'string') detail.sslError = source.sslError
  if (typeof source.dnsFailure === 'boolean') detail.dnsFailure = source.dnsFailure
  if (typeof source.botBlocked === 'boolean') detail.botBlocked = source.botBlocked
  if (typeof source.socialOnly === 'boolean') detail.socialOnly = source.socialOnly
  if (typeof source.copyrightYear === 'number') detail.copyrightYear = source.copyrightYear
  if (typeof source.mobileViewport === 'boolean') detail.mobileViewport = source.mobileViewport
  if (typeof source.usesHttps === 'boolean') detail.usesHttps = source.usesHttps
  return detail
}

export default async function LeadDetailPage({ params }: { params: { id: string } }) {
  const ctx = await getSessionContext()
  const tenantId = requireTenant(ctx)
  const lead = await prisma.lead.findFirst({
    where: { id: params.id, tenantId },
    include: {
      notes: { orderBy: { createdAt: 'desc' } },
      sites: { orderBy: { createdAt: 'desc' } },
    },
  })
  if (!lead) notFound()

  const data: LeadDetailData = {
    id: lead.id,
    name: lead.name,
    category: lead.category,
    address: lead.address,
    city: lead.city,
    district: lead.district,
    phone: lead.phone,
    email: lead.email,
    website: lead.website,
    stage: lead.stage,
    websiteHealth: lead.websiteHealth,
    healthDetail: toHealthDetail(lead.healthDetail),
    healthCheckedAt: lead.healthCheckedAt?.toISOString() ?? null,
    extra: lead.extra,
    dataSource: lead.dataSource,
    notes: lead.notes.map((n) => ({
      id: n.id,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
    })),
    sites: lead.sites.map((s) => ({
      id: s.id,
      slug: s.slug,
      status: s.status,
      url: s.url,
      templateId: s.templateId,
      createdAt: s.createdAt.toISOString(),
    })),
  }

  return <LeadDetail lead={data} />
}
