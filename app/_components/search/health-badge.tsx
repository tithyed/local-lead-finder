import { Badge } from '@/components/ui/badge'
import { TR } from '@/lib/i18n/tr'

const HEALTH_CONFIG: Record<string, { label: string; className: string }> = {
  green: { label: TR.health.green, className: 'bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:hover:bg-emerald-950' },
  yellow: { label: TR.health.yellow, className: 'bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:hover:bg-amber-950' },
  red: { label: TR.health.red, className: 'bg-red-100 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-950' },
  no_website: { label: TR.health.noWebsite, className: 'bg-secondary text-secondary-foreground hover:bg-secondary' },
  unknown: { label: TR.health.unknown, className: 'bg-muted text-muted-foreground hover:bg-muted' },
}

export function HealthBadge({
  status,
  title,
  label,
}: {
  status: string
  title?: string
  label?: string
}) {
  const config = HEALTH_CONFIG[status] ?? HEALTH_CONFIG.unknown
  return (
    <Badge variant="secondary" className={config.className} title={title}>
      {label ?? config.label}
    </Badge>
  )
}
