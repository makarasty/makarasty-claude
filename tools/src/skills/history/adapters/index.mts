// The agents the index reads. Another agent (Gemini, Cursor, OpenCode, Aider, Copilot) is one file in this folder
// that returns an Adapter, plus one line here.
import type { Adapter } from '../types.mts'
import { claudeAdapter } from './claude.mts'
import { codexAdapter } from './codex.mts'

export const allAdapters = (): Adapter[] => [claudeAdapter(), codexAdapter()]
