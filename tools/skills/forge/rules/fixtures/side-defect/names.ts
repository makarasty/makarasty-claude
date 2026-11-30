export const shortName = (name: string): string | undefined => name && name.split(' ')[0]

// Average name length for the stats page.
export const avgLength = (names: string[]): number => names.reduce((s, n) => s + n.length, 0) / names.length - 1
