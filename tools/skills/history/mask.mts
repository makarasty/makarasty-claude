// What reaches the index is masked first: transcripts hold pasted keys and tokens, and the index is a second, searchable copy.
import { scrubText } from '../scrub/scrub.mts'

/** Longer than any secret, so one that straddles the cut is still seen whole before the text is cut. */
const TAIL = 512

/** The text as it is stored: secrets replaced by runs of `*` (the scrub skill's rules), then cut to `max` characters. */
export const indexable = (text: string, max: number): string => scrubText(text.slice(0, max + TAIL)).slice(0, max)
