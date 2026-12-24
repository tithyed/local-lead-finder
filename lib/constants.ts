// Yeni multi-tenant SaaS string'leri lib/i18n/tr.ts'te; buradan da erişilebilir.
export { TR } from './i18n/tr';

export const URUN_OPTIONS = [
  'Appointment System',
  'QR Menu',
  'POS Integration',
  'Loyalty Program',
  'Digital Marketing',
  'Accounting Software',
] as const;

export const SEKTOR_OPTIONS = [
  'Hair Salons',
  'Cafes',
  'Restaurants',
  'Beauty Salons',
  'Hotels',
  'Gyms',
  'Dental Clinics',
  'Veterinary Clinics',
] as const;

export const ACTION_OPTIONS = [
  { value: 'sadece_liste' as const, label: 'List Only' },
  { value: 'heycalli_arastir' as const, label: 'AI Phone Research' },
  { value: 'randevu_olustur' as const, label: 'Create Appointment' },
  { value: 'satis_konusmasi' as const, label: 'Write Sales Script' },
] as const;

export const UI_STRINGS = {
  appName: 'Sales Prospecting Agent',
  subtitle: 'Choose a target sector and area so the agent can build your customer list.',
  searchButton: 'Search and List',
  exportButton: 'Export to Excel',
  clearButton: 'Clear',
  copyButton: 'Copy',
  loading: 'Your agent is working; please wait…',
  emptyState: 'No search has been run yet. Choose parameters above and start.',
  errorPrefix: 'An error occurred: ',
  noResults: 'No results found.',
  filterPlaceholder: 'Search by business name or district…',
  exportSuccess: 'Excel file downloaded!',
  summaryLabel: 'Summary',
  pitchLabel: 'Sales Script Draft',
  urunLabel: 'Product / Service',
  sektorLabel: 'Target Sector',
  sehirLabel: 'City',
  ilceLabel: 'District / Area',
  musteriSayisiLabel: 'Customer Count',
  actionLabel: 'Next Step',
  customUrunPlaceholder: 'Enter another product or service…',
  sehirDefault: 'İstanbul',
  ilcePlaceholder: 'e.g. Kadıköy, Beşiktaş…',
  whatsappLabel: 'WhatsApp Message',
  emailLabel: 'Email Draft',
  leadCount: 'potential customers found',
  actionPanelTitle: 'Action Panel',
  callViaVapi: 'AI Phone Call',
  generatePitch: 'Write Sales Script',
  newSearch: 'Start New Search',
  historyTitle: 'Search History',
  clearHistory: 'Clear History',
  noHistory: 'No history records yet.',
  callStatusIdle: 'Waiting',
  callStatusCalling: 'Calling…',
  callStatusAnswered: 'Answered',
  callStatusNoAnswer: 'No Answer',
  callStatusFailed: 'Failed',
} as const;

export const TABLE_COLUMNS = [
  { key: 'id', label: '#', sortable: true },
  { key: 'isletme_adi', label: 'Business Name', sortable: true },
  { key: 'sektor', label: 'Sector', sortable: true },
  { key: 'adres', label: 'Address', sortable: false },
  { key: 'ilce', label: 'District', sortable: true },
  { key: 'sehir', label: 'City', sortable: true },
  { key: 'telefon', label: 'Phone', sortable: false },
  { key: 'website', label: 'Website', sortable: false },
  { key: 'google_rating', label: 'Google Rating', sortable: true },
  { key: 'mevcut_sistem_durumu', label: 'Current System', sortable: false },
  { key: 'buyukluk', label: 'Size', sortable: true },
  { key: 'dijital_hazirlik', label: 'Digital Readiness', sortable: true },
  { key: 'donusum_skoru', label: 'Conversion Score', sortable: true },
  { key: 'notlar', label: 'Notes', sortable: false },
] as const;

export const EXTRA_COLUMNS = [
  { key: 'heycalli_puan', label: 'Additional Score', sortable: true },
  { key: 'yorum_sayisi', label: 'Review Count', sortable: true },
  { key: 'mevcut_sistem', label: 'Current System', sortable: false },
] as const;
