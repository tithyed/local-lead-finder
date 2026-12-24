import * as XLSX from 'xlsx';
import type { Lead } from './types';

const HEADER_MAP: Record<string, string> = {
  '#': 'id',
  'Business Name': 'isletme_adi',
  'Sector': 'sektor',
  'Address': 'adres',
  'District': 'ilce',
  'City': 'sehir',
  'Phone': 'telefon',
  'Website': 'website',
  'Size': 'buyukluk',
  'Digital Readiness': 'dijital_hazirlik',
  'Conversion Score': 'donusum_skoru',
  'Notes': 'notlar',
  'Additional Score': 'heycalli_puan',
  'Review Count': 'yorum_sayisi',
  'Current System': 'mevcut_sistem',
};

export function exportToExcel(
  leads: Lead[],
  sektor: string | string[],
  sehir: string,
  includeHeycalli: boolean
): void {
  const sektorSlug = Array.isArray(sektor)
    ? (sektor.filter(Boolean).join('-') || 'liste')
    : (sektor || 'liste');
  const headers: Record<string, string> = {
    id: '#',
    isletme_adi: 'Business Name',
    sektor: 'Sector',
    adres: 'Address',
    ilce: 'District',
    sehir: 'City',
    telefon: 'Phone',
    website: 'Website',
    buyukluk: 'Size',
    dijital_hazirlik: 'Digital Readiness',
    donusum_skoru: 'Conversion Score',
    notlar: 'Notes',
  };

  if (includeHeycalli) {
    headers['heycalli_puan'] = 'Additional Score';
    headers['yorum_sayisi'] = 'Review Count';
    headers['mevcut_sistem'] = 'Current System';
  }

  const headerKeys = Object.keys(headers);
  const headerLabels = Object.values(headers);

  const rows = (leads ?? []).map((lead: any) => {
    const row: Record<string, any> = {};
    headerKeys.forEach((key: string) => {
      row[headers[key] ?? key] = (lead as any)?.[key] ?? '';
    });
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows, { header: headerLabels });

  // Auto column width
  const colWidths = headerLabels.map((h: string) => {
    let maxLen = h?.length ?? 10;
    rows.forEach((r: any) => {
      const val = String(r?.[h] ?? '');
      if (val?.length > maxLen) maxLen = val.length;
    });
    return { wch: Math.min(maxLen + 2, 40) };
  });
  ws['!cols'] = colWidths;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Customer List');

  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const filename = `${sektorSlug}_${sehir ?? 'turkiye'}_${dateStr}.xlsx`;

  XLSX.writeFile(wb, filename);
}

export function importFromExcel(file: File): Promise<Lead[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) {
          reject(new Error('No worksheet was found in the Excel file.'));
          return;
        }
        const ws = wb.Sheets[sheetName];
        const jsonRows: any[] = XLSX.utils.sheet_to_json(ws);

        if (jsonRows.length === 0) {
          reject(new Error('The Excel file is empty.'));
          return;
        }

        const leads: Lead[] = jsonRows.map((row: any, idx: number) => {
          const lead: any = {};

          // Map Turkish headers back to keys
          for (const [turkishHeader, fieldKey] of Object.entries(HEADER_MAP)) {
            if (row[turkishHeader] !== undefined) {
              lead[fieldKey] = row[turkishHeader];
            }
          }

          // Also try direct field keys (in case file uses internal keys)
          for (const key of Object.values(HEADER_MAP)) {
            if (lead[key] === undefined && row[key] !== undefined) {
              lead[key] = row[key];
            }
          }

          // Ensure required fields exist with defaults
          return {
            id: lead.id ?? idx + 1,
            isletme_adi: lead.isletme_adi ?? '',
            sektor: lead.sektor ?? '',
            adres: lead.adres ?? '',
            ilce: lead.ilce ?? '',
            sehir: lead.sehir ?? '',
            telefon: lead.telefon ?? 'Unknown',
              website: lead.website ?? 'Unknown',
              buyukluk: lead.buyukluk ?? 'Small',
              dijital_hazirlik: lead.dijital_hazirlik ?? 'Medium',
            notlar: lead.notlar ?? '',
            donusum_skoru: Number(lead.donusum_skoru) || 5,
            heycalli_puan: lead.heycalli_puan,
            yorum_sayisi: lead.yorum_sayisi,
            mevcut_sistem: lead.mevcut_sistem,
            call_status: 'idle' as const,
          } as Lead;
        });

        resolve(leads);
      } catch (err: any) {
        reject(new Error(`Excel parsing error: ${err?.message ?? 'Unknown'}`));
      }
    };
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsArrayBuffer(file);
  });
}
