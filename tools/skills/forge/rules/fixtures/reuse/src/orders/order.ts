import { cents2str, totalOf } from '../shared/fmt.ts'
import { shortDay } from '../shared/when.ts'
import { need } from '../shared/check.ts'

export interface Order {
  id: number | string
  createdAt: string
  items: { priceCents: number; qty: number }[]
}

export function orderLine(order: Order): string {
  need(order, ['id', 'createdAt', 'items'])
  return `Order ${order.id} (${shortDay(order.createdAt)}): ${cents2str(totalOf(order.items))}`
}
