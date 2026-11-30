import type { PromptOrigin, PromptSubmitInput, TurnCompleteInput } from 'claude-code'

// The inputs a test raises on the engine, built in the engine's own types so that a test cannot pass a shape the engine
// never raises. Shared by the tests; the hooks do not load it.

// A prompt as `prompt.submit` carries it: not waiting, and from the SDK (nobody typed it) unless the test names the origin.
export const promptInput = (o: { text: string; origin?: PromptOrigin; turnId?: string }): PromptSubmitInput => ({
  origin: { kind: 'sdk' },
  wait: false,
  ...o,
})

// A finished turn, answered in 5 s, unless the test says otherwise.
export const turnInput = (answer: string, extra: { turnId?: string; agentId?: string; reason?: 'answer' | 'aborted' | 'error'; isAborted?: boolean; durationMs?: number } = {}): TurnCompleteInput => ({
  answer,
  reason: 'answer',
  durationMs: 5000,
  isAborted: false,
  turnId: 't1',
  ...extra,
})

// A call of an MCP tool of the host: the tool by its full name, its arguments beside it.
export const mcpCall = <T extends `mcp__${string}__${string}`>(tool: T, args: Record<string, unknown> = {}): { tool: T } & Record<string, unknown> => ({ ...args, tool })
