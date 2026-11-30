// strings.mts - every word the person sees on a phone channel (Telegram now, others later), in the language of his profile.
// One table, no markup in it: a renderer (render.mts for Telegram HTML) puts the layout around these texts, so a second
// channel is another renderer over the same keys. `{name}` is filled from the vars of t(). No imports: the hooks module
// (tools/hooks/telegram.ts) and Node (notify.mjs, inbox.mjs) both load the compiled file.
//
// The language is the profile's own line (<config dir>/makarasty/profile.md): "Language: Russian" gives ru, anything else
// or no profile gives en. Add a language: one more object below, and one test in notify-selftest for it.

export const STRINGS: Record<'en' | 'ru', Record<string, string>> = {
  en: {
    hidden: '[hidden]',
    more: '❔ Details',
    kindAsk: 'question', kindChoice: 'yes/no', kindCard: 'card',
    ageMin: '{n} min', ageH: '{n} h',
    cardQuestion: 'Start "{title}"?',
    moreQuestions: '{n} more in the same window: answer in the inbox on the computer',
    cardNote: 'start it from the inbox on the computer',
    // notify.mjs: the finish line and its kin
    setupHint: 'Telegram is not connected yet: ask any chat "set up notifications" (it runs "notify.mjs setup")',
    late: 'not delivered in time, finished at {time} UTC',
    elapsedHM: '{h} h {m} min', elapsedM: '{m} min',
    paused: 'paused: background jobs are still running ({n})',
    resumed: 'the chat was restarted',
    done: 'done', doneQ: 'done, with a question for you',
    failed: 'failed on an error{elapsed}: {error}. Open the chat to continue.',
    unknown: 'unknown',
    waiting: 'waiting for you{elapsed}: {message}',
    connectedTitle: 'Claude Code on {host} is connected.',
    connectedBody: 'Chat questions with buttons and the results you asked for will arrive here. Write in plain words what you need.',
    testLine: 'check from {host}: Telegram works',
    // telegram.ts: taps, replies, commands
    ackClosed: 'Already closed',
    ackExplain: 'Writing the explanation...',
    ackAnsweredApp: 'Already answered in the app',
    ackTaken: 'Got it, sending to the chat',
    outAnsweredApp: 'answered in the app',
    outAnsweredPc: 'answered on the computer',
    outClosed: 'closed',
    outStale: 'out of date',
    outAlready: '{pick} (already answered)',
    outNotSent: '{pick} (not sent: {why})',
    outFailed: 'failed',
    // one question of several: answer the rest now, this one later; a multi-select question: tick, then Done
    later: '⏭ Later',
    laterAnswer: 'Later: the person will look at this one himself when he can. Go on with the other answers; do not wait for this one and do not ask it again now.',
    outLater: 'later',
    ackLater: 'Later: the other answers go on',
    done1: '✅ Done',
    noneSelected: 'nothing selected',
    whichQuestion: 'This fits questions of different chats: reply to the one you mean (swipe it left), so it goes to the right chat.',
    queued: 'In the queue: finishing your previous message first, this one is next.',
    jobFailed: 'The job ended without a result: open its session on the computer to see why.',
    jobOpened: 'It is open in the app as a chat of the same name: you can go on there.',
    helpTitle: 'What the bot does',
    helpQuestions: 'chat questions arrive here: tap a button, or answer in your own words (a reply to the message, or just your next message)',
    helpMore: '"❔ Details" explains the question; a reply that is a question goes to the inbox',
    helpAny: 'write anything in plain words: a question, a task, "send a screenshot of the desktop", "add a task to Obsidian", "start a chat in project X"; pictures, files, voice notes, stickers, forwards and replies are understood; the answer, a picture, a video or a voice note comes back here; "on dev2: ..." answers on that account',
    helpNote: 'Telegram keeps messages for a bot for a day: if the computer is off longer, the old ones are lost.',
    statusWaiting: 'Waiting for an answer: {n}',
    statusCard: 'card "{title}"',
    inboxUp: 'the inbox is running on the computer',
    inboxDown: 'the inbox is not running: a background inbox will answer messages',
    explainHint: 'Not clear? Reply to this message with a question.',
    explainNone: 'No explanation: the chat has left the inbox. Reply to this message with a question.',
    // inbox.mjs: the headless turn
    limitAll: 'Every account hit its usage limit. The earliest to reset is {name}, at {time}. Your messages wait here: I answer them after that.',
    failTimeout: 'I could not answer in time: the turn ran over {min} min and was stopped. Write again, or split the task.',
    failCrash: 'I could not answer: the background assistant failed to run ({why}). Write again or open the inbox on the computer.',
    failSend: 'The answer was ready but could not be sent to Telegram: it is kept, and I retry.',
    viaAccount: 'answered by account {name}',
    viaAccountFallback: 'answered by account {name}: {first} is at its limit until {time}',
    offlineShort: 'The computer was off for {h} h: answering what came meanwhile.',
    offline: 'The computer was unreachable for {h} h: what you wrote earlier than a day ago, Telegram did not keep.',
  },
  ru: {
    hidden: '[скрыто]',
    more: '❔ Подробнее',
    kindAsk: 'вопрос', kindChoice: 'да/нет', kindCard: 'карточка',
    ageMin: '{n} мин', ageH: '{n} ч',
    cardQuestion: 'Запустить «{title}»?',
    moreQuestions: 'ещё {n} в том же окне: ответ в инбоксе на компьютере',
    cardNote: 'запуск из инбокса на компьютере',
    setupHint: 'Telegram is not connected yet: ask any chat "настрой уведомления" (it runs "notify.mjs setup")',
    late: 'не дошло вовремя, готово было {time} UTC',
    elapsedHM: '{h} ч {m} мин', elapsedM: '{m} мин',
    paused: 'пауза: ещё идут фоновые задачи ({n})',
    resumed: 'чат перезапускался',
    done: 'готово', doneQ: 'готово, есть вопрос к тебе',
    failed: 'упал на ошибке{elapsed}: {error}. Открой чат, чтобы продолжить.',
    unknown: 'неизвестно',
    waiting: 'ждёт тебя{elapsed}: {message}',
    connectedTitle: 'Claude Code на {host} подключён.',
    connectedBody: 'Сюда придут вопросы чатов с кнопками и итоги, о которых ты просил. Пиши обычным текстом, что нужно.',
    testLine: 'проверка с {host}: Telegram работает',
    ackClosed: 'Уже закрыто',
    ackExplain: 'Пишу пояснение…',
    ackAnsweredApp: 'Уже отвечено в приложении',
    ackTaken: 'Принято, отправляю в чат',
    outAnsweredApp: 'отвечено в приложении',
    outAnsweredPc: 'отвечено на компьютере',
    outClosed: 'закрыто',
    outStale: 'устарело',
    outAlready: '{pick} (уже было отвечено)',
    outNotSent: '{pick} (не отправлено: {why})',
    outFailed: 'не получилось',
    later: '⏭ Позже',
    laterAnswer: 'Позже: посмотрю сам, когда смогу. Продолжай по остальным ответам, этот не жди и сейчас не переспрашивай.',
    outLater: 'позже',
    ackLater: 'Позже: остальные ответы идут дальше',
    done1: '✅ Готово',
    noneSelected: 'ничего не выбрано',
    whichQuestion: 'Подходит к вопросам разных чатов: ответь реплаем на нужный (свайп влево), чтобы ушло в тот чат.',
    queued: 'В очереди: доделываю прошлое сообщение, это следующее.',
    jobFailed: 'Задача закончилась без результата: открой её сессию на компьютере, чтобы посмотреть почему.',
    jobOpened: 'Открыта в приложении чатом с тем же именем: там можно продолжить.',
    helpTitle: 'Что умеет бот',
    helpQuestions: 'вопросы чатов приходят сюда: нажми кнопку или ответь своими словами (ответом на сообщение или просто следующим сообщением)',
    helpMore: '«❔ Подробнее» — пояснение к вопросу; ответ вопросом на сообщение — спросит инбокс',
    helpAny: 'пиши что угодно обычным текстом: вопрос, задачу, «скинь скриншот экрана», «создай задачу в Obsidian», «запусти чат в проекте X»; понимаю картинки, файлы, голосовые, стикеры, пересылки и ответы на сообщения; ответ, картинка, видео или голосовое придут сюда; «на dev2: ...» — ответит с того аккаунта',
    helpNote: 'Telegram хранит сообщения для бота сутки: если компьютер выключен дольше, старое пропадёт.',
    statusWaiting: 'Ждут ответа: {n}',
    statusCard: 'карточка «{title}»',
    inboxUp: 'инбокс на компьютере работает',
    inboxDown: 'инбокс не запущен: на сообщения ответит фоновый инбокс',
    explainHint: 'Непонятно — ответь на это сообщение вопросом.',
    explainNone: 'Пояснения нет: чат ушёл из инбокса. Ответь на это сообщение вопросом.',
    limitAll: 'Лимит у всех аккаунтов. Раньше всех сбросится {name}, в {time}. Сообщения ждут здесь: отвечу после сброса.',
    failTimeout: 'Не успел ответить: ход шёл больше {min} мин и был остановлен. Напиши ещё раз или раздели задачу.',
    failCrash: 'Не смог ответить: фоновый помощник не запустился ({why}). Напиши ещё раз или открой инбокс на компьютере.',
    failSend: 'Ответ был готов, но не ушёл в Telegram: он сохранён, пробую снова.',
    viaAccount: 'ответил аккаунт {name}',
    viaAccountFallback: 'ответил аккаунт {name}: {first} в лимите до {time}',
    offlineShort: 'Компьютер был выключен {h} ч: отвечаю на то, что пришло за это время.',
    offline: 'Компьютер был недоступен {h} ч: что ты писал раньше, чем за сутки, Telegram не сохранил.',
  },
}

/** 'ru' when the profile's `Language:` line names Russian ("Language: Russian, plain and short", "Язык: русский"), else 'en'. */
export function langOf(profileText: string | undefined): 'en' | 'ru' {
  const v = /(?:language|язык)\s*:\s*([^\n.,;]*)/iu.exec(profileText ?? '')?.[1] ?? ''
  return /russian|русск|^\s*ru\s*$/iu.test(v) ? 'ru' : 'en'
}

/** The text for `key` in `lang`, `{name}` filled from `vars`; a language or key that is missing falls back to en, then to the key. */
export function t(lang: string | undefined, key: string, vars: Record<string, string | number> = {}): string {
  const table: Record<string, Record<string, string> | undefined> = STRINGS
  const s = table[lang ?? 'en']?.[key] ?? STRINGS.en[key] ?? key
  return s.replace(/\{(\w+)\}/gu, (all: string, k: string) => (k in vars ? String(vars[k]) : all))
}
