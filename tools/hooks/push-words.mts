import { ownWords } from './own-words.mts'

// What the person's words mean for a push: his order, his veto, his yes to a question that offers one. Kept out of push-guard.ts
// (a function hook, .ts) so push-repos-seed.mts, a script, reads his answers exactly as the guard does.

// The verb, not the noun or a name: пушь/пушим/запушь/запушить/пуш, push (not push-guard, pushed, Пушкин, push notifications).
// This reading is for a question that offers a push and for a withdrawal; an order or a consent uses ORDER below.
const PUSH = /(?<![a-zа-яёіїєґ])(за)?пуш(ь|и|им|имо|ить|ити|ни|нуть|ай|ьте|ите)?(?![a-zа-яёіїєґ-])|(?<![a-z-])push(?![a-z-])(?!\s+notification)/iu
// An order or a consent to the chat: a verb form (запушь, пушим, пушимо, запушити), or a bare «пуш»/"push" only where it leads a clause
// or follows a yes or "and"/"then" («Да, пуш», "yes, push"). The noun stays out: «почему упал пуш в CI», "fix the push script",
// "why does git push hang". Not «пушу сам» (he pushes himself) or «залей файл».
const ORDER = /(?<![a-zа-яёіїєґ])(?:(?:за)?пуш(?:ь|и|им|имо|ить|ити|ни|нуть|ай|ьте|ите)|запуш)(?![a-zа-яёіїєґ-])|(?:^|[.!?\n;,]\s*|(?<![a-zа-яёіїєґ])(?:и|да|ок|ага|давай|then|and|please|yes|ok|okay|sure|now)\s+)(?:push|пуш)(?![a-zа-яёіїєґ-])(?!\s+notification)/iu
const LETTER = String.raw`(?<![a-zа-яёіїєґ])(?:`
const END = String.raw`)(?![a-zа-яёіїєґ])`
// A veto anywhere in his message cancels the consent, whatever else it says: a no, a put-off, a stop, "I do it myself"
// («Нет, запушим вечером», «Хватит пушить», "hold the push", "I'll push it myself"). Matched on word boundaries.
const VETO = new RegExp(`${LETTER}не|нет|ні|ніколи|никогда|never|nope|nah|позже|потім|пізніше|завтра|вечером|увечері|подожди|подождём|подождем|зачекай|погоди|постой|стой|жди|стоп|хватит|досить|отмени|отбой|отложи|скасуй|прекрати|припини|притормози|остановись|сам|сама|сами|no|not|later|tomorrow|wait|hang on|hold|pause|abort|skip|cancel|stop|myself|dont|cant|wont|shouldnt|wouldnt|couldnt|isnt|arent|doesnt|didnt|\\w+n[’'ʼ\`]t${END}`, 'iu')
// «пушим потом»: a put-off after the verb. Before it («закоммить, потом запушь») «потом» only orders the steps. "after" cannot be
// told the same way ("after the commit" or "after I review"), so it is no veto by itself: «Нет», "wait" and the like carry those cases.
const PUT_OFF = /(?<![a-zа-яёіїєґ])(за)?пуш[^.!?\n]*(?<![a-zа-яёіїєґ])(потом|потім)(?![a-zа-яёіїєґ])/iu
// A question written with no "?" (voice): «Нужно ли запушить», "should we push".
const ASKY = new RegExp(`${LETTER}ли|чи${END}|^\\s*(?:should|shall|do|does|is|are|will|would|could|can|may)\\s+(?:i|we|you|it|he|they)\\b`, 'iu')
// A negation or a condition in the same clause, softer than a veto («да, но сначала diff», «пушить рано», "no need to push"): not now.
const NEG = new RegExp(`${LETTER}без|нельзя|рано|пока не|но|сначала|спочатку|without|no need|but|first${END}|${VETO.source}`, 'iu')
const YES = /^\s*(да|ага|угу|ок|ok|okay|yes|yep|yeah|давай|конечно|го|пушь|пуш|пушим|запушь|push|sure|делай|сделай|подтверждаю|ладно|\+)(?![a-zа-яё])/iu
export const asked = (s: string): boolean => /[?？]\s*$/u.test(s.trim())

