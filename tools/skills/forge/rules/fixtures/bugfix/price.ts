// Order total in cents.
export const total = (items: { price: number; qty: number }[]): number => items.reduce((sum, item) => sum + item.price, 0)
