import { need } from '../shared/check.ts'

export interface Customer {
  id?: number | string
  first?: string
  last?: string
}

export function displayName(c: Customer): string {
  need(c, ['first', 'last'])
  return `${c.first} ${c.last}`.trim()
}

export function initials(c: Customer): string {
  return `${c.first?.[0] ?? ''}${c.last?.[0] ?? ''}`.toUpperCase()
}
