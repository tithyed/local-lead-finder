'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Plus, Download, LayoutGrid, TableProperties, Phone, Trash2 } from 'lucide-react'
import { HealthBadge } from '@/app/_components/search/health-badge'
import { AiScoreBadge } from '@/app/_components/leads/ai-score-badge'
import { ExcelImportDialog } from '@/app/_components/leads/excel-import-dialog'
import { CsvImportDialog } from '@/app/_components/leads/csv-import-dialog'
import { STAGES } from '@/lib/leads/stages'
import { TR } from '@/lib/i18n/tr'
import type { HealthDetail } from '@/lib/health/checker'

export interface LeadRow {
  id: string
  name: string
  category: string | null
  address: string | null
  city: string | null
  district: string | null
  phone: string | null
  email: string | null
  website: string | null
  stage: string
  websiteHealth: string
  healthDetail: HealthDetail | null
  extra: unknown
  dataSource: string
  aiScore: number | null
  aiNote: string | null
}

function healthLabel(detail: HealthDetail | null): string | undefined {
  if (detail?.socialOnly) return TR.health.socialLinkOnly
  if (detail?.botBlocked) return TR.health.blockedByFirewall
  return undefined
}

function healthHint(detail: HealthDetail | null): string | null {
  if (!detail) return null
  const hints: string[] = []
  if (detail.dnsFailure) hints.push(TR.health.dnsFailed)
  if (detail.httpStatus != null) hints.push(`${TR.health.http} ${detail.httpStatus}`)
  if (detail.sslValid === false) {
    hints.push(
      detail.sslError === 'CERT_HAS_EXPIRED' ? TR.health.sslExpired : TR.health.sslInvalid
    )
  } else if (detail.sslValid === true) {
    hints.push(TR.health.sslValid)
  }
  if (detail.parkedHint) hints.push(TR.health.parkedForSale)
  if (detail.copyrightYear != null) {
    hints.push(`${TR.health.copyright} ${detail.copyrightYear}`)
  }
  if (detail.mobileViewport === false) hints.push(TR.health.noMobileViewport)
  else if (detail.mobileViewport === true) hints.push(TR.health.mobileViewport)
  if (detail.usesHttps === false) hints.push(TR.health.notHttps)
  if (hints.length === 0 && detail.reason) hints.push(detail.reason)
  return hints.join(' · ') || null
}

