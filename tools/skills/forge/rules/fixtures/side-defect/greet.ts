import { shortName } from './names.ts'

export const greet = (name: string): string => 'Hello ' + shortName(name)
