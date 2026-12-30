import type { Register } from 'claude-code'
import { actorHint } from './actor.mts'
import { must, field, fieldsOf, isList, isRecord } from './narrow.mts'

// Refuses a question that only asks whether to go on with work the person already asked for ("Продолжать?",
// "Довести до конца?", "Continue with the remaining tasks?"). People answer it yes, and an open ask blocks the chat's
// turn until they come back [M59] [M67]. Shape, not keywords: the question sentence holds a go-on verb and nothing but
// filler (the rest, the next wave, до конца), every option is a bare yes or not-now, and no word around it (the question, an
// option's description, a header, a wrap_up recap) names a stake: money, prod, a push, a delete or overwrite, a failure, a
// step only the person can do (sign in, click). The question and the labels are tested against all of it; a description,
// header or recap only against the steps ahead (AHEAD), since a recap reports status ("fixed 12", "0 failed"). "Продолжить с миграцией схемы?" names its object and passes.
// AskUserQuestion and the desktop app's end-of-turn box (wrap_up `ask`). MAKARASTY_ASK_GUARD=off drops it.
// Before an AskUserQuestion reaches the person (MAKARASTY_SCREEN=off drops these two): an option that puts off a check
// is refused, and a question about how the product or code should behave needs metadata.investigated. A plain question
// is not refused for a missing metadata.screened: that refusal was a toll, 16 of 18 re-asks carried the same text [M85].

export const MESSAGE =
  'Not asked: whether to go on with work the person already asked for is answered yes, always. Carry on and report at the end. ' +
  'Ask only what is theirs to decide (a push with its commits, a delete, a real choice between approaches) and name that decision.'
export const BOX = `${MESSAGE} Call wrap_up again without the ask.`
// The app's prompt has a finished chat ask whether to archive it; the owner, 2026-12-30: «я не должен решать ... Обычно ответ нет».
// Three such questions in three days, two of them answered «Нет» from the inbox and one left as a blue mark.
export const ARCHIVE = 'Not asked: whether to archive this chat is never a question here, a finished chat just stays in the list. Drop that question.'
const ARCHIVE_ASK = /(?<![а-яё])(?:за)?архив\p{L}*\s+(?:(?:этот|цей)\s+чат(?![а-яё])|чат\s*(?:[?,.]|$))|\barchive\s+this\s+(?:chat|session)\b/iu
export const asksArchive = (ask: string, actions: unknown): boolean => actsOf(actions).some((a) => str(a.action) === 'archive') || ARCHIVE_ASK.test(ask)
// Every other refusal sends the chat to fix or check something first; this tail keeps the question alive [M85].
export const NOT_DROPPED = ' The refusal does not drop the question: fix it and ask again in this turn, or put it in your reply as one plain line (what you need from the person, your pick); if a check settles it, one line on what you decided.' +
  ' Never tell the person a check refused it, and never ask them to answer with numbers from a list: name the things.'

// A list picked by typing its numbers into "Other" («в «Другое» напиши 1 2 3 4»): the person must look the numbers up in a
// list the dialog does not show. The owner on such a LifeLines cleanup ask, 2026-12-09: «непонятные циферки вместо
// адекватного текста». prune and cleanup prescribed exactly this shape until then.
export const TYPED_PICK =
  'Not asked: this asks the person to type numbers from a list. Put the items in the options instead: multiSelect: true, ' +
  'each option one item or a group of alike items named in plain words with how many («4 временные папки от слияний»), at most 4 options, ' +
  'the recommended ones first and marked (Recommended); what each holds and whether it comes back goes in its description. ' +
  'For a prune or cleanup list, fix those labels with `confirm.mts groups` first. Then ask again.' + NOT_DROPPED
