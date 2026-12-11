// An option the person must pick from has to say who acts. Owner, 2026-12-11, on the options «Применю сам» / «Примени ты» /
// «Рисуем на старых деталях»: «Откуда я знаю, кто сам и кто ты? Кто ты? Я, ты или кто?». He approved a check that works in
// most languages and catches the «ты» itself, and an option that names the actor («Claude применяет», «агент этого чата
// чинит», «ты запускаешь у себя»). Hint only, like the wall and numbering notes of 1.20.144.
//
// A bare actor is a subject pronoun (I, you, we and their cases), a reflexive intensifier (сам, selbst) or a first/second
// person verb of a short list of common actions. Possessives (мой, твой, my, your, tu) never fire: «твой файл» does not say
// who acts. A named actor anywhere in the same option (Claude, agent, chat, session) or a place («у себя», «on your
// machine») silences it. Lowercase «tu» (Spanish possessive) and «du» (French «of the») are not matched alone: they would fire
// on every «tu archivo» and «du fichier»; the Italian/French/Portuguese «tu» is the known gap.

const L = '\\p{L}\\p{N}_'
// Not inside a word, a path, a domain or a hyphenated name (socket.io, I/O, to-do).
const PRE = `(?<![${L}./-])`
const POST = `(?![${L}/-]|\\.[${L}])`
const word = (alts: string): string => `${PRE}(?:${alts})${POST}`

const PRONOUNS = [
  // Russian, Ukrainian
  'я', 'мне', 'меня', 'ты', 'тебе', 'тебя', 'вы', 'вам', 'вас', 'мы', 'нам', 'нас',
  'мені', 'мене', 'ти', 'тобі', 'ми', 'ви',
  'сам(?:а|и|ому|им)?(?!\\s+(?:собой|по\\s+себе))', 'самі',
  // English
  'me', 'myself', 'you(?:[\'’](?:ll|re|ve|d))?', 'yourself', 'yourselves', 'we(?:[\'’]ll)?', 'let[\'’]s', 'ourselves', 'us',
  // German
  'ich', 'mich', 'mir', 'dich', 'selbst', 'wir', 'uns',
  // Spanish, Portuguese, Italian, French, Polish
  'yo', 'tú', 'nosotros', 'nosotras', 'eu', 'você', 'voce', 'mim', 'nós', 'io', 'noi', 'je', 'moi', 'toi', 'nous', 'moi-même', 'toi-même',
  'ty', 'mnie', 'tobie', 'ciebie', 'sami', 'sama',
].join('|')
const PRONOUN = new RegExp(word(PRONOUNS), 'iu')
// «I» only as a capital and not after «Phase»: a numeral or a variable elsewhere; «j'applique» (French).
const EN_I = new RegExp(`(?<!(?:Phase|Stage|Part|Step|Wave|Level|Plan|Tier|Type|Class|Vol|Volume|Option) )${PRE}I(?:['’](?:ll|m|d|ve))?${POST}`, 'u')
const FR_J = new RegExp(`(?<![${L}])j['’](?=[${L}])`, 'iu')
// «du» is German «you» after a conjunction or a capital, French «of the» everywhere else.
const DE_DU = new RegExp(`${PRE}Du${POST}|${PRE}(?:[Uu]nd|[Oo]der|[Dd]ann|[Oo]b|[Ww]enn|[Dd]ass|[Ww]eil|[Aa]ber|[Kk]annst|[Mm]usst|[Ss]ollst|[Ww]illst|[Mm]ach|[Ss]ag|[Ll]ass) du${POST}`, 'u')