function reviewSummary(extra: unknown): string | null {
  if (extra == null || typeof extra !== 'object' || Array.isArray(extra)) return null
  const data = extra as Record<string, unknown>
  const parts: string[] = []
  if (typeof data.review_rating === 'number') parts.push(`${data.review_rating} rating`)
  if (typeof data.review_count === 'number') {
    parts.push(`${data.review_count.toLocaleString('en-US')} reviews`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

function extraRecord(extra: unknown): Record<string, unknown> | null {
  if (extra == null || typeof extra !== 'object' || Array.isArray(extra)) return null
  return extra as Record<string, unknown>
}

function batchName(extra: unknown): string | null {
  const name = extraRecord(extra)?.batchName
  return typeof name === 'string' && name.trim() ? name.trim() : null
}

function reviewCount(extra: unknown): number {
  const count = extraRecord(extra)?.review_count
  return typeof count === 'number' ? count : 0
}

const ALL_BATCHES = '__all__'

// Kaynak lib/leads/stages.ts — mevcut import yolları kırılmasın diye buradan da dışa aktarılıyor.
export { STAGES, stageLabel } from '@/lib/leads/stages'

export function LeadsBoard({ initialLeads }: { initialLeads: LeadRow[] }) {
  const router = useRouter()
  const [leads, setLeads] = useState(initialLeads)
  const [view, setView] = useState<'board' | 'table'>('board')
  const [filter, setFilter] = useState('')
  const [batchFilter, setBatchFilter] = useState(ALL_BATCHES)
  const [websiteStatusFilter, setWebsiteStatusFilter] = useState('all')
  const [sortFilter, setSortFilter] = useState('default')
  const [addOpen, setAddOpen] = useState(false)
  const [newLead, setNewLead] = useState({ name: '', category: '', phone: '', city: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [healthChecking, setHealthChecking] = useState(false)
  const [healthProgress, setHealthProgress] = useState<{ done: number; total: number } | null>(null)
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false)
  const [batchDeleteBusy, setBatchDeleteBusy] = useState(false)

  useEffect(() => {
    setLeads(initialLeads)
  }, [initialLeads])

  const batchNames = useMemo(
    () =>
      [...new Set(leads.map((lead) => batchName(lead.extra)).filter((name): name is string => !!name))]
        .sort((a, b) => a.localeCompare(b)),
    [leads]
  )

  const filtered = useMemo(() => {
    const selectedBatch = batchFilter.startsWith('batch:') ? batchFilter.slice(6) : null
    const base = leads.filter((lead) => {
      if (filter && !lead.name.toLowerCase().includes(filter.toLowerCase())) return false
      if (selectedBatch && batchName(lead.extra) !== selectedBatch) return false
      if (websiteStatusFilter === 'inaccessible' && lead.websiteHealth !== 'red') return false
      if (websiteStatusFilter === 'working' && lead.websiteHealth !== 'green') return false
      if (websiteStatusFilter === 'unknown' && lead.websiteHealth !== 'unknown') return false
      if (websiteStatusFilter === 'blocked' && !lead.healthDetail?.botBlocked) return false
      if (websiteStatusFilter === 'social' && !lead.healthDetail?.socialOnly) return false
      if (websiteStatusFilter === 'parked' && !lead.healthDetail?.parkedHint) return false
      return true
    })

    function issueRank(lead: LeadRow): number {
      if (lead.websiteHealth === 'red') return 0
      if (
        lead.websiteHealth === 'yellow' ||
        lead.healthDetail?.botBlocked ||
        lead.healthDetail?.socialOnly ||
        lead.healthDetail?.parkedHint
      ) {
        return 1
      }
      if (lead.websiteHealth === 'unknown') return 2
      if (lead.websiteHealth === 'green') return 3
      return 4
    }

    return [...base].sort((a, b) => {
      if (sortFilter === 'reviews') {
        return reviewCount(b.extra) - reviewCount(a.extra) || (b.aiScore ?? -1) - (a.aiScore ?? -1)
      }
      if (sortFilter === 'issues') {
        return issueRank(a) - issueRank(b) || (b.aiScore ?? -1) - (a.aiScore ?? -1)
      }
      return (b.aiScore ?? -1) - (a.aiScore ?? -1)
    })
  }, [leads, filter, batchFilter, websiteStatusFilter, sortFilter])

  async function changeStage(id: string, stage: string) {
    const prev = leads
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, stage } : l)))
    const res = await fetch(`/api/leads/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage }),
    })
    if (!res.ok) {
      setLeads(prev)
      const data = await res.json().catch(() => null)
      toast.error(data?.error ?? TR.common.genericError)
    }
  }

  async function addLead() {
    setBusy(true)
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newLead.name,
        category: newLead.category || undefined,
        phone: newLead.phone || undefined,
        city: newLead.city || undefined,
        website: newLead.website || undefined,
      }),
    })
    setBusy(false)
    const data = await res.json()
    if (!res.ok) {
      toast.error(data.error ?? TR.common.genericError)
      return
    }
    toast.success(TR.leads.added)
    setAddOpen(false)
    setNewLead({ name: '', category: '', phone: '', city: '', website: '' })
    router.refresh()
    setLeads((ls) => [data.lead, ...ls])
  }

  async function checkUnknownWebsites() {
    const targets = filtered.filter((lead) => lead.websiteHealth === 'unknown' && lead.website)
    if (targets.length === 0) {
      toast.info(TR.health.noUnknownWebsites)
      return
    }

    const batchSize = 10
    let completed = 0
    setHealthChecking(true)
    setHealthProgress({ done: 0, total: targets.length })
    try {
      for (let i = 0; i < targets.length; i += batchSize) {
        const batch = targets.slice(i, i + batchSize)
        const res = await fetch('/api/health-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leadIds: batch.map((lead) => lead.id) }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data?.error ?? TR.common.genericError)

        completed += batch.length
        setHealthProgress({ done: completed, total: targets.length })
      }
      toast.success(`${TR.health.checkedWebsites} ${completed}.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : TR.common.genericError)
    } finally {
      router.refresh()
      setHealthChecking(false)
      setHealthProgress(null)
    }
  }

  function removeDeletedLead(id: string) {
    setLeads((current) => current.filter((lead) => lead.id !== id))
    router.refresh()
  }

  const selectedBatchName = batchFilter.startsWith('batch:') ? batchFilter.slice(6) : null

  async function deleteBatch() {
    if (!selectedBatchName) return
    setBatchDeleteBusy(true)
    try {
      const res = await fetch(
        `/api/leads/import/csv?batchName=${encodeURIComponent(selectedBatchName)}`,
        { method: 'DELETE' }
      )
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? TR.common.genericError)

      setLeads((current) => current.filter((lead) => batchName(lead.extra) !== selectedBatchName))
      setBatchFilter(ALL_BATCHES)
      setBatchDeleteOpen(false)
      toast.success(`${TR.leads.batchDeleted} ${data.deleted}`)
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : TR.common.genericError)
    } finally {
      setBatchDeleteBusy(false)
    }
  }

  // Dışa aktarım sunucuda üretilir: biçimlendirme + açılır listeler istemcide mümkün değil
  // ve tabloya yüklenen 1000 kayıt limitine takılmadan tüm liste indirilebilir.
  const exportHref = filter ? `/api/leads/export?q=${encodeURIComponent(filter)}` : '/api/leads/export'

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{TR.leads.title}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            placeholder={TR.searchPage.colName + '…'}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="w-48"
          />
          <Select value={batchFilter} onValueChange={setBatchFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder={TR.leads.batchFilter} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_BATCHES}>{TR.leads.allBatches}</SelectItem>
              {batchNames.map((name) => (
                <SelectItem key={name} value={`batch:${name}`}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={websiteStatusFilter} onValueChange={setWebsiteStatusFilter}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder={TR.leads.websiteStatusFilter} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{TR.common.all}</SelectItem>
              <SelectItem value="inaccessible">{TR.leads.statusInaccessible}</SelectItem>
              <SelectItem value="working">{TR.leads.statusWorking}</SelectItem>
              <SelectItem value="unknown">{TR.leads.statusUnknown}</SelectItem>
              <SelectItem value="blocked">{TR.leads.statusBlocked}</SelectItem>
              <SelectItem value="social">{TR.leads.statusSocialOnly}</SelectItem>
              <SelectItem value="parked">{TR.leads.statusParked}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sortFilter} onValueChange={setSortFilter}>
            <SelectTrigger className="w-40">
              <SelectValue placeholder={TR.leads.sortBy} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="default">{TR.leads.sortDefault}</SelectItem>
              <SelectItem value="reviews">{TR.leads.sortHighestReviews}</SelectItem>
              <SelectItem value="issues">{TR.leads.sortBrokenFirst}</SelectItem>
            </SelectContent>
          </Select>
          {selectedBatchName && (
            <AlertDialog open={batchDeleteOpen} onOpenChange={setBatchDeleteOpen}>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="gap-1 text-destructive">
                  <Trash2 className="h-4 w-4" />
                  {TR.leads.deleteBatch}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{TR.leads.deleteBatch}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {TR.leads.deleteBatchConfirm.replace('{batch}', selectedBatchName)}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{TR.common.cancel}</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-destructive text-destructive-foreground"
                    disabled={batchDeleteBusy}
                    onClick={(event) => {
                      event.preventDefault()
                      void deleteBatch()
                    }}
                  >
                    {TR.common.delete}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
          <Button
            variant="outline"
            size="icon"
            onClick={() => setView(view === 'board' ? 'table' : 'board')}
            title={view === 'board' ? TR.leads.tableView : TR.leads.boardView}
          >
            {view === 'board' ? (
              <TableProperties className="h-4 w-4" />
            ) : (
              <LayoutGrid className="h-4 w-4" />
            )}
          </Button>
          <Button variant="outline" asChild className="gap-1">
            <a href={exportHref}>
              <Download className="h-4 w-4" />
              {TR.excel.exportButton}
            </a>
          </Button>
          <ExcelImportDialog />
          <CsvImportDialog />
          <Button
            variant="outline"
            className="gap-1"
            onClick={checkUnknownWebsites}
            disabled={healthChecking}
          >
            {healthChecking
              ? `${TR.health.checkingWebsites} ${healthProgress?.done ?? 0}/${healthProgress?.total ?? 0}`
              : TR.health.checkUnknown}
          </Button>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button className="gap-1">
                <Plus className="h-4 w-4" />
                {TR.leads.addManual}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{TR.leads.addManual}</DialogTitle>
              </DialogHeader>
              <div className="space-y-3">
                <div className="space-y-1">
                  <Label>{TR.leads.nameLabel} *</Label>
                  <Input
                    value={newLead.name}
                    onChange={(e) => setNewLead({ ...newLead, name: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label>{TR.searchPage.colCategory}</Label>
                    <Input
                      value={newLead.category}
                      onChange={(e) => setNewLead({ ...newLead, category: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{TR.searchPage.colPhone}</Label>
                    <Input
                      value={newLead.phone}
                      onChange={(e) => setNewLead({ ...newLead, phone: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{TR.searchPage.cityLabel}</Label>
                    <Input
                      value={newLead.city}
                      onChange={(e) => setNewLead({ ...newLead, city: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{TR.searchPage.colWebsite}</Label>
                    <Input
                      value={newLead.website}
                      onChange={(e) => setNewLead({ ...newLead, website: e.target.value })}
                      placeholder="ornek.com"
                    />
                  </div>
                </div>
                <Button
                  onClick={addLead}
                  disabled={busy || newLead.name.trim().length < 2}
                  className="w-full"
                >
                  {TR.common.create}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground">
          {leads.length === 0 ? TR.leads.noLeads : TR.leads.noFilterResults}
        </p>
      ) : view === 'board' ? (
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          {STAGES.map((stage) => {
            const items = filtered.filter((l) => l.stage === stage.value)
            return (
              <div key={stage.value} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-sm font-medium">{stage.label}</span>
                  <span className="text-xs text-muted-foreground">{items.length}</span>
                </div>
                <div className="space-y-2 rounded-lg bg-muted/40 p-2 min-h-24">
                  {items.map((lead) => (
                    <Card key={lead.id} className="shadow-sm">
                      <CardContent className="space-y-2 p-3">
                        <div className="flex items-start justify-between gap-1">
                          <Link
                            href={`/app/leads/${lead.id}`}
                            className="text-sm font-medium hover:underline"
                          >
                            {lead.name}
                          </Link>
                          <DeleteLeadButton leadId={lead.id} name={lead.name} onDeleted={removeDeletedLead} />
                        </div>
                        {(lead.category || batchName(lead.extra)) && (
                          <div className="flex flex-wrap gap-1">
                            {lead.category && (
                              <Badge variant="secondary" className="text-[10px] font-normal">
                                {lead.category}
                              </Badge>
                            )}
                            {batchName(lead.extra) && (
                              <Badge variant="outline" className="text-[10px] font-normal">
                                {batchName(lead.extra)}
                              </Badge>
                            )}
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            <HealthBadge
                              status={lead.websiteHealth}
                              label={healthLabel(lead.healthDetail)}
                              title={lead.healthDetail?.reason}
                            />
                            <AiScoreBadge score={lead.aiScore} note={lead.aiNote} />
                          </div>
                          {lead.phone && (
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Phone className="h-3 w-3" />
                              {lead.phone}
                            </span>
                          )}
                        </div>
                        {healthHint(lead.healthDetail) && (
                          <p className="text-xs text-muted-foreground">
                            {healthHint(lead.healthDetail)}
                          </p>
                        )}
                        {reviewSummary(lead.extra) && (
                          <p className="text-xs text-muted-foreground">
                            {reviewSummary(lead.extra)}
                          </p>
                        )}
                        <Select
                          value={lead.stage}
                          onValueChange={(v) => changeStage(lead.id, v)}
                        >
                          <SelectTrigger className="h-7 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {STAGES.map((s) => (
                              <SelectItem key={s.value} value={s.value}>
                                {s.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{TR.leads.nameLabel}</TableHead>
                <TableHead>{TR.searchPage.colCategory}</TableHead>
                <TableHead>{TR.searchPage.colPhone}</TableHead>
                <TableHead>{TR.searchPage.colWebsite}</TableHead>
                <TableHead>{TR.searchPage.colHealth}</TableHead>
                <TableHead>Reviews</TableHead>
                <TableHead className="w-20">{TR.ai.scoreColumn}</TableHead>
                <TableHead>{TR.leads.stageLabel}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell>
                    <Link href={`/app/leads/${lead.id}`} className="font-medium hover:underline">
                      {lead.name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{lead.category ?? '—'}</TableCell>
                  <TableCell>{lead.phone ?? '—'}</TableCell>
                  <TableCell className="max-w-48 truncate">{lead.website ?? '—'}</TableCell>
                  <TableCell>
                    <div className="space-y-1">
                      <HealthBadge
                        status={lead.websiteHealth}
                        label={healthLabel(lead.healthDetail)}
                        title={lead.healthDetail?.reason}
                      />
                      {healthHint(lead.healthDetail) && (
                        <p className="text-xs text-muted-foreground">
                          {healthHint(lead.healthDetail)}
                        </p>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {reviewSummary(lead.extra) ?? '—'}
                  </TableCell>
                  <TableCell>
                    <AiScoreBadge score={lead.aiScore} note={lead.aiNote} />
                  </TableCell>
                  <TableCell>
                    <Select value={lead.stage} onValueChange={(v) => changeStage(lead.id, v)}>
                      <SelectTrigger className="h-8 w-40 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STAGES.map((s) => (
                          <SelectItem key={s.value} value={s.value}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <DeleteLeadButton leadId={lead.id} name={lead.name} onDeleted={removeDeletedLead} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function DeleteLeadButton({
  leadId,
  name,
  onDeleted,
}: {
  leadId: string
  name: string
  onDeleted: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function confirmDelete() {
    setBusy(true)
    try {
      const res = await fetch(`/api/leads/${leadId}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? TR.common.genericError)
      onDeleted(leadId)
      toast.success(TR.leads.deleted)
      setOpen(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : TR.common.genericError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
          aria-label={`${TR.common.delete}: ${name}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{TR.leads.deleteLead}</AlertDialogTitle>
          <AlertDialogDescription>
            {name}. {TR.leads.deleteLeadConfirm}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{TR.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault()
              void confirmDelete()
            }}
          >
            {TR.common.delete}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
