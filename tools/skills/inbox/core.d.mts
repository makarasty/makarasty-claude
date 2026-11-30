// Types of core.mjs for the TypeScript hook (tools/hooks/inbox.ts). Hand-written; keep in step with core.mjs.
export type Option = { label: string; description?: string | undefined; preview?: string | undefined }
export type Question = { question: string; header?: string | undefined; options?: Option[] | undefined; multiSelect?: boolean | undefined }
export type Item = {
  id: string; kind: 'ask' | 'choice' | 'card'; at: number; session: string; cwd: string; chat: string
  questions?: Question[] | undefined; ask?: string | undefined; actions?: string[] | undefined; recap?: string | undefined
  title?: string | undefined; brief?: string | undefined; background?: string | undefined; taskId?: string | undefined
  context?: string | undefined; explain?: string | undefined; host?: string | undefined; account?: string | undefined; found?: string | undefined
  phone?: boolean | undefined // a phone-only ask (inbox off, or a chat it does not watch): Telegram only, never the inbox chat
}
export type Answer = { id: string; at: number; by: 'inbox' | 'chat'; answers?: Record<string, string> | undefined; choice?: string | undefined }
export const PUSH_AFTER_MS: number
export const TTL_MS: Record<Item['kind'], number>
export const UNANSWERED_TTL_MS: number
export function safe(s: string): string
export function itemId(session: string, toolUseId: string): string
export function ownedBy(id: string, session: string): boolean
export function clean(text: string): string
export function contextOf(messages: readonly { role: string; text: string }[], n?: number, each?: number): string
export function explainPrompt(item: Item): string
export function body(item: Item): string
export function render(item: Item, now?: number, account?: string): string
export function link(item: Item, account?: string): string
export function phoneAsk(item: Item, now?: number, lang?: string): { item: string; html: string; message: { question: string; meta: string; note: string }; short: string; options: string[]; reply: boolean; multi?: boolean }
export function phoneAsks(item: Item, now?: number, lang?: string): { item: string; html: string; message: { question: string; meta: string; note: string }; short: string; options: string[]; reply: boolean; q?: string; of?: number; later?: boolean; multi?: boolean }[]
export function toResult(item: Item, answer: Answer): { questions: Question[]; answers: Record<string, string> }
export function deliveryText(item: Item, answer: Answer): string
export function normalizeAnswer(item: Item, raw: unknown): { answers: Record<string, string> } | { choice: string }
export function expired(item: Item, now?: number, answered?: boolean): boolean
export type Report = { id: string; at: number; session: string; cwd: string; chat: string; recap?: string | undefined; excerpt?: string | undefined; error?: boolean | undefined; host?: string | undefined; account?: string | undefined }
export const QUIET_MS: number
export const MAX_MS: number
export const REPORT_TTL_MS: number
export const UNSEEN_REPORT_TTL_MS: number
export function dueReports(waiting: Report[], now?: number): boolean
export function excerptOf(answer: string): string
export function renderReports(reports: Report[], now?: number, account?: string): string
export function continueAnswer(item: Item): Record<string, string> | undefined
export function sourceTag(item: { cwd: string; chat: string }): string
export function namesSource(question: string, item: { cwd: string; chat: string }): boolean
export const STALE_MS: number
export const CARD_IDLE_MS: number
export function undeliverable(item: Item, o?: { now?: number; typedAfter?: boolean; archived?: boolean; muted?: boolean; prompt?: boolean; started?: string; pushed?: string; later?: boolean; idle?: number }): string | undefined
export function overlaps(a: string, b: string, min?: number): boolean
export const TG_PROMPT: string
export function inboundPrompt(ms: { text: string; about?: { item: string; short: string; answered?: boolean } }[], root?: string): string
export function telegramWords(prompt: string): string
export function isTelegramPrompt(text: string): boolean