// Verb stems of what a chat or a person would do; the ending decides the person (1st, 2nd singular, 1st plural).
const RU_STEMS = 'примен|сдела|дела|запущ|запуст|запуска|исправ|исправл|поправ|поправл|почин|чин|удал|добав|добавл|созда|напиш|отправ|отправл|запуш|пуш|закоммич|коммич|смерж|мерж|верн|возвращ|откач|откатыва|провер|посмотр|смотр|перезапущ|перезапуска|настро|настраива|установ|установл|подготов|подготавл|залив|обнов|обновл|постав|поставл|убер|убира|остав|оставл|выкач|выкат|сним|меня|заменя|собер|собира|пересобер|прогон|прогоня|выполн|выполня|сохран|сохраня|скопиру|копиру|перенес|переимен|переименову|выбер|рису|нарису|перерису|перерисов|рисов|запиш|записыва|включ|выключ|откро|закро|опубликову|раскат|разверн|развёрн|переделыва|передела'
const RU_END = 'ю|у|аю|яю|ешь|ишь|ёшь|аешь|яешь|ем|им|ём|аем|яем'
const RU_FORMS = 'создам|создашь|создадим|заменю|заменим|заменишь'
const UK_STEMS = 'застосу|зроб|зробл|запущ|запуст|виправ|виправл|видал|дода|створ|напиш|відправ|відправл|перевір|налашт|встанов|підготу|залив|поверн|відкоч|прибер|онов|оновл|малю|перероб|збер|скопі|перенес|вибер|запиш'
const UK_END = 'ю|у|аю|яю|ую|еш|иш|єш|їш|аєш|яєш|емо|имо|ємо|аємо|яємо|ім'
const VERB = new RegExp(`${PRE}(?:(?:${RU_STEMS})(?:${RU_END})|${RU_FORMS}|(?:${UK_STEMS})(?:${UK_END}))${POST}`, 'iu')

// Who acts is named: the assistant side, or the place of the person's own machine.
const NAMED = new RegExp([
  `${PRE}(?:claude|клод|agent|агент|assistant|ассистент|асистент|asistente|assistente|subagent|субагент|воркер|worker|координатор|coordinator|чат|chat|czat|сесси|session|sesión|sessão|sitzung|sesja|сеанс)[${L}]*`,
  `${PRE}(?:bot|бот)${POST}`,
  // «ты сам у себя», «you yourself on your machine»: where says who.
  `(?<![${L}])(?:у себе|у себя|на своей машине|на своём компьютере|на твоей машине|на твоём компьютере|на твоїй машині|on your (?:machine|side|end|computer|laptop|pc|box)|on my (?:machine|side)|bei dir|auf deinem (?:rechner|computer)|en tu (?:máquina|ordenador|equipo|computadora)|chez toi|sur ta machine|sur ton (?:ordinateur|poste)|u siebie|u ciebie|na swoim komputerze|na twoim komputerze|na sua máquina|no seu computador|sul tuo (?:computer|pc))(?![${L}])`,
].join('|'), 'iu')

/** The first bare actor word of one option's text, or '' when the option names who acts or has none. */
export function bareActor(text: string): string {
  if (!text || NAMED.test(text)) return ''
  for (const re of [EN_I, FR_J, DE_DU, PRONOUN, VERB]) {
    const m = re.exec(text)
    if (m) return m[0]
  }
  return ''
}

export const ACTOR_HINT =
  'Style note, the dialog was shown as written: an option does not say who acts, so the person must guess who «сам», «ты», «я», «you», «I» or «we» is: '
export const ACTOR_TAIL =
  '. Next time name the actor in the option: «Claude применяет», «агент этого чата чинит», «ты запускаешь у себя» (the place says it is the person), «Claude applies it», «you run it on your machine».'

type Opt = { label?: unknown; description?: unknown }
const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** The hint for options that leave the actor bare, or '' (at most three options are named). */
export function actorHint(options: readonly Opt[]): string {
  const hits = options.flatMap((o) => {
    const w = bareActor(`${text(o.label)}\n${text(o.description)}`)
    const label = text(o.label).trim()
    return w ? [`«${label.length > 60 ? `${label.slice(0, 57)}...` : label}» («${w}»)`] : []
  })
  return hits.length ? `${ACTOR_HINT}${hits.slice(0, 3).join(', ')}${ACTOR_TAIL}` : ''
}
