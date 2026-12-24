'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { FileText, Upload } from 'lucide-react'
import { TR } from '@/lib/i18n/tr'

export function CsvImportDialog() {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [batchName, setBatchName] = useState('')

  function reset() {
    setSelectedFile(null)
    setBatchName('')
    if (inputRef.current) inputRef.current.value = ''
  }

  async function importFile(file: File) {
    const form = new FormData()
    form.append('file', file)
    form.append('batchName', batchName)
    setBusy(true)
    try {
      const res = await fetch('/api/leads/import/csv', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data?.error ?? TR.common.genericError)
        return
      }

      toast.success(
        `${TR.excel.csvImportSuccess} ${data.created} ${TR.excel.csvImportCreated}; ${data.skipped} ${TR.excel.csvImportSkipped}; ${data.skippedMissingTitle} ${TR.excel.csvImportMissingTitle}.`
      )
      setOpen(false)
      reset()
      router.refresh()
    } catch {
      toast.error(TR.common.genericError)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) reset()
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" className="gap-1">
          <Upload className="h-4 w-4" />
          {TR.excel.csvImportButton}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{TR.excel.csvImportTitle}</DialogTitle>
          <DialogDescription>{TR.excel.csvImportHint}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-8">
          <FileText className="h-10 w-10 text-muted-foreground" />
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? TR.excel.csvImporting : selectedFile?.name ?? TR.excel.csvImportChoose}
          </Button>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                setSelectedFile(file)
                setBatchName(file.name.replace(/\.csv$/i, ''))
              }
            }}
          />
          {selectedFile && (
            <div className="w-full space-y-3">
              <div className="space-y-1">
                <Label htmlFor="csv-batch-name">{TR.leads.batchName}</Label>
                <Input
                  id="csv-batch-name"
                  value={batchName}
                  maxLength={120}
                  onChange={(e) => setBatchName(e.target.value)}
                />
              </div>
              <Button
                type="button"
                className="w-full"
                disabled={busy}
                onClick={() => void importFile(selectedFile)}
              >
                {busy ? TR.excel.csvImporting : TR.excel.csvImportButton}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
