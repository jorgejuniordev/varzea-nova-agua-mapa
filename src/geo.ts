import type { FieldStatus, GeologyClass, WellProps } from './types'

export const SEDE: [number, number] = [-40.9419, -11.2586]

export function formatCoord(lat: number, lng: number, digits = 6): string {
  return `${lat.toFixed(digits)}, ${lng.toFixed(digits)}`
}

export function googleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
}

export function googleNavigateUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`
}

export function metersBetween(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(bLat - aLat)
  const dLng = toRad(bLng - aLng)
  const sinLat = Math.sin(dLat / 2)
  const sinLng = Math.sin(dLng / 2)
  const h = sinLat * sinLat + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinLng * sinLng
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`
  return `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`
}

export function wellTitle(props: WellProps): string {
  return props.local_ponto || props.nome_ponto || `Poço ${props.idt_ponto}`
}

export function wellColor(status: string | null): string {
  const value = (status || '').toLowerCase()
  if (value.startsWith('bombe')) return '#1565c0'
  if (value.startsWith('equip')) return '#00897b'
  if (value.startsWith('parad')) return '#f9a825'
  if (value.includes('seco') || value.includes('obstru') || value.includes('abandon')) return '#c62828'
  return '#546e7a'
}

export function matchesFilter(status: string | null, filter: WellFilterLike): boolean {
  const value = (status || '').toLowerCase()
  if (filter === 'todos' || filter === 'campo') return true
  if (filter === 'bombeando') return value.startsWith('bombe')
  if (filter === 'agua') return value.startsWith('bombe') || value.startsWith('equip')
  if (filter === 'seco') return value.includes('seco') || value.includes('obstru') || value.includes('abandon')
  return true
}

type WellFilterLike = 'bombeando' | 'agua' | 'seco' | 'todos' | 'campo'

export function geologyClass(nome: string | null, nomePai: string | null): GeologyClass {
  const test = (text: string | null) => {
    const value = (text || '').toLowerCase()
    if (/salitre|jussara|nova am[ée]rica/.test(value)) return 'alto'
    if (/morro do chap|tombador/.test(value)) return 'medb'
    if (/caboclo|bebedouro/.test(value)) return 'baixo'
    if (/caatinga|cobertura|dep[óo]sito|aluvi|col[úu]vi|later|detr/.test(value)) return 'cob'
    return null
  }
  return test(nome) || test(nomePai) || 'nd'
}

export const GEOLOGY: Record<GeologyClass, { color: string; label: string; depth: string; hint: string }> = {
  alto: {
    color: '#1565c0',
    label: 'Alta',
    depth: '100 a 120 m',
    hint: 'Calcário cárstico. Água costuma ser dura e pode ser salobra.',
  },
  cob: {
    color: '#26a69a',
    label: 'Média (cobertura)',
    depth: '100 a 120 m se for calcário',
    hint: 'Cobertura superficial. A chance depende da rocha abaixo.',
  },
  medb: {
    color: '#f9a825',
    label: 'Média-baixa',
    depth: '80 a 150 m',
    hint: 'Arenito fraturado. Depende de acertar fraturas.',
  },
  baixo: {
    color: '#c62828',
    label: 'Baixa',
    depth: '80 a 120 m',
    hint: 'Siltito, argilito ou diamictito. Risco maior de poço seco.',
  },
  nd: {
    color: '#888888',
    label: 'Sem classe',
    depth: 'sem faixa definida',
    hint: 'Unidade não classificada.',
  },
}

export const GEOLOGY_LEGEND: GeologyClass[] = ['alto', 'cob', 'medb', 'baixo']

export const FIELD_STATUS: Record<FieldStatus, string> = {
  agua: 'Tem água',
  pouca: 'Pouca água',
  seco: 'Seco',
  nao_achei: 'Não achei o poço',
}

export function downloadText(filename: string, text: string, type: string) {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
