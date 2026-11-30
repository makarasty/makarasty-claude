export const isSku = (s: string): boolean => /^[A-Z]{3}-\d{4}$/.test(s)
