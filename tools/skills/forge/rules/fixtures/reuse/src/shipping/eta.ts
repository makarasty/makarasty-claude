const DAYS: Record<string, number> = { domestic: 3, eu: 7, world: 14 }
export const etaDays = (zone: string): number => DAYS[zone] ?? 21