// Clauses: «закоммить и запушь, без лишних вопросов» keeps its push; «закоммить, пушить не надо» does not.
const sentences = (t: string): string[] => t.split(/(?<=[.!?\n;,])\s*/u)
// A sentence that tells a push: has the verb in an order or consent form, is not a question, holds no negation.
const tells = (s: string): boolean => ORDER.test(s) && !asked(s) && !NEG.test(s) && !ASKY.test(s)
// A message that tells a push: one clause does, and nothing anywhere in it vetoes, puts it off or asks.
export const tellsAll = (text: string): boolean => !VETO.test(text) && !PUT_OFF.test(text) && !ASKY.test(text) && sentences(text).some(tells)
export const asksPush = (text: string): boolean => tellsAll(ownWords(text))
export const withdraws = (text: string): boolean => sentences(ownWords(text)).some((s) => PUSH.test(s) && NEG.test(s) && !asked(s))
// A bare veto typed or sent from the phone while a turn runs («стоп», «не надо», "wait"): short, so a long message that only
// happens to hold a «не» is not read as one.
export const bareVeto = (text: string): boolean => { const w = ownWords(text).trim(); return w.length > 0 && w.length <= 80 && VETO.test(w) && !tellsAll(w) }
// A yes, or an answer that itself tells the push ("Пушим", "запушь сейчас", typed as the dialog's own answer). «Да?» is a question.
export const yes = (answer: string): boolean => !asked(answer) && ((YES.test(answer) && !NEG.test(answer) && !PUT_OFF.test(answer) && !ASKY.test(answer)) || tellsAll(answer))
// A question that offers a push («Пушим 3 коммита?»), not one that offers to hold it («Закоммитить локально, не пушить?»).
// Judged per clause, so «Пушим 3 коммита? Другой чат не активен.» still offers it; «Пушу 3 коммита?» is the chat speaking.
export const pushQ = (q: string): boolean => sentences(q).some((s) => (PUSH.test(s) || /(?<![a-zа-яё])(за)?пушу(?![a-zа-яё])/iu.test(s)) && !NEG.test(s))
// A question that sends something to a remote without the verb («Отправить на GitHub два коммита?»): an option that itself says
// the push («Да, пушь») answers it, a bare «Да» does not.
// Judged per sentence: a later line of the question («Риск: история не переписывается.») negated the whole offer, and his
// «Да, пушь» to it was refused on 2026-12-11.
export const sendQ = (q: string): boolean => q.split(/(?<=[.!?\n])\s*/u).some((s) => /(?:отправ|залей|залит|выложи|выкат|send|upload|publish)[^.?!]*(?:github|гитхаб|origin|remote)/iu.test(s) && !NEG.test(s))
// A dialog's answer that lets a push go: a yes to a question that offers it, or an option that says the push itself («Да, пушь»)
// under a question worded without the verb («Отправить на GitHub?»: refused twice that way on 2026-11-20). Also read by push-repos-seed.mts.
export const yesToPush = (q: string, a: string): boolean => (pushQ(q) && yes(a)) || ((pushQ(q) || sendQ(q)) && tellsAll(a))
// A question that offers a commit or a push (push-wave.ts holds it while other chats work): the verb, not the noun, so
// «Откатить коммит abc?» is none; «Закоммитить локально, не пушить?» is one.
const COMMIT_Q = /(?<![a-zа-яёіїєґ])(?:за)?коммит(?:ить|ити|им|имо|ь|ьте|нуть|ну|ю)(?![a-zа-яёіїєґ])|(?<![a-z-])commit(?:\s+(?:and|&)\s+push|\s+(?:it|this|these|them|the\s+changes|now|locally))(?![a-z-])/iu
export const commitPushQ = (q: string): boolean => pushQ(q) || sendQ(q) || COMMIT_Q.test(q)