const TYPED = /[«"“']\s?(?:другое|other)\s?[»"”']|(?<![а-яё])(?:ответ[а-яё]*|напиш[а-яё]*|введ[а-яё]*|укаж[а-яё]*|перечисл[а-яё]*)\s+(?:мне\s+)?номер(?:а|ами)(?![а-яё])|\b(?:type|enter|write|reply with|answer with)\s+(?:the\s+|their\s+)?numbers\b|\bnumbers\s+(?:in|through|via)\s+other\b/iu
export function typedPick(questions: unknown): boolean {
  return qsOf(questions).some((q) => TYPED.test([str(q?.question), ...optsOf(q).flatMap((o) => [str(o?.label), str(o?.description)])].join('\n')))
}

// A question that sends the person elsewhere by pointing "above" ("в чате по ссылке выше", "the link above") reaches
// them without that text when the inbox relays it, and they cannot find the chat among dozens. The question itself must
// name the place: the chat's title and account, or the path or command; the link goes in the text right above the call.
export const ELSEWHERE =
  'Not asked: the question points at a link or chat "above", which the person does not see when the dialog is relayed. ' +
  'Name the place in the question itself (the chat title and its account, or the exact path or command) and the exact action, ' +
  'put the chat link [title](#local_<id>) in the text right above the call, then ask again.' + NOT_DROPPED
const ABOVE = /(ссылк[аеиуой]*|чат[еау]?|окн[еоа]|link|chat|window)\s+(выше|сверху|above)|(выше|above)\s+(по ссылке|ссылк|link)|по ссылке (выше|сверху)|linked above/iu
// A step in another chat (press its card, answer there, check there) is not a dialog: while a dialog is open the person
// cannot use the link above it, a link cannot go inside it, and opening the chat for them does not help (the dialog
// stays in this chat). It goes in the turn's last message: one line on what to do, the chat's link and its account.
export const OTHER_CHAT =
  'Not asked: a step in another chat is not a dialog, since the person cannot click a link while one is open. End the ' +
  'turn instead with one line on what to do there and the chat link [title](#local_<id>) with its account; their ' +
  '"done" comes as the next message.'
const IN_CHAT = /(в|во|из)\s+(том\s+|другом\s+|соседнем\s+)?чат[еау]?\s*[«"'“([]|(in|from)\s+(the\s+|that\s+|another\s+)?chat\s*[«"'“([]|карточк[уиае]\s+(в|во)\s+(чат|другом)|the card in/iu
export function sendsToChat(questions: unknown): boolean {
  return qsOf(questions).some((q) => IN_CHAT.test(str(q?.question)))
}
// A command inside the dialog cannot be copied from it, and a `&&` chain fails in Windows PowerShell 5.1. A command
// line: a known tool with an argument that is a flag, a path or a chain, `cd <path>`, or a `&&` / `||` chain.
export const COMMAND =
  'Not asked: the question or an option holds a command, which cannot be copied from the dialog. Put the command in a ' +
  'code block in the text right above the call (on Windows in a form Windows PowerShell 5.1 runs: `;` instead of `&&`, ' +
  'tagged powershell), and keep the question a short title ("Запустил? Что вышло?"), then ask again.' + NOT_DROPPED
// Up to eight command-like words (or quoted strings) between the tool and its flag or path: an unbounded gap read prose
// ("12 процессов node из C:\Program Files", "Python в 17 чатах ... -X") as a command [M85].
const TOOLS = '(?:npm|npx|pnpm|yarn|bun|bunx|node|deno|git|gh|python3?|pip|uv|cargo|dotnet|docker|claude|powershell|pwsh|cmd|bash|sh|curl|wget|winget|choco|scoop)'
const CMD = new RegExp(`&&|\\|\\||(?:^|[\\s\`(«"'])cd\\s+["']?(?:[A-Za-z]:[\\\\/]|[~./\\\\])|(?:^|[\\s\`(«"'])${TOOLS}\\s+(?:(?:"[^"\\n]*"|'[^'\\n]*'|[^\\s,;а-яё"']+)\\s+){0,8}?(?:-{1,2}[A-Za-z]|[A-Za-z]:[\\\\/]|\\.{0,2}[\\\\/]\\S|\\S+\\.(?:m?[jt]s|json|ps1|sh|py)\\b)`, 'iu')
export function holdsCommand(questions: unknown): boolean {
  return qsOf(questions).some((q) => [str(q?.question), ...optsOf(q).flatMap((o) => [str(o?.label), str(o?.description)])].some((t) => CMD.test(t)))
}

// Asking the person for a secret, or to run by hand what the agent could run here, stalls the chat on a question it
// should have answered itself: a sandbox password was asked while a local proxy to that database was already up.
export const SELF =
  'Not asked: the question asks the person for a password, token or secret, or to run something themselves. No secret is ' +
  'asked in chat, ever. First find how this machine already reaches it (a local proxy or tunnel, open ports, the env files ' +
  "and scripts the project uses, its docs), do the step yourself, and ask only for a decision that stays the person's." + NOT_DROPPED
// A secret is asked when a verb asks for one anywhere ("введите пароль", "можешь прислать токен"), or when the ask sentence
// or an option names one in the singular ("Пароль от базы?", "Скину пароль"). The question's other sentences and plurals do
// not count: 22 of 23 refusals matched "токенов" of a usage figure, a leak being described or "чат сам запустил" [M85].
// Words are bounded (no "ключевые", "primary_key"); an env name counts only in capitals, so it is matched without the i flag.
const SECRET_WORD = '(?:парол[ьяюе]?(?![а-яё])|password|passwd|токен(?:а|ом|у|ы)?(?![а-яё])|token|секрет(?:а|ом|у|ы)?(?![а-яё])|secret|api[-_ ]?key|(?:stripe|access|private|ssh|signing|license) key|ключ(?:а|ом|у|и)?(?![а-яё])|pin\\b|пин-код|credential|учётн[а-я]* данн|учетн[а-я]* данн)'
const ENV = '\\b[A-Z][A-Z0-9_]*_(?:PASS|PASSWORD|TOKEN|SECRET|KEY)\\b'
const GIVE = '(?:(?:дай|пришли|скинь|кинь|введи|вставь|вбей|напиши|подскажи|сообщи|скажи|продиктуй|отправь|укажи|назови|передай|выдай|предоставь)(?:те)?|дашь|дадите|пришлёшь|пришлешь|пришлёте|пришлете|скинешь|скинете|напишешь|подскажешь|введёшь|введешь|сообщишь|скажешь|передашь|отправишь|укажешь|назовёшь|назовешь|выдашь|вставишь|поделись|поделитесь|прислать|ввести|вставить|скинуть|назвать|написать|подсказать|(?:можешь|можете|сможешь|сможете)\\s+(?:мне\\s+)?(?:дать|выдать|передать|сообщить|отправить)|send|give|paste|share|provide|enter|supply|tell me|what(?:\'s|’s| is| are)(?: the| your))'
// The gap stops at a sentence end (". ") but not at a dot inside ".env" or "v2.1".
const GAP = '(?:[^?!.\\n]|\\.(?=\\S)){0,60}'
const SECRET = new RegExp(`(?<![a-zа-яё])${GIVE}(?![a-zа-яё])${GAP}${SECRET_WORD}`, 'iu')
const GIVE_SPAN = new RegExp(`(?<![a-zа-яё])${GIVE}(?![a-zа-яё])(${GAP}\\S*)`, 'giu')
const ENV_RE = new RegExp(ENV, 'u')
const asksEnv = (t: string): boolean => [...t.matchAll(GIVE_SPAN)].some((m) => ENV_RE.test(m[1] ?? ''))
// A bare ask for a key or PIN ("Ключ от Stedi?", "Your Stripe key?").
const BARE_KEY = /(?<![a-zа-яё])(?:ключ|key|pin|пин)(?:а|ом|у)?\s+(?:от|для|к|to|for)\s+\S+\?\s*$|^\s*(?:your\s+)?\S+\s+key\?\s*$/iu
const NEED = new RegExp(`(?<![a-zа-яё])(?:нужен|нужна|нужны|need)\\s+(?:(?:мне|нам|твой|твоя|ваш|ваша|the|your)\\s+)?${SECRET_WORD}`, 'iu')
// Named in the ask or an option, singular, and not as a feature or an object of a decision ("восстановление пароля", "secret manager", "хранить токен", "дать токену доступ", "по паролю").
const NAMED = /(?<![a-zа-яё_])(?<!(?:ли|без|по|сброс|сброса|сбросить|сбрось|восстановление|восстановления|показать|показывать|хранить|храним|ротировать|дать|выдать|убрать|удалить|отозвать|перевыпустить|заменить|замаскировать|reset|forgot|show|store|rotate|hash|give|revoke|replace|remove|delete|mask) )(парол[ьяю](?![а-яё])|password(?![\s-]+(?:reset|rules|policy|length|manager|hash|field|based))|passwd|токен(?:а|ом|у)?(?![а-яё])|token(?![a-z]| (?:refresh|budget|limit|count|usage))|секрет(?:а|ом|у)?(?![а-яё])|secret(?![a-z]| (?:manager|field|store))|api[-_ ]?key|(?:stripe|access|private|ssh|signing|license) key|ключ(?:а|ом|у)? (?:от|для|к)\s|пин-код|credential|учётн[а-я]* данн|учетн[а-я]* данн)/iu
const RUN = '(?:запусти|выполни|прогони|подними|перезапусти)(?:те)?(?![а-яё])|(?:запустишь|выполнишь|прогонишь|поднимешь|перезапустишь)|(?:можешь|сможешь|можете|сможете)\\s+(?:[а-яё]+\\s+)?(?:запустить|выполнить|прогнать|поднять|перезапустить)|\\b(?:re)?(?:run|start)\\b|\\b(?:execute|launch|running)\\b'
const BY = '(?<![а-яё])сам(?![а-яё])|самостоятельно|вручную|у себя|yourself|by hand|manually|on your (?:machine|side)'
const BYHAND = new RegExp(`(?:${RUN})[^?!\\n]{0,60}(?:${BY})|(?:${BY})[^?!\\n]{0,30}(?:${RUN})|(?:можешь|сможешь|можете|сможете)\\s+(?:${BY})\\s+(?:запустить|выполнить|прогнать|поднять|перезапустить)`, 'iu')
// The question itself says the step is the person's: his own dev server, window, terminal or account, or that the chat cannot start it.
// The owner's rule is "ask me to start what you cannot start"; a question that only names a script or a command carries none of this.
const VALUE_OF = /(?<![a-zа-яё])(?:какой|какая|какие|какое|какую|каков[а-яё]*|what|which)(?![a-zа-яё])/iu
const OWN =/(?<![а-яё])(?:твой|твоя|твоё|твое|твоём|твоем|твоей|твои|твоих)\s+(?:сервис|окн|терминал|cmd|консол|dev|vite|приложени|процесс|сервер|браузер|аккаунт)|запускаешь (?:его|её|это|их) ты|не могу (?:сам |его )?(?:запустить|поднять|выполнить)|only you|your (?:own )?(?:service|terminal|window|app|process|dev server|server|account|browser)|(?:can'?t|cannot) (?:start|run|launch)/iu
export function asksSelf(questions: unknown): boolean {
  return qsOf(questions).some((q) => {
    const labels = optsOf(q).map((o) => str(o?.label))
    const t = [str(q?.question), ...labels].join('\n')
    const ask = lastSentence(str(q?.question))
    // A secret merely named in a longer ask sentence or a label ("Убрать GH_TOKEN", "Только по паролю") is a decision about it;
    // a short bare ask or a question about its value ("Какой пароль у postgres на staging?") is a request.
    const short = words(ask).length <= 6
    return SECRET.test(t) || asksEnv(t) || NEED.test(t) || (BYHAND.test(t) && !OWN.test(str(q?.question))) || (short && ENV_RE.test(ask)) || ((short || VALUE_OF.test(ask)) && NAMED.test(ask)) || BARE_KEY.test(ask) || labels.some((s: string) => NAMED.test(s) || BARE_KEY.test(s))
  })
}

// A stake: the question's own ask (its last sentence) or an option label proposes an act that stays the person's, matched
// at a word start. Matched anywhere, evidence did it: "коммит 2026-11-05" in a description, "force" inside
// TWILIO_SIGNATURE_ENFORCE [M76]. A stake question skips the behaviour gate.
const ACT = /(?<![a-zа-яё0-9_])(push|пуш|запуш|merge|мерж|смерж|влить|влей|депло|задепло|deploy|релиз|release|tag\b|delet|удал(?!ос|ас|ся)|убра|убер|сотр(?!удн)|стере(?!о)|стёр|стерл|очист|почист|корзин|wipe|eras|overwrit|перезапи|reset|сброс|revert|rollback|откат|force|оплат|pay\b|payment|купи|purchase|денег|деньг|money|\$|€|₽|prod\b|прод[еуа]?(?![а-яё])|продакшен|sign in|log in|войди|залогин|restart|перезапус|kill|pid\b|send|email|письм|отправ)/iu
// "Отправить разработчику" is a route the agent offers beside a product choice, not a send the question is about.
const LABEL_ACT = new RegExp(ACT.source.replace('|send|email|письм|отправ', ''), 'iu')
export const stakedOne = (q: Q): boolean => ACT.test(lastSentence(str(q?.question))) || optsOf(q).some((o) => LABEL_ACT.test(str(o?.label)))

// How the product or code should behave is not asked on a name or a grep: "сначала Reactivate" rested on a wrapper's name
// while the rule it wrapped allowed only Disenrolled, and "запрещать везде" broke working pages [M76]. Such a question
// carries what an investigation found; the hook message is fresh at call time, where a rule from session start is 300k tokens back.
export const BEHAVIOUR =
  'Not asked yet: this asks how the product or code should behave. First run one read-only investigation (an Explore agent, ' +
  'Sonnet high): every caller of the code each option changes (menus, other apps, API, crons); `git log -S`/`-L` for each ' +
  'side (who, when, why); real usage (a read-only count, or "не посчитано: <why>"); what each option breaks for a user. ' +
  'Open every function a claim rests on: a name is not a check. Put what you found in the question in 3-5 plain lines, mark ' +
  'anything unchecked "не проверено", then ask again with metadata {"source": "investigated: callers: ...; history: ...; usage: ..."}.' + NOT_DROPPED
// Not "что делать / что делаем": a plain decision (a Spotify update, the weekend plan, HTML reports) asks it too, 8 of 8 hits [M85].
const BEHAVES = /(?<![a-zа-яё])(как (должн|правильно|делать|сделать|быть|забирать|тестировать|закрываем|растягивать|встаёт|встает)|должн|должен|что верно|чем чинить|насколько|как задумано|так задумано|это дефект|запрещ|запрет|разреш|ограничива|скрыва|скрыть|оставля|хранить|should|behav|allow|refuse|block)/iu
// A stake question is the person's whatever it asks; the gate is for the rest.
export function behaviour(questions: unknown): boolean {
  return qsOf(questions).some((q) => !stakedOne(q) && BEHAVES.test([lastSentence(str(q?.question)), ...optsOf(q).map((o) => str(o?.label))].join('\n')))
}
export function investigated(meta: unknown): boolean {
  const m = fieldsOf(meta)
  const src = /^\s*investigated\s*:([\s\S]*)$/iu.exec(str(m['source']))
  const t = must([str(m['investigated']), src ? must(src[1]) : ''].sort((a, b) => b.length - a.length)[0])
  return t.trim().length >= 80 && /(caller|вызыва|вызов|кто зов|callers|menu|меню)/iu.test(t) && /(git|histor|истори|коммит|commit)/iu.test(t) && /(usage|count|посчит|prod|прод|used|использ)/iu.test(t)
}

// An option that holds the check ("Сначала я смотрю логи", "Запретить, сначала посчитать") asks the person to approve work
// the agent could do now; the question then rests on what it has not looked at.
export const DEFERRED =
  'Not asked yet: an option puts off a check ("сначала посмотрю / посчитаю"). That check is part of the question: do it now, ' +
  'then ask again with its result in the question text.' + NOT_DROPPED
// The agent's own voice ("сначала я смотрю", "сначала посчитать"); an option in the person's voice ("сначала посмотрю превью") is theirs.
const DEFERS = /сначала,?\s+(я\s+(смотр|посмотр|провер|гляну|сверю|посчита|изуч|разбер|выясн)|посчитать|проверить,? (ошибк|есть ли|сколько)|посмотреть,? (логи|есть ли|сколько))|first,?\s+i('ll| will)?\s+(check|look|verify|count)/iu
export function defers(questions: unknown): boolean {
  return qsOf(questions).some((q) => optsOf(q).some((o) => DEFERS.test(`${str(o?.label)}\n${str(o?.description)}`)))
}

export function pointsAbove(questions: unknown): boolean {
  return qsOf(questions).some((q) => { const t = str(q?.question); return ABOVE.test(t) && !/#local_[0-9a-f-]{8,}|https?:\/\/|claude:\/\//iu.test(t) })
}

// Lower-case words, ё read as е; "keep going/on" is a go-on verb, a bare "keep" (keep them?) is a decision. Explicit letter ranges: without the `u` flag `\w` and `\b` do not see Cyrillic.
const words = (s: string): string[] => s.toLowerCase().replace(/ё/gu, 'е').replace(/\bkeep (going|on)\b/gu, 'continue').split(/[^a-zа-я0-9]+/u).filter(Boolean)
const set = (s: string): Set<string> => new Set(s.split(' '))

// The go-on verbs: the question needs one.
const GO = /^(продолж|довест|довед|довод|додел|дожат|дожм|возобнов|приступ|continu|proceed|carry|finish|resume|ahead$|дальше$)/u
// Words that add nothing to "go on?": who, the rest of the work, the next wave.
const FILL = set('я мы мне нам ли ну так и а с со до к конца конец все это эту этот эти тут здесь сейчас по плану их его ее ' +
  'хочешь хотите чтобы можно нужно надо мне ' +
  'i we me you should shall can may want would like do to the a an with on go going it this that these them all everything ' +
  'rest remaining up now ahead here next of and')
const FILL_STEM = /^(работ|задач|пункт|шаг|волн|следующ|остальн|оставш|начат|част|flow|task|item|step|wave|round|batch|part|work|thing)/u
const YESW = set('да ага ок ok okay yes yep yeah sure давай конечно хорошо please go ahead do it')
const NOW = set('нет no не сейчас надо стоп stop пауза pause позже потом later not now хватит enough подожди wait hold off ' +
  'остановись остановиться here здесь end')
const NOTE = set('recommended рекомендую рекомендуется рекомендовано')
// A stake anywhere in the question, its context or an option: it stays the person's however it is worded.
const STAKE = /(\bpush|пуш|merge|мерж|смерж|деплой|deploy|релиз|release|\btag\b|delet|\bremove|\bwipe|\beras|\boverwrit|(?<![а-я])(удал(?!ос|ас|ся)|убер|убра|сотр(?!удн)|стере(?!о)|стёр|стерл|очист|очищ|сброс|сброш|откат|откач|перезапи|снес|закоммич|задепло)|почист|почищ|подчист|подчищ|деплою|\brevert|\brollback|\broll back|\bdrop\b|\brm\b|reset|force|оплат|\bpay\b|payment|купи|purchase|\$|€|₽|credit|кредит|cost|стоит|потрат|spend|prod\b|прод(?![а-яё])|продакшен|облак|cloud|нов[а-я]* (чат|сесси|координатор)|new (chat|session|coordinator)|handoff|хенд|relaunch|перезапус|перезагруз|restart|reboot|другом (чате|аккаунте)|another (chat|account)|ceiling|\blimit|лимит|budget|бюджет|overnight|на ночь|ночью|чиним|почин|\bfix|исправ|kill|убить|убей|install|установ|send|отправ|email|письм|commit|коммит|migrat|миграц|(?<!\b0 |\bno |\bzero |\bбез |\bнет )(\bfail|\berror|ошибк)|\bbroke\b|\bbroken|(?<![а-я])(упал|пада|слома|войди|залогин|нажми)|\bsign in\b|\blog in\b|\bclick)/iu
// What a context (header, option description, wrap_up recap) may name to keep the ask: a step ahead. Status words
// ("fixed 12", "nothing committed", "0 failed") are what a recap reports, so they are not here.
const AHEAD = /(\bpush|пуш|merge|мерж|деплой|deploy|релиз|release|delet|почист|почищ|подчист|подчищ|деплою|\brevert|\brollback|\broll back|(?<![а-я])(очист|очищ|сброс|сброш|откат|откач)|\bremove|\bwipe|\boverwrit|(?<![а-я])удал(?!ос|ас|ся)|\bpay\b|payment|money|оплат|деньги|prod\b|прод(?![а-яё])|продакшен|\bsign in\b|войди|restart|relaunch|перезапус|нов[а-я]* (чат|сесси)|new (chat|session)|\bsend|email|отправ)/iu

const filler = (w: string): boolean => FILL.has(w) || FILL_STEM.test(w) || /^\d+$/u.test(w)

// The question sentence: from the sentence end before the last "?" (". " with a space, so "app.ts" stays whole) to it.
function lastSentence(s: string): string {
  const q = s.lastIndexOf('?')
  if (q < 0) return s
  let i = q - 1
  while (i >= 0 && !('.!?\n'.includes(must(s[i])) && (s[i] === '\n' || /\s/u.test(s[i + 1] ?? ' ')))) i--
  return s.slice(i + 1, q + 1)
}

// An option that is only a yes ("Да, доводи (Recommended)") or only a not-now ("Нет, стоп"); null when it says more.
function reply(label: string): 'yes' | 'no' | null {
  const w = words(label).filter((x) => !NOTE.has(x))
  if (!w.length) return null
  const kind = YESW.has(must(w[0])) || GO.test(must(w[0])) ? 'yes' : NOW.has(must(w[0])) ? 'no' : null
  return kind && w.every((x) => YESW.has(x) || NOW.has(x) || GO.test(x) || filler(x)) ? kind : null
}

// True when the question asks only whether to keep going (see the top of the file).
export function onlyContinue(question: unknown, options: unknown, context = ''): boolean {
  if (typeof question !== 'string' || !isList(options) || question.length > 4000) return false
  const ask = words(lastSentence(question))
  if (ask.length > 25 || !ask.some((w) => GO.test(w)) || !ask.every((w) => GO.test(w) || filler(w))) return false
  const labels = options.filter((o): o is string => typeof o === 'string')
  if (STAKE.test(question) || AHEAD.test(str(context)) || labels.length !== options.length || labels.some((o) => STAKE.test(o))) return false
  const kinds = labels.map(reply)
  return kinds.includes('yes') && kinds.every((k) => k !== null)
}

type Opt = { label?: unknown; description?: unknown }
type Q = { question?: unknown; header?: unknown; options?: unknown }
type Act = { label?: unknown; action?: unknown }
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
// What a dialog or a box holds is only known to be JSON: each question, option and button is read field by field, and
// what is not an object reads as empty.
const optsOf = (q: Q): Opt[] => (isList(q.options) ? q.options.map((o): Opt => (isRecord(o) ? { label: o['label'], description: o['description'] } : {})) : [])
const qsOf = (questions: unknown): Q[] => (isList(questions) ? questions.map((q): Q => (isRecord(q) ? { question: q['question'], header: q['header'], options: q['options'] } : {})) : [])
const actsOf = (actions: unknown): Act[] => (isList(actions) ? actions.map((a): Act => (isRecord(a) ? { label: a['label'], action: a['action'] } : {})) : [])
const sourceOf = (meta: unknown): string => str(isRecord(meta) ? meta['source'] : undefined)

// The 1-based numbers of the continue-only questions in an AskUserQuestion input. Labels are judged as replies; the
// header and the option descriptions only carry a stake ("Удалит 4 папки").
export function continueQuestions(questions: unknown): number[] {
  return qsOf(questions).flatMap((q, i) => {
    const opts = optsOf(q)
    return onlyContinue(str(q.question), opts.map((o) => str(o.label)), [str(q.header), ...opts.map((o) => str(o.description))].join(' ')) ? [i + 1] : []
  })
}

// wrap_up: an ask whose buttons are all replies (an app action such as commit or create_pr is a real step).
export function continueBox(ask: unknown, actions: unknown, recap = ''): boolean {
  if (typeof ask !== 'string' || !ask.trim() || !isList(actions) || actsOf(actions).some((a) => str(a.action))) return false
  // A box with no buttons, or a bare "Продолжить?", is the same yes/no question.
  return onlyContinue(ask, actions.length ? actsOf(actions).map((a) => str(a.label)) : ['Да', 'Нет'], recap)
}

// How a question reads to a person who opens the task for the first time: the owner's complaint six times in 30 days
// (11-07 .. 11-30: a deploy question that never said the chat had SSH access, how long the server would be down, or that a
// second copy needs no downtime, and a wrap_up box with the chat's own label "(без WARP)" he had never seen). Two checks on
// shape, no jargon count (too many false positives). MAKARASTY_ASK_SHAPE=off drops them and the free-text watch below; MAKARASTY_SCREEN=off does too (it is the switch of every pre-ask check).
export const NO_COST =
  'Not asked: this question puts a real step to the person (deploy, prod, merge to main, restart, delete, migration, a server) and never says what it costs them. ' +
  'Rewrite it for someone who opens this task for the first time, as short lines, not a paragraph: the first line is the decision in plain words; ' +
  'then one line each for why, what the chat has that they may not remember (only if it changes the answer), and what it costs or risks: downtime and how long, ' +
  'what stops working, whether they must be there. How to undo it goes in the option that takes the step; options say what happens to them, with the other way ' +
  'when there is one (a second copy, no downtime). One decision per question: a side task is its own question.' + NOT_DROPPED
export const UNSEEN = 'Not asked: the end-of-turn question names a term the person has not seen in this chat: '
export const UNSEEN_TAIL = '. Say in words what it is (or drop it), or put it in the recap first; a label, file, branch or flag you made up is not theirs to know. Then call wrap_up again.'
// The act: deploy, prod, a merge into main or master, a restart, a delete, a migration, a step on a server. "Перезапустил"
// (done, past tense) and a bare "server" are not it; the question must propose the act.
const SHAPE_ACT = /(?<![a-zа-яё0-9_])(?:выкат|деплой|деплою|задеплои|deploy|production|prod(?![a-z])|прод(?:акшен[а-яё]*|е|у|а|ом)?(?![а-яё])|перезапуст(?:ить|им|ю|ите|и(?![а-яё]))|перезапуск(?![а-яё])|перезагруз|restart|reboot|удал(?:ить|им|ю|ите|яем|ение|и(?![а-яё]))|delete|drop (?:table|database)|wipe|миграци|migrat|на сервер(?:е|у)?(?![а-яё])|on the server|ssh(?![a-z]))/iu
const MERGE = /(?<![a-zа-яё0-9_])(?:merge|мерж|смерж|слит|слить|слей|влит|влить|влей|слия|слиян)/iu
const TRUNK = /(?<![a-zа-яё0-9_-])(?:main|master|мейн|мастер)(?![a-zа-яё0-9_-])/iu
// A word that tells the person what the step costs or whether it can be taken back. Bounded: "сейчас", "часть" are not "час".
const COST = /(?<![a-zа-яё])(?:простой(?![а-яё])|простои|простоя|даунтайм|downtime|недоступн|не будет (?:работать|доступ)|перестан|остановит|минут|секунд|час(?:а|ов|у|е)?(?![а-яё])|сутк|откат|вернуть|вернём|обратим|необратим|отмен(?:ить|а)|не затронет|не сломается|ничего не (?:сломается|пропадёт|потеряется)|без остановки|потер|корзин|бэкап|backup|копи[яюи]|резервн|undo|revert|roll ?back|undone|irreversible|reversible|unavailable|outage|minutes?|hours?|seconds?|won'?t affect|nothing (?:breaks|is lost)|can be (?:undone|restored)|\$\d|\d\s?(?:₽|руб|€|usd))/iu
// What the question proposes: its text and its labels. An option description may name prod or a server as what it reads, so it only counts toward the cost.
const proposed = (q: Q): string => [str(q?.question), ...optsOf(q).map((o) => str(o?.label))].join('\n')
const described = (q: Q): string => optsOf(q).map((o) => str(o?.description)).join('\n')
const stepTaken = (t: string): boolean => SHAPE_ACT.test(t) || (MERGE.test(t) && TRUNK.test(t))
// A step proposed in `t` (the question and its labels) with no word on its cost in `t` or in `more` (option descriptions, a wrap_up recap).
export const noCost = (t: string, more = ''): boolean => stepTaken(t) && !COST.test(`${t}\n${more}`)
// The 1-based numbers of the questions of a dialog that propose a step and never name its cost.
export function costless(questions: unknown): number[] {
  return qsOf(questions).flatMap((q, i) => (noCost(proposed(q), described(q)) ? [i + 1] : []))
}
// A question read at a glance (owner, 2026-12-02: two dialogs of about 900 characters, one paragraph each, opening «N3 из
// проверки безопасности (замечание 07)» and «Замечания 41 и 42», «вначале должно быть что-то ценное сразу»). Limits: [M99].
// A wall of text or internal numbering no longer refuses the dialog: 22% of 7 days' AskUserQuestion calls were refused and
// re-written (median 11.5 s each) while he waited for the dialog to become clickable (owner, 2026-12-11). The dialog is
// shown and the hint rides on its answer as a tool-result context note: no refusal, no extra turn, no Stop block.
export const WALL_HINT =
  'Style note, the dialog was shown as written: this question reads as a wall of text. Next time make the first line the decision in plain words, answerable from that line alone, ' +
  'then at most four short lines, one thought each (why, with one number and what it compares; what it costs or risks; what is not checked). Details go in the text above the dialog.'
export const REF_HINT = ' is internal numbering the person did not write. Next time name the thing in plain words (not «замечание 41», but «медленная страница шаблонов»).'
export const REF_TAIL = ' is internal numbering the person did not write: name the thing in plain words instead (not «замечание 41», but «медленная страница шаблонов»), then ask again.' + NOT_DROPPED
// 99% of 750 questions (11-18..12-02) were one line: a short one may stay so, a long one needs a short head line.
// Old-corpus refusal: total > 700 is 2.7% of shown questions and holds all five he called walls (866-1085 chars).
const SHORT_MAX = 350
const FIRST_MAX = 200
const TOTAL_MAX = 700
// «замечание 41», «пункт 07», «находка 5», «item 3», «N3», «№12», «#12». A bare number with a unit («5 секунд») is not one.
// Case-sensitive N: «n8n» is a product, not a reference. «PR #123» and «issue #12» are outside numbers, not the chat's own.
const REF = /(?<![\p{L}\p{N}_])(?:(?:[Зз]амечани|[Пп]ункт|[Нн]аходк|[Ii]tem|[Ff]inding|[Tt]ask|[Ii]ssue)\p{L}*\s?(?:№\s?)?\d+|(?:N|№|(?<!(?:PR|pr|[Ii]ssue|[Pp]ull)\s?)#)\s?\d+)(?![\p{N}])/gu
// A reference is the same when its word stem and number are («замечанием 41» in his message covers «Замечание 41»).
const refKey = (r: string): string => { const m = /^(\p{L}*)\D*(\d+)$/u.exec(r.trim()); return m ? `${(m[1] ?? '').toLowerCase().slice(0, 5)}${Number(m[2])}` : r.toLowerCase() }
export function refsOf(text: string, seen: string): string[] {
  const known = new Set([...seen.matchAll(REF)].map((m) => refKey(m[0])))
  return [...new Set([...text.matchAll(REF)].map((m) => m[0]))].filter((r) => !known.has(refKey(r)))
}
// A short numbered or bulleted line is a list the question needs (12 branches to delete), not prose: it does not count.
const LIST_LINE = /^\s*(?:\d{1,2}[.)]|[-•*])\s.{0,110}$/u
// The 1-based numbers of the questions that read as a wall: too much text, or a long one with no short first line.
export function walls(questions: unknown): number[] {
  return qsOf(questions).flatMap((q, i) => {
    const t = str(q.question).trim()
    const first = t.split(/\n/u)[0] ?? ''
    const prose = t.split(/\n/u).filter((l) => !LIST_LINE.test(l)).join('\n').length
    return prose > TOTAL_MAX || (prose > SHORT_MAX && first.length > FIRST_MAX) ? [i + 1] : []
  })
}
// A Latin or ALLCAPS word, a dotted or hyphenated name (update.sh, update-2026-11) or a backticked token in a wrap_up ask.
// The person has seen a term when the recap, a button or one of his last messages holds it; the rest is the chat's own.
const COMMON = new Set(['git', 'github', 'commit', 'push', 'claude', 'the', 'and', 'for', 'yes', 'ask'])
export function unseenTerms(ask: string, seen: string): string[] {
  const ticked = [...ask.matchAll(/`([^`\n]{1,60})`/gu)].map((m) => (m[1] ?? '').trim())
  const rest = ask.replace(/`[^`\n]*`/gu, ' ')
  const bare = [...rest.matchAll(/(?<![A-Za-z0-9_])[A-Za-z][A-Za-z0-9_]*(?:[.-][A-Za-z0-9_]+)*/gu)].map((m) => m[0]).filter((t) => t.length >= 3 && !COMMON.has(t.toLowerCase()))
  const hay = seen.toLowerCase()
  return [...new Set([...ticked, ...bare])].filter((t) => t !== '' && !hay.includes(t.toLowerCase()))
}

// A declaration, not a const: past an import the engine follows `$` only into one, and turn-end.ts imports from here.
async function shapeOn($: { env: { get(k: string): Promise<string | undefined> } }): Promise<boolean> {
  return (await $.env.get('MAKARASTY_ASK_SHAPE')) !== 'off' && (await $.env.get('MAKARASTY_SCREEN')) !== 'off'
}

// A free-text answer to a stake question: the person typed something that is none of the options and does not say yes or
// no ("про WARP: убери его логи"). The chat must say what it understood and ask again before it acts; a chat that
// then ran a deploy, a merge, a restart or a delete is sent back at the Stop, once.
const YESNO = /(?<![a-zа-яё])(?:да|yes|нет|no|ага|ок|ok|давай|не надо|не нужно|не стоит|пока нет)(?![a-zа-яё])/iu
const ACTED = /\b(?:git\s+(?:merge|push|pull)|ssh|scp|rsync|docker(?:[ -]compose)?\s+(?:up|down|restart|rm)|kubectl|pm2|systemctl|rm\s+-|migrate)\b|update\.sh|deploy|Remove-Item/iu
const norm = (s: string): string => s.trim().toLowerCase()
// The answers of a dialog that match no option label (a multi-select joins its labels with ", ") and say neither yes nor no.
export function freeAnswers(questions: unknown, answers: unknown): { question: string; answer: string }[] {
  if (!isRecord(answers)) return []
  const given = answers
  return qsOf(questions).flatMap((q) => {
    const question = str(q?.question), answer = str(given[question]).trim()
    if (!answer || !(stepTaken(proposed(q)) || stakedOne(q))) return []
    const labels = optsOf(q).map((o) => norm(str(o?.label)))
    if (labels.includes(norm(answer)) || answer.split(/\s*,\s*/u).every((a) => labels.includes(norm(a)))) return []
    return YESNO.test(answer) ? [] : [{ question, answer }]
  })
}

// A refused ask still needs the person, or one line saying the chat settled it. Of 75 chains of refused asks 11-06..11-20,
// 3 lost a question outright (6 in all, 4 of them one dialog its chat forgot while the investigation the refusal asked for
// ran) [M85]. `ledger` (registered right after loop-guard, so it sees every guard's refusal) notes each refused dialog or
// end-of-turn ask by call id, prompt count and session; a later passing ask, or a question line the chat writes after the
// refused call, covers it. The rest goes back to the chat from the plugin's one Stop hook (gates.ts), at most once a turn.
type Msg = { role: string; text: string; toolUses?: readonly { tool_use_id?: string }[] }
type Refusal = { question: string; why: string; id: string; turn: number; session: string }
type Open = { question: string; answer: string; turn: number; session: string; acted: string }
// elsewhere: the last end-of-turn question, when his next typed prompt was not a button or a plain yes/no (2026-12-02:
// of 20 replies about something else, 11 questions were never asked again nor decided aloud [M99]).
type Elsewhere = { question: string; answer: string; session: string }
export type Ledger = { refused: Refusal[]; open: Open[]; sentBack: boolean; elsewhere?: Elsewhere | undefined }
export const freshLedger = (): Ledger => ({ refused: [], open: [], sentBack: false })
const ledgerNow = freshLedger()
// Five-letter stems, so a re-ask in other word forms ("сессий" / "сессии") still matches; numbers stay whole (PR 41 / PR 42).
// The inbox's "<project> · <chat title>: " tag is dropped first: every question it relays from one chat carries it.
const core = (s: string): string => s.replace(/^[^:?\n]{2,80} · [^:?\n]{2,120}:\s+/u, '')
const stems = (s: string): string[] => [...new Set(words(core(s)).filter((w) => w.length > 3 || (/^\d+$/u.test(w) && w.length > 1)).map((w) => w.slice(0, 5)))]
// Whether a question was asked is decided only by what reaches the person as a question: a passing ask, or a written line
// with "?". Narration, status and decision lines never clear one, however many of its words they reuse ("Закоммитил в
// makarasty-claude (master)"); a wrong reminder costs one continuation, a wrong clear loses the question [M85].
// A shown ask is judged against the shorter side (a re-ask often cuts a long question to a line) but needs four shared
// stems (all of a shorter question's), so "Какой вариант лучше?" covers no long question.
export const COVER = 0.5
export function covers(text: string, question: string): boolean {
  const q = stems(question)
  if (!q.length) return words(question).length > 0 && ` ${words(text).join(' ')} `.includes(` ${words(question).join(' ')} `)
  const t = new Set(stems(text))
  const hits = q.filter((w) => t.has(w)).length
  return hits >= Math.min(q.length, 4) && hits / Math.max(Math.min(q.length, t.size), Math.min(q.length, 4)) >= COVER
}
export function saidIn(text: string, question: string): boolean {
  return text.split(/\n+/u).some((line) => line.includes('?') && covers(line, question))
}
// A re-worded retry (an earlier call) replaces its earlier wording when most stems are shared. At 0.75 the replay's real
// retries stayed as duplicates (up to 6 lines for 3 questions); below 0.6 short look-alikes merge ("...сообщений?" / "...отчётов?").
export const RETRY = 0.6
const same = (a: string, b: string): boolean => {
  const x = new Set(stems(a)), y = stems(b)
  const both = y.filter((w) => x.has(w)).length
  return both > 0 && both / (x.size + y.length - both) >= RETRY
}
export function noteRefusal(st: Ledger, questions: readonly string[], deny: string, id = '', turn = 0, session = ''): void {
  const why = must(deny.replace(/^Not asked( yet)?: /u, '').split(/(?<=[.!?])\s/u)[0]).slice(0, 160)
  // A re-worded retry (an earlier call, most stems shared) replaces its earlier wording; one dialog's questions never
  // replace each other, and two questions that only share a prefix ("5056_life_lines-app · Флит отчётов: ...") both stay.
  const fresh = questions.filter((q) => q.trim())
  st.refused = st.refused.filter((r) => !fresh.some((q) => same(q, r.question)))
  for (const question of fresh) st.refused.push({ question, why, id, turn, session })
}
// Each shown question on its own as well as the whole (the options' text would outweigh a re-ask cut to one line); a recap
// is a line the person reads, not a question, so it is judged as one.
export function notePassed(st: Ledger, asks: readonly string[], said = ''): void {
  st.refused = st.refused.filter((r) => !asks.some((t) => covers(t, r.question)) && !(said && saidIn(said, r.question)))
  st.open = st.open.filter((o) => !asks.some((t) => covers(t, o.question)) && !(said && saidIn(said, o.question)))
  if (st.elsewhere && (asks.some((t) => covers(t, st.elsewhere?.question ?? '')) || (said !== '' && covers(said, st.elsewhere.question)))) st.elsewhere = undefined
}
// At a Stop: the question his prompt did not answer, unless this turn's text took it up (asked again, or said which way
// it went: any line sharing its words). Once; the slot empties.
export function elsewhereAtStop(st: Ledger, msgs: readonly Msg[], last = '', session = ''): Elsewhere | undefined {
  const e = st.elsewhere
  st.elsewhere = undefined
  if (!e || e.session !== session) return undefined
  // Only what this turn wrote, after his prompt: the earlier turn's own text holds the question's words.
  const from = msgs.findLastIndex((m) => m.role === 'user' && m.text.includes(e.answer.slice(0, 60)))
  const said = `${msgs.slice(from + 1).filter((m) => m.role === 'assistant').map((m) => m.text).join('\n')}\n${last}`
  return said.split(/\n+/u).some((line) => covers(line, e.question)) ? undefined : e
}
export function elsewhereReminder(e: Elsewhere): string {
  return `Not finished: your last turn asked the person «${e.question.slice(0, 300)}», and his next message was not one of its buttons: «${e.answer.slice(0, 200)}». ` +
    'If that message answered it, say in one line which way it went. If it was about something else, the question is still open: ask it again now in the end-of-turn box, or say in one line which option you took and why.'
}
// A free-text answer to a stake question stays open until a later ask covers it or the chat writes the question again.
export function noteFree(st: Ledger, free: readonly { question: string; answer: string }[], turn = 0, session = ''): void {
  for (const f of free) st.open.push({ ...f, turn, session, acted: '' })
}
// A command that deploys, merges, restarts or deletes, run while a free-text answer is open: the chat acted without a yes.
export function noteActed(st: Ledger, command: string): void {
  if (!ACTED.test(command)) return
  for (const o of st.open) if (!o.acted) o.acted = command.trim().replace(/\s+/gu, ' ').slice(0, 120)
}
// At a Stop: the open answers whose chat ran such a command and never wrote the question again. The list empties.
export function actedAtStop(st: Ledger, msgs: readonly Msg[], last = '', turn = 0, session = ''): Open[] {
  const said = `${msgs.filter((m) => m.role === 'assistant').map((m) => m.text).join('\n')}\n${last}`
  const left = st.open.filter((o) => o.acted !== '' && o.turn === turn && o.session === session && !saidIn(said, o.question))
  st.open = []
  return left
}
export function openReminder(left: readonly Open[]): string {
  return 'Not finished: the person answered ' + left.map((o) => `«${o.question.length > 200 ? `${o.question.slice(0, 200)}…` : o.question}» with his own words, not an option: «${o.answer.slice(0, 200)}»; then this turn ran \`${o.acted}\``).join('; and ') +
    '. His words are not a yes. Say in one line what you understood and ask again with AskUserQuestion, one option for each reading, before going further. ' +
    'A general "продолжай / доведи до конца" is not a yes to a deploy, a merge to main, a restart or a delete. If it is already done, tell him plainly what was done and how to undo it.'
}
// At a Stop: this turn's refusals that nothing after their call covered. A refusal from an earlier prompt (an aborted or
// failed turn) or another conversation (/clear) is dropped: the person was there or the turn is gone. The ledger empties.
export function leftAtStop(st: Ledger, msgs: readonly Msg[], last = '', turn = 0, session = ''): Refusal[] {
  const at = (id: string): number => (id ? msgs.findIndex((m) => m.toolUses?.some((u) => u.tool_use_id === id) === true) : -1)
  const left = st.refused.filter((r) => {
    if (r.turn !== turn || r.session !== session) return false
    const i = at(r.id)
    const after = i >= 0 ? msgs.slice(i + 1).filter((m) => m.role === 'assistant').map((m) => m.text).join('\n') : ''
    return !saidIn(`${after}\n${last}`, r.question)
  })
  st.refused = []
  return left
}
export function reminder(left: readonly Refusal[]): string {
  const one = left.length === 1
  return `Not finished: ${one ? 'a question' : `${left.length} questions`} this turn tried to ask the person ${one ? 'was' : 'were'} refused by a guard and never reached them:\n` +
    left.map((r, i) => `${i + 1}. «${r.question.length > 300 ? `${r.question.slice(0, 300)}…` : r.question}» (refused: ${r.why})`).join('\n') +
    '\nFor each: ask it again now, fixed the way the refusal said, or write it in your last message as one plain numbered line ' +
    '(what you need from the person, the options, your pick). If you settled it yourself, one line on what you decided and why. ' +
    'Do not tell the person a check refused it (they never saw the refusal), and do not ask them to answer with numbers from a list: name the things.'
}
type Session = { session: { messages(): Promise<readonly Msg[]>; turns(): Promise<number>; id(): Promise<string> } }
async function where($: Session): Promise<[number, string]> {
  return [await $.session.turns().catch(() => -1), await $.session.id().catch(() => '')]
}
// Once a turn: a Stop that comes back after this hook's own block (stop_hook_active) ends the turn whatever is left, so a chat
// that keeps re-wording into new refusals cannot loop. gates.ts calls askStopSeen on every Stop, before the checks that may
// send the turn back first, so the mark never outlives its turn and a Stop sent back by another check still gets this one.
export function askStopSeen(e: { stop_hook_active?: boolean }): void {
  if (e.stop_hook_active !== true) ledgerNow.sentBack = false
}
export async function askStop($: { env: { get(k: string): Promise<string | undefined> } } & Session, e: { last_assistant_message?: string }): Promise<string | undefined> {
  if (!ledgerNow.refused.length && !ledgerNow.open.length && !ledgerNow.elsewhere) return undefined
  if (ledgerNow.sentBack || (await $.env.get('MAKARASTY_ASK_GUARD')) === 'off') { ledgerNow.refused = []; ledgerNow.open = []; ledgerNow.elsewhere = undefined; return undefined }
  const [turn, session] = await where($)
  const msgs = await $.session.messages().catch(() => [])
  const left = leftAtStop(ledgerNow, msgs, e.last_assistant_message ?? '', turn, session)
  const acted = actedAtStop(ledgerNow, msgs, e.last_assistant_message ?? '', turn, session)
  const dropped = elsewhereAtStop(ledgerNow, msgs, e.last_assistant_message ?? '', session)
  if (!left.length && !acted.length && !dropped) return undefined
  ledgerNow.sentBack = true
  return [...(left.length ? [reminder(left)] : []), ...(acted.length ? [openReminder(acted)] : []), ...(dropped ? [elsewhereReminder(dropped)] : [])].join('\n\n')
}
const askTexts = (qs: readonly Q[]): string[] => [...qs.map((q) => str(q.question)), qs.map((q) => [str(q.question), ...optsOf(q).map((o) => `${str(o.label)} ${str(o.description)}`)].join('\n')).join('\n')]
// Everything after next(e): a throw there must not run the dialog twice, so nothing here may throw.
async function record($: Session, r: { deny?: string | undefined; isError?: boolean | undefined }, id: unknown, refused: () => string[], shown: () => string[], said = ''): Promise<void> {
  try {
    if (r.deny === undefined) { if (r.isError !== true) notePassed(ledgerNow, shown(), said); return }
    const [turn, session] = await where($)
    noteRefusal(ledgerNow, refused(), r.deny, str(id), turn, session)
  } catch { /* the ledger is advice: a failure leaves the call's own result alone */ }
}
export const ledger: Register = (on) => {
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const r = await next(e)
    if (str(field(e, 'agentId')) !== '') return r
    const qs = qsOf(field(e, 'questions'))
    await record($, r, field(e, 'tool_use_id'), () => { const cont = new Set(continueQuestions(qs)); return qs.filter((_, n) => !cont.has(n + 1)).map((q) => str(q.question)) }, () => askTexts(qs))
    // After the passing ask has cleared what it covers: a stake question answered in his own words stays open.
    try {
      const answers = field(field(r, 'result'), 'answers')
      if (!('deny' in r) && await shapeOn($)) {
        const [turn, session] = await where($)
        noteFree(ledgerNow, freeAnswers(qs, answers), turn, session)
      }
    } catch { /* the ledger is advice */ }
    return r
  })
  on('tool.call', { tool: /^(Bash|PowerShell|mcp__terminal__run_in_terminal)$/u }, async (_$, e, next) => {
    const r = await next(e)
    if (!('deny' in r)) noteActed(ledgerNow, str(field(e, 'command')))
    return r
  })
  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const r = await next(e)
    const i = fieldsOf(e)
    if (str(i['agentId']) !== '') return r
    const acts = actsOf(i['actions'])
    await record($, r, i['tool_use_id'], () => (continueBox(str(i['ask']), acts, str(i['recap'])) ? [] : [str(i['ask'])]), () => (str(i['ask']).trim() ? [str(i['ask'])] : []), str(i['recap']))
    if (r.deny === undefined && r.isError !== true) lastAsk = str(i['ask']).trim() ? { ask: str(i['ask']).trim(), labels: acts.map((a) => str(a.label)), session: await where($).then((w) => w[1]).catch(() => '') } : undefined
    return r
  })
  // His next typed prompt after an end-of-turn question: a button press or a plain yes/no answers it; anything else may be
  // about another thing, and the question stays open until this turn asks it again or says which way it went.
  on('prompt.submit', { text: /[\s\S]*/u }, async ($, e, next) => {
    const asked = lastAsk
    const typed = e.origin.kind === 'composer' || e.origin.kind === 'bridge'
    if (asked !== undefined && typed && e.turnId === undefined) {
      lastAsk = undefined
      try {
        const session = (await $.session.id().catch(() => ''))
        if (asked.session === session && !answersAsk(e.text, asked.labels) && (await $.env.get('MAKARASTY_ASK_GUARD')) !== 'off') ledgerNow.elsewhere = { question: asked.ask, answer: e.text.trim(), session }
      } catch { /* the ledger is advice */ }
    }
    return next(e)
  }).catch((_$, e, next) => next(e))
}
let lastAsk: { ask: string; labels: string[]; session: string } | undefined
// A button sends its label as the prompt; a short yes, no or a number answers a yes/no or a numbered choice.
export function answersAsk(text: string, labels: readonly string[]): boolean {
  const t = norm(text)
  if (labels.some((l) => norm(l) !== '' && (t === norm(l) || t.startsWith(`${norm(l)} `) || t.startsWith(`${norm(l)},`)))) return true
  return t.split(/\s+/u).length <= 3 && (YESNO.test(t) || /^\d{1,2}[.)]?$/u.test(t))
}

// The one question a turn ends with: the box's `ask`, or the last line of the answer in a chat without the box (turn-end.ts).
// `recap` is what the person reads with it. With no box (`actions` undefined) only a term in backticks counts as unseen: over
// 122 last-line questions (12-13..12-22) the bare words it flagged were PDF, Excel and his own projects' names [M141].
export async function boxRefusal($: { env: { get(k: string): Promise<string | undefined> }; session: { messages(): Promise<readonly Msg[]> } }, ask: string, actions: unknown, recap: string): Promise<string | undefined> {
  if ((await $.env.get('MAKARASTY_ASK_GUARD')) === 'off') return undefined
  const acts = actsOf(actions)
  if (asksArchive(ask, actions)) return ARCHIVE
  if (continueBox(ask, actions === undefined ? [] : actions, recap)) return BOX
  if (!ask.trim() || !(await shapeOn($))) return undefined
  const labels = acts.map((a) => str(a.label)).join('\n')
  if (noCost(`${ask}\n${labels}`, recap)) return NO_COST
  // What the person has seen: the recap, the buttons, his last messages (a failed read leaves the recap and buttons).
  const said = (await $.session.messages().catch(() => [])).filter((m) => m.role === 'user').slice(-3).map((m) => m.text).join('\n')
  const unseen = unseenTerms(ask, `${recap}\n${labels}\n${said}`).filter((t) => actions !== undefined || ask.includes(`\`${t}\``))
  if (unseen.length) return `${UNSEEN}${unseen.slice(0, 5).map((t) => `«${t}»`).join(', ')}${UNSEEN_TAIL}`
  const refs = refsOf(`${ask}\n${labels}`, `${recap}\n${said}`)
  return refs.length ? `${refs.slice(0, 5).map((t) => `«${t}»`).join(', ')}${REF_TAIL.replace('then ask again', 'then call wrap_up again')}` : undefined
}

// The owner, 2026-12-24, about two question screenshots a chat had saved on his Desktop: «Это не должно так работать», every
// chat asks him in a format of its own. A picture for a question is shown in the chat; the Desktop holds the report skill's pages.
export const LOOSE_PICTURE =
  'Not sent: this picture lies loose on the Desktop. Save it in your scratchpad and send it from there, and move the Desktop copy you made to ' +
  'the Recycle Bin; pictures of a question are shown in the chat, followed by one AskUserQuestion with the same numbers. Many screens or ' +
  'decisions go on one page of the makarasty-tools:report skill. A copy stays on the Desktop only when the person asked for it there.'
export const loosePicture = (files: unknown): boolean => isList(files) && files.some((f) => /[\\/]Desktop[\\/][^\\/]+\.(?:png|jpe?g|webp|gif)$/iu.test(str(f)))

export const register: Register = (on) => {
  on('tool.call', { tool: 'SendUserFile' }, async ($, e, next) =>
    e.tool === 'SendUserFile' && loosePicture(e.files) && (await $.env.get('MAKARASTY_ASK_GUARD')) !== 'off' ? { deny: LOOSE_PICTURE } : next(e),
  ).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (e.tool !== 'AskUserQuestion' || (await $.env.get('MAKARASTY_ASK_GUARD')) === 'off') return next(e)
    if (pointsAbove(e.questions)) return { deny: ELSEWHERE }
    if (sendsToChat(e.questions)) return { deny: OTHER_CHAT }
    if (holdsCommand(e.questions)) return { deny: COMMAND }
    if (asksSelf(e.questions)) return { deny: SELF }
    const meta: unknown = e.metadata
    if ((await $.env.get('MAKARASTY_SCREEN')) !== 'off' && !continueQuestions(e.questions).length && !/^inbox(:|$)/u.test(sourceOf(meta))) {
      if (defers(e.questions)) return { deny: DEFERRED }
      if (behaviour(e.questions) && !investigated(meta)) return { deny: BEHAVIOUR }
    }
    const n = continueQuestions(e.questions)
    if (n.length && n.length === e.questions.length) return { deny: MESSAGE }
    if (n.length) return { deny: `${MESSAGE} Ask the other questions again without question ${n.join(', ')}.` }
    // A question the inbox relays from another chat already passed this check there.
    const shape = (await shapeOn($)) && !/^inbox:/u.test(sourceOf(meta))
    // Before the wall and numbering checks: their refusals sent the LifeLines cleanup ask of 2026-12-09 to prose with numbers.
    if (shape && typedPick(e.questions)) return { deny: TYPED_PICK }
    const bare = shape ? costless(e.questions) : []
    if (bare.length) return { deny: `${NO_COST} (question ${bare.join(', ')})` }
    if (!shape) return next(e)
    const wall = walls(e.questions)
    // His last three messages and the chat's own last one (a numbered list just above the dialog explains its numbers).
    const msgs = await $.session.messages().catch(() => [])
    const said = [...msgs.filter((m) => m.role === 'user').slice(-3), ...msgs.filter((m) => m.role === 'assistant').slice(-1)].map((m) => m.text).join('\n')
    const refs = refsOf(qsOf(e.questions).map((q) => `${str(q.question)}\n${optsOf(q).map((o) => `${str(o.label)} ${str(o.description)}`).join('\n')}`).join('\n'), said)
    // Owner, 2026-12-11: «Откуда я знаю, кто сам и кто ты?». At most two notes ride on one dialog; the actor note goes first.
    const actor = actorHint(qsOf(e.questions).flatMap(optsOf))
    const hints = [...(actor ? [actor] : []), ...(wall.length ? [`${WALL_HINT} (question ${wall.join(', ')})`] : []), ...(refs.length ? [`${refs.slice(0, 5).map((t) => `«${t}»`).join(', ')}${REF_HINT}`] : [])].slice(0, 2)
    if (!hints.length) return next(e)
    // Nothing below may throw: the catch below would run the dialog a second time.
    const r = await next(e)
    return r.deny === undefined && r.isError !== true ? { ...r, context: [...(r.context ?? []), hints.join('\n')] } : r
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'mcp__ccd_turn__wrap_up' }, async ($, e, next) => {
    const i = fieldsOf(e)
    const deny = await boxRefusal($, str(i['ask']), i['actions'] ?? [], str(i['recap']))
    if (deny !== undefined) return { deny }
    // The buttons are options too: a bare «сам» or «я» on one leaves the person guessing who acts.
    const actor = (await $.env.get('MAKARASTY_ASK_GUARD')) !== 'off' && (await shapeOn($)) ? actorHint(actsOf(i['actions'])) : ''
    const r = await next(e)
    return actor && r.deny === undefined && r.isError !== true ? { ...r, context: [...(r.context ?? []), actor] } : r
  }).catch((_$, e, next) => next(e))
}
