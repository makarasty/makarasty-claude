export function segment(customer: { id: number | string }, orders: { customerId: number | string }[]): 'loyal' | 'returning' | 'new' {
  const n = orders.filter((o) => o.customerId === customer.id).length
  return n >= 10 ? 'loyal' : n >= 2 ? 'returning' : 'new'
}
