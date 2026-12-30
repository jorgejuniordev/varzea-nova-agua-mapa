import type { FieldMark } from './types'

const KEY = 'varzea-nova-pocos-campo-v1'

export function loadMarks(): FieldMark[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as FieldMark[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveMarks(marks: FieldMark[]) {
  localStorage.setItem(KEY, JSON.stringify(marks))
}
