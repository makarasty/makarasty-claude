"use strict";
// The page runtime of every page the report skill builds: a decision page ("decide"), a done-work page ("report") or a
// plain explanation ("text"). It runs in the browser, inlined into the page after the player, so it is a plain script: no
// imports, no exports. The build (src/tsconfig.page.json) compiles it to page.js beside report.mts, which inlines that.
//
// The page contract (report.mts writes it, this reads it, tools/skills/report/page-check.mts probes it):
//   <body data-kind="decide|report|text" data-chat data-account [data-media="<folder prefix>"]>
//   <div id="app"> is filled here: top bar, masthead, summary strip, the questions.
//   <script type="application/json" id="meta">  {kind, title (the kind label), doc (the h1), lead (HTML), notes {n: line},
//     poster {file: seconds}, media {file as written in the ask block: data: URI}}
//   <script type="text/plain" class="ask-src">  one per chat: ```ask <chat> | <account> and its lines, "</" written "<\/"
//   <div id="rest">  the prose after the questions, then <details class="proof">; moved after the last question here.
// The day page (data-kind="day", day.mts) holds many chats' reports instead: one <section data-chat data-title data-kind
//   data-project data-at hidden> each, with its own meta (script.sec-meta), ask blocks and prose (.sec-rest). It is drawn as a list
//   on the left and one change at a time on the right; an answer is kept under its section's id, never under its place.
// Questions are numbered through the whole page; each keeps its chat. The grammar of an ask block is FORMS.md's.
// A decision of the owner's, 2026-12-10: the page's own words are English, the chats' text keeps its language.
(() => {
    /* ---------- helpers ---------- */
    const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
    const strMap = (v) => {
        const out = {};
        if (isRec(v))
            for (const [k, x] of Object.entries(v))
                if (typeof x === 'string')
                    out[k] = x;
        return out;
    };
    const numMap = (v) => {
        const out = {};
        if (isRec(v))
            for (const [k, x] of Object.entries(v))
                if (typeof x === 'number')
                    out[k] = x;
        return out;
    };
    const str = (v) => (typeof v === 'string' ? v : '');
    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the element type, as querySelector's own parameter does
    const $ = (s, r = document) => r.querySelector(s);
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- same as $
    const $$ = (s, r = document) => [...r.querySelectorAll(s)];
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- same as $
    function need(s, r = document) {
        const e = r.querySelector(s);
        if (e === null)
            throw new Error(`the page lost its ${s}`);
        return e;
    }
    const kidsOf = (e, k) => {
        if (k === null || k === undefined || k === false)
            return;
        if (Array.isArray(k)) {
            for (const x of k)
                kidsOf(e, x);
            return;
        }
        if (typeof k === 'string' || typeof k === 'number')
            e.appendChild(document.createTextNode(String(k)));
        else
            e.appendChild(k);
    };
    function h(tag, attrs, ...kids) {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs ?? {})) {
            if (v === null || v === undefined || v === false)
                continue;
            if (k === 'class')
                e.className = String(v);
            else if (k === 'style')
                e.style.cssText = String(v);
            else if (typeof v === 'function')
                e.addEventListener(k.slice(2), v);
            else
                e.setAttribute(k, v === true ? '' : String(v));
        }
        for (const c of kids)
            kidsOf(e, c);
        return e;
    }
    const ICON = {
        check: '<path d="M3 8.5l3.2 3.2L13 4.8"/>',
        chev: '<path d="M4 6l4 4 4-4"/>',
        left: '<path d="M10 3.5L5.5 8 10 12.5"/>',
        right: '<path d="M6 3.5L10.5 8 6 12.5"/>',
        circle: '<circle cx="8" cy="8" r="5.6"/>',
        square: '<rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2"/>',
        grow: '<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9"/>',
        shrink: '<path d="M13.5 6.5h-4v-4M2.5 9.5h4v4M9.5 6.5L14 2M6.5 9.5L2 14"/>',
        swap: '<path d="M3 5.5h9.5M10 3l2.5 2.5L10 8M13 10.5H3.5M6 8l-2.5 2.5L6 13"/>',
        minus: '<path d="M3.5 8h9"/>',
        plus: '<path d="M3.5 8h9M8 3.5v9"/>',
        back: '<path d="M6.5 3.5L3 7l3.5 3.5M3.5 7h6a3.2 3.2 0 010 6.4H7"/>',
        note: '<path d="M3 4h10M3 8h10M3 12h6"/>',
        mic: '<rect x="5.8" y="1.8" width="4.4" height="7.6" rx="2.2"/><path d="M3.2 7.6a4.8 4.8 0 009.6 0M8 12.4v2"/>',
    };
    const icon = (n, cls = '') => {
        const s = h('span', { class: 'ico ' + cls, 'aria-hidden': 'true' });
        s.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;
        return s;
    };
    const clickable = (e) => (e.currentTarget instanceof HTMLElement ? e.currentTarget : null);
    const elOf = (t) => (t instanceof Element ? t : null);
    /* ---------- the contract ---------- */
    const BASE = document.body.dataset['media'] ?? '';
    const readVoice = (v) => (isRec(v) && str(v['key']) !== '' ? { port: num(v['port'], 0), key: str(v['key']), start: str(v['start']) } : null);
    const readMeta = (el) => {
        const raw = JSON.parse(el?.textContent ?? '{}');
        const m = isRec(raw) ? raw : {};
        return { kind: str(m['kind']), title: str(m['title']), doc: str(m['doc']), lead: str(m['lead']), notes: strMap(m['notes']), poster: numMap(m['poster']), dpr: numMap(m['dpr']), media: strMap(m['media']), voice: readVoice(m['voice']) };
    };
    const META = readMeta(document.getElementById('meta'));
    const REPORT = META.kind === 'report';
    const DAY = META.kind === 'day';
    const SECS = [];
    const VIEWS = [];
    let openAt = -1;
    // Two reports of one day may name a file alike, so each section's media carry the section's own prefix.
    let PRE = '';
    // A file named in an ask block is inlined in meta.media under that name; a folder prefix on the body is the fallback.
    const mediaUrl = (file) => META.media[file] ?? BASE + file;
    const MODES = [['one', 'One'], ['side', 'Side by side'], ['curtain', 'Curtain'], ['overlay', 'Overlay'], ['diff', 'Difference']];
    const MODE_NAME = (m) => MODES.find((x) => x[0] === m)?.[1];
    const isMode = (m) => typeof m === 'string' && MODE_NAME(m) !== undefined;
    const PAIR = new Set(['curtain', 'overlay', 'diff']);
    const LET = 'ABCDEFGHIJ';
    const FPS = 25;
    // Upscaling a screenshot more than this blurs its text; 1:1 shows the real pixels.
    const MAXUP = 1.5;
    // Zoom on top of the fitted size, for screens too small to read (owner 2026-12-10: «зум, чтобы можно было увеличивать
    // именно элемент с картинками»; browser zoom cannot do it, the viewer refits to the window).
    const ZMAX = 4;
    const ZSTEP = 1.25;
    /* ---------- parse (the ask grammar) ---------- */
    // A path may hold spaces and one level of parentheses ("a (1).png"); a trailing "title" is dropped. The same pattern as report.mts.
    const IMG = /!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+?)(?:\s+"[^"]*")?\)/gu;
    function parseShot(cap, raw, cx) {
        const [name = '', hash = ''] = raw.split('#');
        const file = PRE + name;
        const sh = { cap, file, marks: [], dpr: 0, kind: 'img', cx, fw: 0, fh: 0, ok: false, nw: 0, nh: 0, dur: 0, w: 0, h: 0, poster: 0 };
        for (const kv of hash.split('&')) {
            const i = kv.indexOf('=');
            if (i < 0)
                continue;
            const k = kv.slice(0, i);
            const v = kv.slice(i + 1);
            if (k === 'dpr')
                sh.dpr = +v || 0;
            if (k === 'w')
                sh.fw = +v || 0;
            if (k === 'h')
                sh.fh = +v || 0;
            if (k === 'box') {
                sh.marks = v.split(';').filter(Boolean).map((s, n) => {
                    const j = s.indexOf(':');
                    const c = s.slice(0, j < 0 ? undefined : j).split(',').map(Number);
                    return { n: n + 1, x1: c[0] ?? 0, y1: c[1] ?? 0, x2: c[2] ?? 0, y2: c[3] ?? 0, label: j < 0 ? '' : s.slice(j + 1).trim() };
                });
            }
        }
        // The density the build read from a PNG's name or header (meta.dpr) is the fallback of a shot with no #dpr=.
        if (sh.dpr === 0)
            sh.dpr = META.dpr[file] ?? 1;
        sh.kind = /\.(mp4|webm|mov)$/iu.test(file) ? 'video' : /\.(gif|webp)$/iu.test(file) ? 'anim' : /\.html?$/iu.test(file) ? 'frame' : 'img';
        return sh;
    }
    // "a | b | c" split outside backticks, `\|` kept as a bar: the same rule report.mts checks at build time.
    function splitBar(s) {
        const out = [];
        let cur = '';
        let code = false;
        for (let i = 0; i < s.length; i++) {
            const c = s.charAt(i);
            if (c === '`')
                code = !code;
            if (!code && c === '|' && s.charAt(i - 1) !== '\\') {
                out.push(cur);
                cur = '';
                continue;
            }
            cur += c;
        }
        out.push(cur);
        return out.map((x) => x.trim().replace(/\\\|/gu, '|'));
    }
    function blankOpt(label, i) {
        return { label, what: '', rec: false, level: '', why: '', facts: [], details: [], own: [], shots: [], i, ref: false, k: 0, letter: '', today: false, title: label, pickLabel: '' };
    }
    function parseAsk(src, chat, first, sec = 0, before = first - 1) {
        const info = { name: '', account: '' };
        const qs = [];
        let q = null;
        let o = null;
        let cx = -1;
        for (const raw of src.replace(/\r/gu, '').split('\n')) {
            if (raw.trim() === '')
                continue;
            let m = raw.match(/^```ask\s*(.*)$/u);
            if (m !== null) {
                const [t = '', a = ''] = (m[1] ?? '').split('|').map((s) => s.trim());
                info.name = t;
                info.account = a;
                continue;
            }
            if (raw.startsWith('```'))
                continue;
            m = raw.match(/^\?([+=]?)\s+(.+)$/u);
            if (m !== null) {
                q = { n: first + qs.length, num: before + qs.length + 1, sec, chat, type: m[1] === '+' ? 'multi' : m[1] === '=' ? 'rank' : 'one', title: (m[2] ?? '').trim(), ctx: '', more: [], cases: [], media: [], opts: [], cols: [], hasShots: false, stack: 0, v: null };
                qs.push(q);
                o = null;
                cx = -1;
                continue;
            }
            if (q === null)
                continue;
            m = raw.match(/^~\s*(.+)$/u);
            if (m !== null) {
                q.cases.push((m[1] ?? '').trim());
                cx = q.cases.length - 1;
                continue;
            }
            m = raw.match(/^([*-])\s+(.+)$/u);
            if (m !== null) {
                const p = splitBar(m[2] ?? '');
                const lv = p[2] ?? '';
                const j = lv.indexOf(':');
                o = blankOpt(p[0] ?? '', q.opts.length);
                o.what = p[1] ?? '';
                o.rec = m[1] === '*' && q.type === 'one';
                o.level = j < 0 ? lv : lv.slice(0, j).trim();
                o.why = j < 0 ? '' : lv.slice(j + 1).trim();
                q.opts.push(o);
                continue;
            }
            if (o !== null && /^\s+=/u.test(raw)) {
                const t = raw.replace(/^\s+=\s*/u, '');
                const j = t.indexOf(':');
                o.facts.push(j < 0 ? [t.trim(), ''] : [t.slice(0, j).trim(), t.slice(j + 1).trim()]);
                continue;
            }
            if (o !== null && /^\s+>/u.test(raw)) {
                o.details.push(raw.replace(/^\s+>\s?/u, ''));
                continue;
            }
            if (/^\s*!\[/u.test(raw)) {
                for (const mm of raw.matchAll(IMG)) {
                    const file = mm[2] ?? '';
                    if (file.trim() === '-')
                        continue;
                    if (o === null)
                        q.media.push(parseShot(mm[1] ?? '', file, Math.max(cx, 0)));
                    else
                        o.own.push(parseShot(mm[1] ?? '', file, 0));
                }
                continue;
            }
            if (raw.startsWith('>') && o === null) {
                q.more.push(raw.replace(/^>\s?/u, ''));
                continue;
            }
            if (o === null && q.ctx === '')
                q.ctx = raw.trim();
        }
        return { chat: info, qs };
    }
    /* A bare «Вернуть» takes the change back too (2026-12-10: it missed here, so «Было» became its own column beside
       «Вернуть» and the owner saw two same variants); report.mts reads the same labels as keep-or-revert. */
    const isToday = (l) => /как сейчас|как было|keep as is|as it was|revert|roll back|^\s*(?:вернуть|откатить)/iu.test(l);
    // Shell keywords of the source format, shown in English: the page UI has no Russian (owner 2026-12-10).
    const TODAY_CAP = /^(сейчас|было|now|before)$/iu;
    const AFTER_CAP = /^(стало|after)$/iu;
    const capName = (c) => (/^сейчас$/iu.test(c) ? 'Now' : /^было$/iu.test(c) ? 'Before' : /^стало$/iu.test(c) ? 'After' : c);
    /* Columns in one fixed order on every page (owner 2026-12-10, «рекомендуемый вариант всегда с одного места»): a reference
       screen, today, the recommendation, the rest. A screen named after an option is that option's; Сейчас / Было is today's;
       Стало is the recommendation's. */
    function arrange(qs) {
        for (const q of qs) {
            if (q.cases.length === 0)
                q.cases = [''];
            const today = q.opts.find((o) => isToday(o.label));
            let ref = null;
            for (const o of q.opts)
                for (const sh of o.own)
                    o.shots[sh.cx] = sh;
            for (const sh of q.media) {
                let t = q.opts.find((o) => o.label === sh.cap);
                if (t === undefined && TODAY_CAP.test(sh.cap))
                    t = today;
                if (t === undefined && AFTER_CAP.test(sh.cap))
                    t = q.opts.find((o) => o !== today && o.rec) ?? q.opts.find((o) => o !== today);
                if (t === undefined) {
                    if (ref === null) {
                        ref = blankOpt(sh.cap, -1);
                        ref.what = 'How it looks now';
                        ref.ref = true;
                    }
                    t = ref;
                }
                t.shots[sh.cx] = sh;
            }
            const rest = q.opts.filter((o) => o !== today);
            const cols = [ref, today, ...rest.filter((o) => o.rec), ...rest.filter((o) => !o.rec)].filter((o) => o !== null && o !== undefined);
            cols.forEach((o, k) => {
                o.k = k;
                o.letter = LET.charAt(k);
                o.today = o === today || o.ref;
                const first = o.shots.find((s) => s !== undefined);
                o.title = first !== undefined && (TODAY_CAP.test(first.cap) || AFTER_CAP.test(first.cap)) && first.cap !== o.label ? capName(first.cap) : o.label;
                // A done change is always the same pair: the screen named after the answer reads «After», as everywhere else.
                if (DAY && first !== undefined && o.title === o.label && (o.today || o.rec))
                    o.title = o.today ? 'Before' : 'After';
                // The day page shows no option title beside the button, so the button always says what it does.
                o.pickLabel = o.title === o.label && !DAY ? (q.type === 'multi' ? 'Include' : 'Pick') : o.label;
            });
            q.cols = cols;
            q.hasShots = cols.some((o) => o.shots.some((s) => s !== undefined));
        }
    }
    const optAt = (q, i) => {
        const o = q.opts[i];
        if (o === undefined)
            throw new Error(`question ${q.n} has no option ${i}`);
        return o;
    };
    const shotList = (o) => o.shots.filter((s) => s !== undefined);
    const allShots = (D) => D.qs.flatMap((q) => q.cols.flatMap(shotList));
    function probe(file, kind, sh) {
        return new Promise((res) => {
            if (kind === 'frame') {
                res({ w: sh.fw || 1280, h: sh.fh || 800, dur: 0, ok: true });
                return;
            }
            if (kind === 'video') {
                const v = document.createElement('video');
                v.preload = 'metadata';
                v.muted = true;
                v.onloadedmetadata = () => { res({ w: v.videoWidth, h: v.videoHeight, dur: v.duration, ok: true }); };
                v.onerror = () => { res({ w: 0, h: 0, dur: 0, ok: false }); };
                v.src = mediaUrl(file);
            }
            else {
                const i = new Image();
                i.onload = () => { res({ w: i.naturalWidth, h: i.naturalHeight, dur: 0, ok: true }); };
                i.onerror = () => { res({ w: 0, h: 0, dur: 0, ok: false }); };
                i.src = mediaUrl(file);
            }
        });
    }
    async function probeAll(D) {
        const shots = allShots(D);
        const files = new Map();
        for (const s of shots)
            if (!files.has(s.file))
                files.set(s.file, probe(s.file, s.kind, s));
        const info = new Map(await Promise.all([...files].map(async ([f, p]) => [f, await p])));
        for (const s of shots) {
            const i = info.get(s.file);
            s.ok = i?.ok ?? false;
            s.nw = i !== undefined && i.ok ? i.w : 932;
            s.nh = i !== undefined && i.ok ? i.h : 580;
            s.dur = i?.dur ?? 0;
            s.w = s.nw / s.dpr;
            s.h = s.nh / s.dpr;
            s.poster = META.poster[s.file] ?? 0;
        }
    }
    /* ---------- state ---------- */
    const KEY = `ask-page:${META.kind}:${META.doc}`;
    const S = { pick: {}, note: {}, skip: {}, marks: true, view: {} };
    const blankView = () => ({ cx: 0, l: -1, r: -1, one: -1, mode: '', fit: true, z: 1, x: 50, o: 50, all: false });
    const isQuick = (v) => v === 'all' || v === 'any' || v === 'skip';
    // Answers are stored under the question's id: its number, or, on the day page, its section and its number there, so a report
    // another chat adds or rebuilds never moves them to another question.
    const idOf = (q) => (DAY ? `${SECS[q.sec]?.key ?? ''}:${q.num}` : String(q.n));
    const readStore = (key) => {
        try {
            const j = JSON.parse(localStorage.getItem(key) ?? '{}');
            return isRec(j) ? j : {};
        }
        catch {
            // Storage blocked: the page works, the answers are not kept.
            return {};
        }
    };
    function storeKeys(start) {
        try {
            return Object.keys(localStorage).filter((k) => k.startsWith(start));
        }
        catch {
            // See readStore.
            return [];
        }
    }
    function loadFrom(j, nOf) {
        const each = (part, fn) => { for (const [k, v] of Object.entries(isRec(j[part]) ? j[part] : {})) {
            const n = nOf(k);
            if (n !== undefined)
                fn(n, v);
        } };
        each('pick', (n, a) => { if (Array.isArray(a))
            S.pick[n] = a.filter((x) => typeof x === 'number'); });
        each('note', (n, a) => { if (typeof a === 'string')
            S.note[n] = a; });
        each('skip', (n, a) => { if (isQuick(a))
            S.skip[n] = a; });
        each('view', (n, a) => {
            if (!isRec(a))
                return;
            const b = blankView();
            S.view[n] = { cx: num(a['cx'], 0), l: num(a['l'], -1), r: num(a['r'], -1), one: num(a['one'], -1), mode: isMode(a['mode']) ? a['mode'] : '', fit: typeof a['fit'] === 'boolean' ? a['fit'] : b.fit, z: num(a['z'], 1), x: num(a['x'], 50), o: num(a['o'], 50), all: a['all'] === true };
        });
        if (typeof j['marks'] === 'boolean')
            S.marks = j['marks'];
    }
    function load() {
        // A day page written before 2026-12-16 kept each report's answers under the report's own name: they still count.
        if (DAY)
            SECS.forEach((s, si) => { loadFrom(readStore(`ask-page:${s.kind}:${s.title}`), (k) => D.qs.find((q) => q.sec === si && q.num === Number(k))?.n); });
        const mine = (k) => D.qs.find((q) => idOf(q) === k)?.n;
        // The same report on another day page (the days put together in one): its answers come along.
        if (DAY)
            for (const key of storeKeys('ask-page:day:'))
                if (key !== KEY)
                    loadFrom(readStore(key), mine);
        loadFrom(readStore(KEY), mine);
    }
    function save() {
        const byId = (m) => Object.fromEntries(D.qs.flatMap((q) => (m[q.n] === undefined ? [] : [[idOf(q), m[q.n]]])));
        try {
            localStorage.setItem(KEY, JSON.stringify({ pick: byId(S.pick), note: byId(S.note), skip: byId(S.skip), marks: S.marks, view: byId(S.view) }));
        }
        catch {
            // See readStore.
        }
    }
    const picks = (q) => S.pick[q.n] ?? (S.pick[q.n] = []);
    const noteOf = (q) => (S.note[q.n] ?? '').trim();
    const hasNote = (q) => noteOf(q) !== '';
    // A comment alone or a skip is an answer too (owner 2026-12-10: «я ответил в комментарии, а оно не засчитало»).
    const answered = (q) => picks(q).length > 0 || S.skip[q.n] !== undefined || hasNote(q);
    const isPicked = (q, o) => picks(q).includes(o.i);
    const answerText = (q) => {
        const p = picks(q);
        const sk = S.skip[q.n];
        if (sk !== undefined)
            return sk === 'any' ? 'any order' : 'skipped';
        if (q.type === 'rank')
            return p.map((i, n) => `${n + 1}) ${optAt(q, i).label}`).join(', ');
        return p.map((i) => optAt(q, i)).sort((a, b) => a.k - b.k).map((o) => o.label).join(', ');
    };
    let D = { chats: [], qs: [] };
    function pick(q, o) {
        if (o.ref)
            return;
        const p = picks(q);
        const at = p.indexOf(o.i);
        if (q.type === 'one')
            S.pick[q.n] = at >= 0 ? [] : [o.i];
        else if (at >= 0)
            p.splice(at, 1);
        else
            p.push(o.i);
        delete S.skip[q.n];
        save();
        refresh();
    }
    // Quick answers in the footer: skip any question, take every option of a several-answers one, any order for a ranking.
    function quick(q, kind) {
        if (kind === 'all') {
            S.pick[q.n] = q.cols.filter((o) => !o.ref).map((o) => o.i);
            delete S.skip[q.n];
        }
        else if (S.skip[q.n] === kind)
            delete S.skip[q.n];
        else {
            S.skip[q.n] = kind;
            S.pick[q.n] = [];
        }
        save();
        refresh();
    }
    // On the day page the bar's count, Accept and Copy are the open report's: its answers go to its own chat.
    const inView = (q) => !DAY || q.sec === VIEWS[openAt]?.sec;
    function acceptRecs() {
        for (const q of D.qs)
            if (inView(q) && !answered(q)) {
                const r = q.cols.find((o) => o.rec && !o.ref);
                if (r !== undefined)
                    S.pick[q.n] = [r.i];
            }
        save();
        refresh();
    }
    const recLeft = () => D.qs.filter((q) => inView(q) && !answered(q) && q.cols.some((o) => o.rec)).length;
    // Answers grouped under each chat's name, the name first: one paste per chat.
    function answersText() {
        const groups = D.chats.map((c, ci) => {
            const lines = [c.name];
            let any = false;
            for (const q of D.qs) {
                if (q.chat !== ci || !inView(q))
                    continue;
                const a = answerText(q);
                const n = noteOf(q);
                if (a === '' && n === '')
                    continue;
                any = true;
                lines.push(`${q.num}. ${q.title}: ${a === '' ? 'see comment' : a}`);
                if (n !== '')
                    lines.push(`   Comment: ${n}`);
            }
            return { lines, any };
        });
        const used = groups.filter((g) => g.any);
        return (used.length > 0 ? used : DAY ? [{ lines: [SECS[VIEWS[openAt]?.sec ?? 0]?.chat ?? ''] }] : groups).map((g) => g.lines.join('\n')).join(used.length > 0 ? '\n\n' : '\n');
    }
    async function copyText(t) {
        try {
            await navigator.clipboard.writeText(t);
            return true;
        }
        catch {
            // Blocked on some file:// pages: fall through to the old path.
        }
        const ta = h('textarea', { style: 'position:fixed;left:-9999px' });
        ta.value = t;
        document.body.append(ta);
        ta.select();
        let ok = false;
        try {
            // oxlint-disable-next-line typescript/no-deprecated -- the only copy that works where the clipboard API is blocked
            ok = document.execCommand('copy');
        }
        catch {
            ok = false;
        }
        ta.remove();
        return ok;
    }
    // The button the click came from lights up once its text is on the clipboard.
    function copyAndFlash(e, text) {
        const b = clickable(e);
        if (b !== null)
            void copyText(text()).then((ok) => { if (ok)
                flash(b); });
    }
    const timers = new Map();
    function flash(btn) {
        btn.classList.add('done');
        window.clearTimeout(timers.get(btn));
        timers.set(btn, window.setTimeout(() => { btn.classList.remove('done'); }, 1600));
    }
    /* ---------- popover: folded text opens over the block, nothing under it moves (owner item 9) ---------- */
    let pop = null;
    let popFrom = null;
    function closePop() {
        if (pop === null)
            return;
        pop.remove();
        pop = null;
        if (popFrom !== null) {
            popFrom.setAttribute('aria-expanded', 'false');
            popFrom = null;
        }
    }
    function togglePop(btn, kids) {
        if (popFrom === btn) {
            closePop();
            return;
        }
        closePop();
        popFrom = btn;
        btn.setAttribute('aria-expanded', 'true');
        const p = h('div', { class: 'pop', role: 'dialog', 'aria-label': (btn.textContent ?? '').trim() }, kids);
        pop = p;
        document.body.append(p);
        const r = btn.getBoundingClientRect();
        const w = Math.min(520, innerWidth - 32);
        p.style.width = w + 'px';
        p.style.left = clamp(r.left + scrollX, 16 + scrollX, scrollX + innerWidth - w - 16) + 'px';
        p.style.top = r.bottom + scrollY + 6 + 'px';
    }
    document.addEventListener('pointerdown', (e) => {
        const t = e.target;
        if (pop !== null && t instanceof Node && !pop.contains(t) && !(popFrom !== null && popFrom.contains(t)))
            closePop();
    });
    const popBtn = (label, kids, cls = '') => h('button', { class: 'tgl ' + cls, type: 'button', 'aria-expanded': 'false', onclick: (e) => { const b = clickable(e); if (b !== null)
            togglePop(b, kids()); } }, label, icon('chev'));
    /* ---------- pick button: one component for the table and the full-screen strip ---------- */
    function pickBtn(q, o, compact) {
        const mark = q.type === 'rank' ? h('span', { class: 'rk', 'aria-hidden': 'true' }) : h('span', { class: 'pm', 'aria-hidden': 'true' }, icon(q.type === 'multi' ? 'square' : 'circle', 'off'), icon('check', 'on'));
        return h('button', { class: 'pick' + (compact ? ' compact' : '') + (o.rec ? ' rec' : ''), type: 'button', 'data-q': q.n, 'data-i': o.i, 'aria-pressed': 'false', onclick: (e) => { e.stopPropagation(); pick(q, o); } }, mark, compact ? h('b', { class: 'lt' }, o.letter) : null, h('span', { class: 'pl-t' }, compact ? o.title : o.pickLabel), compact && o.rec ? h('span', { class: 'recd' }, 'recommended') : null);
    }
    const questionOf = (el) => D.qs.find((x) => x.n === Number(el.dataset['q']));
    function paintPicks() {
        for (const b of $$('button.pick')) {
            const q = questionOf(b);
            if (q === undefined)
                continue;
            const o = optAt(q, Number(b.dataset['i']));
            const p = picks(q);
            const at = p.indexOf(o.i);
            b.setAttribute('aria-pressed', String(at >= 0));
            if (q.type === 'rank') {
                const rk = $('.rk', b);
                if (rk !== null)
                    rk.textContent = at >= 0 ? String(at + 1) : '';
                const pl = $('.pl-t', b);
                if (pl !== null && !b.classList.contains('compact'))
                    pl.textContent = at >= 0 ? `Place ${at + 1}` : `Put as #${p.length + 1}`;
            }
        }
    }
    /* ---------- the inline viewer (owner items 1-8, 12, 13, 17) ---------- */
    const shotAt = (o, cx) => o.shots[cx] ?? null;
    const shown = (q, cx) => q.cols.filter((o) => shotAt(o, cx) !== null);
    const shotsOf = (q, cx) => shown(q, cx).flatMap((o) => { const s = shotAt(o, cx); return s === null ? [] : [s]; });
    const sameSize = (a, b) => Math.abs(a.w - b.w) / Math.max(a.w, b.w) <= 0.02 && Math.abs(a.h - b.h) / Math.max(a.h, b.h) <= 0.02;
    function pairWhy(a, b, mode) {
        if (a === null || b === null)
            return 'needs two screens';
        if (!a.ok || !b.ok)
            return 'a file did not load';
        if (a.kind === 'frame' || b.kind === 'frame')
            return 'one of them is a live frame';
        if (!sameSize(a, b))
            return 'the screens differ in size';
        if (mode === 'diff' && (a.kind !== 'img' || b.kind !== 'img'))
            return 'works on still images only';
        return '';
    }
    // A mode button is off only when no pair of this case can show it; a chosen pair that cannot falls back with a note.
    function modeWhy(q, cx, mode) {
        const el = shotsOf(q, cx);
        if (mode === 'one')
            return el.length > 0 ? '' : 'no screens';
        if (mode === 'side')
            return el.length >= 2 ? '' : 'needs two screens';
        let why = 'needs two screens';
        for (let i = 0; i < el.length; i++) {
            for (let j = i + 1; j < el.length; j++) {
                const w = pairWhy(el[i] ?? null, el[j] ?? null, mode);
                if (w === '')
                    return '';
                why = w;
            }
        }
        return why;
    }
    function viewState(q) {
        const V = S.view[q.n] ?? (S.view[q.n] = blankView());
        if (!(V.cx >= 0 && V.cx < q.cases.length))
            V.cx = 0;
        const el = shown(q, V.cx);
        const ks = el.map((o) => o.k);
        if (!ks.includes(V.l))
            V.l = (el.find((o) => o.today) ?? el[0])?.k ?? -1;
        if (!ks.includes(V.r))
            V.r = (el.find((o) => o.k !== V.l && o.rec) ?? el.find((o) => o.k !== V.l))?.k ?? -1;
        if (!ks.includes(V.one))
            V.one = V.r >= 0 ? V.r : V.l;
        // Side by side first (owner 2026-12-10, on a LifeLines page: «пусть базово будет side by side»).
        if (V.mode === '')
            V.mode = el.length >= 2 ? 'side' : 'one';
        if (!(V.z >= 1 && V.z <= ZMAX))
            V.z = 1;
        if (!(V.x >= 0 && V.x <= 100))
            V.x = 50;
        if (!(V.o >= 0 && V.o <= 100))
            V.o = 50;
        return V;
    }
    const setX = new WeakMap();
    const viewOf = (q) => {
        if (q.v === null)
            throw new Error(`question ${q.n} has no viewer`);
        return q.v;
    };
    function buildViewer(q) {
        const seg = h('div', { class: 'seg modes', role: 'group', 'aria-label': 'How to show the screens' }, MODES.map(([m, t]) => h('button', { type: 'button', 'data-mode': m, 'aria-pressed': 'false', onclick: () => { viewState(q).mode = m; save(); paint(q); } }, t)));
        const marks = h('button', { class: 'tg', type: 'button', 'aria-pressed': 'true', title: 'Marks on the screens', onclick: () => { S.marks = !S.marks; save(); paintMarks(); } }, h('span', { class: 'sw' }), 'Marks');
        const fit = h('button', { class: 'tool', type: 'button', 'aria-pressed': 'false', title: 'Real pixels of the screen', onclick: () => { const V = viewState(q); V.fit = !V.fit; save(); paint(q); } }, '1:1');
        const zoomBy = (k) => { const V = viewState(q); V.z = clamp(Math.round(V.z * k * 100) / 100, 1, ZMAX); save(); paint(q); };
        const zout = h('button', { type: 'button', title: 'Zoom out', 'aria-label': 'Zoom out', onclick: () => { zoomBy(1 / ZSTEP); } }, icon('minus'));
        const zoom = h('button', { type: 'button', class: 'zl', title: 'Back to the fitted size', onclick: () => { zoomBy(0); } }, '100%');
        const zin = h('button', { type: 'button', title: 'Zoom in', 'aria-label': 'Zoom in', onclick: () => { zoomBy(ZSTEP); } }, icon('plus'));
        const full = h('button', { class: 'tool wide', type: 'button', onclick: () => { setFull(q, !viewOf(q).root.classList.contains('full')); } });
        const top = h('div', { class: 'v-top' }, h('div', { class: 'v-q' }, h('span', { class: 'folio num' }, String(q.num).padStart(2, '0')), h('b', {}, q.title)), seg, h('div', { class: 'v-tools' }, marks, h('div', { class: 'seg zoom', role: 'group', 'aria-label': 'Zoom' }, zout, zoom, zin), fit, full));
        const sides = h('div', { class: 'v-sides' });
        const cases = q.cases.length > 1 ? h('div', { class: 'v-cases', role: 'tablist', 'aria-label': 'Cases' }) : null;
        const note = h('p', { class: 'v-note', role: 'status' });
        const canvas = h('div', { class: 'v-canvas' });
        const player = h('div', { class: 'v-player' });
        const picksEl = h('div', { class: 'v-picks', role: 'group', 'aria-label': 'Your choice' }, q.cols.filter((o) => !o.ref).map((o) => pickBtn(q, o, true)));
        const root = h('div', { class: 'viewer', 'data-q': q.n }, top, sides, cases, note, canvas, player, picksEl);
        const v = { root, top, seg, marks, fit, zoom, full, sides, cases, note, canvas, player, picks: picksEl, pl: null, tok: 0, ph: null };
        q.v = v;
        // Full screen closes on a click that starts and ends on empty space, never after a curtain drag (owner item 1).
        let downEmpty = false;
        const empty = (t) => { const e = elOf(t); return e !== null && e.closest('.hit, button, input, a, .leg, .v-player, .v-top, .v-sides, .v-cases, .v-picks') === null; };
        root.addEventListener('pointerdown', (e) => { downEmpty = root.classList.contains('full') && empty(e.target); });
        root.addEventListener('pointerup', (e) => { if (downEmpty && empty(e.target))
            setFull(q, false); downEmpty = false; });
        let lastW = 0;
        new ResizeObserver(() => { const w = canvas.clientWidth; if (Math.abs(w - lastW) >= 2) {
            lastW = w;
            paint(q);
        } }).observe(canvas);
        return root;
    }
    function tabRow(q, side, cur, onpick, label) {
        const V = viewState(q);
        // A short title never shrinks: flex shrinks by width share, which cut «Now» to «N…» beside long titles (owner 2026-12-10).
        return h('div', { class: 'tabs', 'data-side': side, role: 'group', 'aria-label': label }, h('span', { class: 'tl-l' }, label), shown(q, V.cx).map((o) => h('button', { type: 'button', class: 'tab', 'data-k': o.k, 'aria-pressed': String(o.k === cur), title: o.title, style: Array.from(o.title).length <= 12 ? 'flex-shrink:0' : null, onclick: () => { onpick(o.k); } }, h('b', { class: 'lt' }, o.letter), h('span', { class: 'tt' }, o.title))));
    }
    function marksEl(sh) {
        if (sh.marks.length === 0)
            return null;
        return h('div', { class: 'mks', 'aria-hidden': 'true' }, sh.marks.map((m) => h('i', {
            class: 'mk' + (m.y1 / sh.nh < 0.08 ? ' in' : ''),
            style: `left:${m.x1 / sh.nw * 100}%;top:${m.y1 / sh.nh * 100}%;width:${(m.x2 - m.x1) / sh.nw * 100}%;height:${(m.y2 - m.y1) / sh.nh * 100}%`,
        }, h('b', {}, m.n))));
    }
    const legList = (sh) => h('ol', {}, sh.marks.map((m) => h('li', {}, h('b', { class: 'mn' }, m.n), h('span', {}, m.label))));
    // Every legend of the case lies hidden in the same cell as the shown one, so the cell is as tall as the longest legend
    // with its wrapped lines and choosing other screens moves nothing below. A row count was not enough: labels wrap (a
    // LifeLines page, 2026-12-10: 8 against 9 marks moved everything below by 57-208 px).
    const legStack = (front, ghosts) => h('div', { class: 'lstack' }, h('div', {}, front), ghosts.map((g) => h('div', { class: 'ghost', 'aria-hidden': 'true', inert: true }, g)));
    // Media into a box the caller sized; clips go to the player, which keeps every clip of the view on one clock.
    function fillBox(box, sh, clips) {
        if (!sh.ok) {
            box.append(h('div', { class: 'broken' }, 'Failed to load: ' + sh.file));
            return;
        }
        if (sh.kind === 'video' || sh.kind === 'anim') {
            clips.push({ src: mediaUrl(sh.file), box, kind: sh.kind === 'anim' ? 'image' : 'video', poster: sh.poster });
            return;
        }
        if (sh.kind === 'frame') {
            box.append(h('iframe', { src: mediaUrl(sh.file), sandbox: 'allow-scripts', title: sh.cap }));
            return;
        }
        const i = h('img', { src: mediaUrl(sh.file), alt: sh.cap, 'data-file': sh.file, draggable: 'false' });
        i.addEventListener('error', () => { i.replaceWith(h('div', { class: 'broken' }, 'Failed to load: ' + sh.file)); });
        box.append(i);
    }
    const tg = (o) => {
        if (o === undefined)
            throw new Error('a side of the view has no screen');
        return o;
    };
    function paint(q) {
        const v = viewOf(q);
        // A change the day page is not showing has no width to fit; its canvas repaints when it gets one (the ResizeObserver).
        if (DAY && v.canvas.clientWidth === 0)
            return;
        const V = viewState(q);
        const cx = V.cx;
        const full = v.root.classList.contains('full');
        if (v.pl !== null) {
            v.pl.destroy();
            v.pl = null;
        }
        v.player.replaceChildren();
        v.player.className = 'v-player';
        const el = shown(q, cx);
        let mode = V.mode === '' ? 'one' : V.mode;
        let note = '';
        if (modeWhy(q, cx, mode) !== '')
            mode = el.length >= 2 ? 'side' : 'one';
        const L = q.cols[V.l];
        const R = q.cols[V.r];
        const aShot = L === undefined ? null : shotAt(L, cx);
        const bShot = R === undefined ? null : shotAt(R, cx);
        if (PAIR.has(mode)) {
            const why = pairWhy(aShot, bShot, mode);
            if (why !== '' && L !== undefined && R !== undefined) {
                note = `${MODE_NAME(mode) ?? mode} is not available for ${L.letter} and ${R.letter}: ${why}. Showing side by side.`;
                mode = 'side';
            }
            else if (why !== '')
                mode = 'side';
        }
        // top bar
        for (const b of $$('[data-mode]', v.seg)) {
            const m = b.dataset['mode'] ?? '';
            const why = isMode(m) ? modeWhy(q, cx, m) : '';
            b.disabled = why !== '';
            b.title = why === '' ? '' : `Not available: ${why}`;
            b.setAttribute('aria-pressed', String(m === V.mode && why === ''));
        }
        v.fit.setAttribute('aria-pressed', String(!V.fit));
        v.zoom.textContent = `${Math.round(V.z * 100)}%`;
        v.full.replaceChildren(icon(full ? 'shrink' : 'grow'), h('span', {}, full ? 'Exit full screen' : 'Full screen'));
        v.full.setAttribute('aria-pressed', String(full));
        v.full.title = full ? 'Exit full screen (Esc)' : 'Open full screen';
        v.note.textContent = note;
        // sides row: which screens are shown, each side chosen on its own (owner item 2)
        const sides = [];
        // Side by side compares the two chosen screens next to each other (owner 2026-12-10: «выбрать B и C и поставить рядом»); all of them on demand.
        const allBtn = (label) => h('button', { class: 'tool', type: 'button', 'aria-pressed': String(V.all), onclick: () => { V.all = !V.all; save(); paint(q); } }, label);
        const sidePair = mode === 'side' && el.length > 2 && !V.all && L !== undefined && R !== undefined;
        if (mode === 'side' && el.length > 2 && V.all)
            sides.push(h('span', { class: 'hint' }, `All ${el.length} screens at one scale`), allBtn('Pick two'));
        else if (L !== undefined && R !== undefined && (PAIR.has(mode) || sidePair)) {
            if (el.length === 2)
                sides.push(h('div', { class: 'tabs fixed', 'data-side': 'l' }, h('b', { class: 'lt' }, L.letter), h('span', { class: 'tt' }, L.title)));
            else
                sides.push(tabRow(q, 'l', V.l, (k) => { V.l = k; save(); paint(q); }, 'Left'));
            let mid = h('span', { class: 'mid' });
            if (mode === 'overlay') {
                const r = h('input', { type: 'range', min: '0', max: '100', value: String(V.o), 'aria-label': `How much of ${R.letter} shows over ${L.letter}` });
                r.addEventListener('input', () => { V.o = +r.value; const f = $('.frame', v.canvas); if (f !== null)
                    f.style.setProperty('--o', String(V.o / 100)); });
                r.addEventListener('change', save);
                mid = h('label', { class: 'mid ovl' }, h('span', { class: 'lt l' }, L.letter), r, h('span', { class: 'lt r' }, R.letter));
            }
            else if (mode === 'diff')
                mid = h('span', { class: 'mid dkey' }, h('i'), 'changed');
            else if (sidePair)
                mid = h('span', { class: 'mid' }, allBtn(`Show all ${el.length}`));
            sides.push(h('button', { class: 'tool swap', type: 'button', title: 'Swap sides', 'aria-label': 'Swap sides', onclick: () => { [V.l, V.r] = [V.r, V.l]; save(); paint(q); } }, icon('swap')), mid);
            if (el.length === 2)
                sides.push(h('div', { class: 'tabs fixed', 'data-side': 'r' }, h('b', { class: 'lt' }, R.letter), h('span', { class: 'tt' }, R.title)));
            else
                sides.push(tabRow(q, 'r', V.r, (k) => { V.r = k; save(); paint(q); }, 'Right'));
        }
        else if (mode === 'one' && el.length > 1)
            sides.push(tabRow(q, 'one', V.one, (k) => { V.one = k; save(); paint(q); }, 'Show'));
        // Two screens, each named over its picture: the day page needs no row that says so again.
        else
            sides.push(h('span', { class: 'hint' }, el.length > 1 && !(DAY && el.length === 2) ? `All ${el.length} screens at one scale` : ''));
        v.sides.replaceChildren(...sides);
        v.sides.dataset['mode'] = PAIR.has(mode) || sidePair ? (el.length === 2 ? 'fixed' : 'pair') : mode === 'side' && el.length > 2 ? 'all' : mode;
        if (v.cases !== null)
            v.cases.replaceChildren(...q.cases.map((c, i) => h('button', { type: 'button', role: 'tab', class: 'case', 'aria-selected': String(i === cx), onclick: () => { V.cx = i; save(); paint(q); } }, h('b', {}, String(i + 1)), h('span', {}, c))));
        // canvas
        const cv = v.canvas;
        const clips = [];
        const cs = getComputedStyle(cv);
        const W = cv.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        // Full screen fits the picture with its legend and captions into the window; on the page it may take most of a screen.
        // The most marks of this screen in any case, not only the open one: the legend keeps its height when another case
        // tab is picked, so the tabs and everything under the viewer stay put (2026-12-15: one role 3 marks, three roles 5
        // moved the viewer 48 px and check.mts failed "the case tabs moved").
        const marksIn = (o) => o.shots.reduce((m, sh) => Math.max(m, sh?.marks.length ?? 0), 0);
        const most0 = Math.max(0, ...el.map(marksIn));
        const reserve = (most0 > 0 ? most0 * 24 + 50 : 0) + (mode === 'side' ? 34 : 0);
        // On the page the whole viewer (tools, picture, player) fits one screen once scrolled to its top.
        const clipsIn = el.some((o) => /video|anim/u.test(shotAt(o, cx)?.kind ?? ''));
        const chrome = v.top.offsetHeight + v.sides.offsetHeight + (v.cases === null ? 0 : v.cases.offsetHeight) + (clipsIn ? 64 : 0) + 52 + 8;
        // On the day page the title above and the answer row below stay in the window with the picture, and so do most legends.
        const sect = v.root.closest('.q');
        const around = DAY && innerWidth >= 1000 && sect !== null ? need('.bar').offsetHeight + need('.qh', sect).offsetHeight + need('.qb', sect).offsetHeight + 44 + Math.min(most0 > 0 ? most0 * 24 + 10 : 0, 110) : 0;
        const H = full ? cv.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - reserve
            : Math.max(260, innerHeight - chrome - around - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - (mode === 'side' ? 34 : 0));
        const kids = [];
        cv.dataset['mode'] = mode;
        if (PAIR.has(mode) && L !== undefined && R !== undefined && aShot !== null && bShot !== null) {
            const a = aShot;
            const b = bShot;
            const s = (V.fit ? Math.min(W / a.w, H / a.h, MAXUP) : 1) * V.z;
            const w = Math.round(a.w * s);
            const hh = Math.round(a.h * s);
            const f = h('div', { class: 'frame hit ' + mode, style: `width:${w}px;height:${hh}px;--x:${V.x}%;--o:${V.o / 100}` });
            const base = h('div', { class: 'layer base', 'data-side': 'l' });
            const top = h('div', { class: 'layer top', 'data-side': 'r' });
            fillBox(base, a, clips);
            if (mode === 'diff') {
                top.append(h('div', { class: 'dm' }, h('img', { src: mediaUrl(a.file), alt: '', draggable: 'false' }), h('img', { src: mediaUrl(b.file), alt: '', draggable: 'false' })), h('div', { class: 'dtint' }));
            }
            else
                fillBox(top, b, clips);
            const ma = marksEl(a);
            const mb = marksEl(b);
            if (ma !== null && mode === 'curtain')
                base.append(ma);
            if (mb !== null)
                top.append(mb);
            f.append(base, top);
            if (mode === 'curtain') {
                const hd = h('div', { class: 'handle', role: 'slider', tabindex: '0', 'aria-label': `Curtain line between ${L.letter} and ${R.letter}`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(V.x)) }, h('i'));
                const moveTo = (x) => { V.x = clamp(x, 0, 100); f.style.setProperty('--x', V.x + '%'); hd.setAttribute('aria-valuenow', String(Math.round(V.x))); };
                const at = (e) => { const r = f.getBoundingClientRect(); moveTo((e.clientX - r.left) / r.width * 100); };
                let drag = false;
                // Touch drags only from the handle, so a finger can still scroll the page over the picture.
                f.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && elOf(e.target)?.closest('.handle') === null)
                    return; drag = true; f.setPointerCapture(e.pointerId); at(e); e.preventDefault(); });
                f.addEventListener('pointermove', (e) => { if (drag)
                    at(e); });
                const end = () => { if (drag) {
                    drag = false;
                    save();
                } };
                f.addEventListener('pointerup', end);
                f.addEventListener('pointercancel', end);
                hd.addEventListener('keydown', (e) => {
                    const st = e.shiftKey ? 10 : 2;
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        moveTo(V.x + (e.key === 'ArrowLeft' ? -st : st));
                        e.preventDefault();
                        e.stopPropagation();
                        save();
                    }
                    else if (e.key === 'Home' || e.key === 'End') {
                        moveTo(e.key === 'Home' ? 0 : 100);
                        e.preventDefault();
                        e.stopPropagation();
                        save();
                    }
                });
                f.append(hd);
                setX.set(f, moveTo);
            }
            const headed = (o, sh) => [h('h4', {}, h('b', { class: 'lt' }, o.letter), o.title), legList(sh)];
            const ghosts = () => el.flatMap((o) => { const g = shotAt(o, cx); return g !== null && g.marks.length > 0 ? [h('div', {}, headed(o, g))] : []; });
            const legs = [];
            if (mode === 'curtain')
                legs.push(h('div', { class: 'lg', 'data-side': 'l' }, legStack(a.marks.length > 0 ? headed(L, a) : null, ghosts())));
            legs.push(h('div', { class: 'lg', 'data-side': 'r' }, legStack(b.marks.length > 0 ? headed(R, b) : null, ghosts())));
            const most = Math.max(0, ...el.map(marksIn));
            kids.push(h('div', { class: 'pairwrap', style: `width:${w}px` }, f, most > 0 ? h('div', { class: 'leg pair', style: `--rows:${most}` }, legs) : null));
        }
        else if (!PAIR.has(mode) && el.length > 0) {
            const list = mode === 'one' ? [tg(q.cols[V.one])] : sidePair ? [tg(L), tg(R)] : el;
            // Sized by every screen of the case, not the chosen ones: picking another tab keeps the scale and the height, so nothing below moves.
            const shotsL = el.map((o) => shotAt(o, cx)).filter((x) => x !== null);
            const maxW = Math.max(...shotsL.map((x) => x.w));
            const maxH = Math.max(...shotsL.map((x) => x.h));
            const G = 20;
            let cols = 1;
            let s = 1;
            // Before and after always stand beside each other on the day page, also when that makes them small: Full screen is one click.
            if (V.fit && W >= 600 && (sidePair || (DAY && list.length === 2))) {
                cols = 2;
                s = Math.min((W - G) / 2 / maxW, H / maxH, MAXUP);
            }
            else if (V.fit) {
                for (let c = Math.min(list.length, 4); c >= 1; c--) {
                    const cell = (W - G * (c - 1)) / c;
                    if (c === 1 || cell / maxW >= 0.7) {
                        cols = c;
                        s = Math.min(cell / maxW, H / maxH, MAXUP);
                        break;
                    }
                }
            }
            else
                cols = clamp(Math.floor((W + G) / (maxW + G)), 1, list.length);
            s *= V.z;
            const most = Math.max(0, ...el.map(marksIn));
            const grid = h('div', { class: 'panes', style: `--cols:${cols};--cell:${Math.round(maxW * s)}px` });
            list.forEach((o, li) => {
                const sh = shotAt(o, cx);
                if (sh === null)
                    return;
                const w = Math.round(sh.w * s);
                const hh = Math.round(sh.h * s);
                const box = h('div', { class: 'frame hit', style: `width:${w}px;height:${hh}px;margin-bottom:${Math.round(maxH * s) - hh}px` });
                fillBox(box, sh, clips);
                const mk = marksEl(sh);
                if (mk !== null)
                    box.append(mk);
                box.addEventListener('click', (e) => {
                    if (elOf(e.target)?.closest('button'))
                        return;
                    if (v.root.classList.contains('full')) {
                        V.fit = !V.fit;
                        save();
                        paint(q);
                    }
                    else
                        setFull(q, true);
                });
                box.classList.add(v.root.classList.contains('full') ? (V.fit ? 'zin' : 'zout') : 'zin');
                grid.append(h('figure', { class: 'pane', 'data-k': o.k, 'data-side': sidePair ? (li > 0 ? 'r' : 'l') : null }, list.length > 1 ? h('figcaption', {}, h('b', { class: 'lt' }, o.letter), h('span', {}, o.title)) : null, box, most > 0 ? h('div', { class: 'leg', style: `--rows:${most}` }, legStack(sh.marks.length > 0 ? legList(sh) : null, shotsL.filter((x) => x.marks.length > 0).map(legList))) : null));
            });
            kids.push(grid);
        }
        if (kids.length === 0)
            kids.push(h('p', { class: 'dim' }, 'No screens for this case.'));
        // The old picture stays until the new ones are decoded: a switch never flashes an empty frame (owner 2026-12-10, question 5).
        const tok = v.tok = v.tok + 1;
        const fresh = kids.flatMap((k) => [...k.querySelectorAll('img')]);
        void Promise.all(fresh.map((i) => i.decode().catch(() => undefined))).then(() => {
            if (v.tok !== tok)
                return;
            cv.replaceChildren(...kids);
            cv.classList.toggle('big', !V.fit || V.z > 1);
        });
        // player: one clock for every clip in view, a scrub pauses it (owner item 11)
        if (clips.length > 0 && window.createPlayer !== undefined) {
            const key = `${KEY}:clip:${idOf(q)}`;
            let had = false;
            try {
                had = localStorage.getItem(key) !== null;
            }
            catch {
                had = false;
            }
            v.player.classList.add('on');
            const pl = window.createPlayer(v.player, clips.map((c) => ({ src: c.src, box: c.box, kind: c.kind })), { storageKey: key, fps: FPS, autoplay: false, loop: true });
            v.pl = pl;
            const poster = Math.max(0, ...clips.map((c) => c.poster));
            // With no chosen frame the day page opens a clip on its end, the finished screen: the first frame of a loading clip is empty.
            if (!had && (poster > 0 || DAY))
                void pl.ready.then(() => { if (v.pl === pl)
                    pl.rest(poster > 0 ? poster : pl.state().length - 0.1); });
        }
        // the side colour shows in the table too: which column is on the left, which on the right
        for (const c of $$(`.cmp[data-q="${q.n}"] .opt`)) {
            const k = Number(c.dataset['k']);
            c.dataset['side'] = PAIR.has(mode) || sidePair ? (k === V.l ? 'l' : k === V.r ? 'r' : '') : mode === 'one' ? (k === V.one ? 'on' : '') : '';
        }
        paintMarks();
        paintPicks();
    }
    function paintMarks() {
        document.documentElement.dataset['marks'] = S.marks ? 'on' : 'off';
        for (const b of $$('.viewer .tg'))
            b.setAttribute('aria-pressed', String(S.marks));
    }
    let fullQ = null;
    function setFull(q, on) {
        if (fullQ !== null && fullQ !== q)
            setFull(fullQ, false);
        const v = viewOf(q);
        if (on === v.root.classList.contains('full'))
            return;
        closePop();
        if (on) {
            v.ph = h('div', { class: 'v-ph', style: `height:${v.root.offsetHeight}px` });
            v.root.before(v.ph);
            v.root.classList.add('full');
            document.documentElement.classList.add('noscroll');
            fullQ = q;
            v.full.focus({ preventScroll: true });
        }
        else {
            v.root.classList.remove('full');
            document.documentElement.classList.remove('noscroll');
            if (v.ph !== null) {
                v.ph.remove();
                v.ph = null;
            }
            fullQ = null;
        }
        paint(q);
    }
    function buildRows(q) {
        const rows = [{ k: 'head', label: '', name: '' }, { k: 'what', label: 'What changes', name: '' }];
        const same = [];
        const real = q.cols.filter((o) => !o.today);
        const lv = real.filter((o) => o.level !== '');
        const lv0 = lv[0];
        // The day page says the confidence and the reason in the line above the screens.
        if (!DAY && q.cols.some((o) => o.level !== '')) {
            if (lv0 !== undefined && lv.length >= 2 && lv.length === real.length && lv.every((o) => o.level === lv0.level))
                same.push(['Confidence', lv0.level]);
            else
                rows.push({ k: 'level', label: 'Confidence', name: '' });
        }
        const names = [];
        for (const o of q.cols)
            for (const [n] of o.facts)
                if (!names.includes(n))
                    names.push(n);
        for (const n of names) {
            const vals = q.cols.map((o) => o.facts.find((f) => f[0] === n)?.[1]);
            const v0 = vals[0];
            if (v0 !== undefined && vals.every((x) => x === v0))
                same.push([n, v0]);
            else
                rows.push({ k: 'fact', name: n, label: n });
        }
        if (q.cols.some((o) => o.details.length > 0 || (o.why !== '' && !DAY)))
            rows.push({ k: 'det', label: '', name: '' });
        return { rows, same };
    }
    function buildQuestion(q) {
        const { rows, same } = buildRows(q);
        const cmp = h('div', { class: 'cmp', style: `--N:${q.cols.length};--R:${rows.length}`, 'data-layout': 'grid', 'data-q': q.n });
        const grid = h('div', { class: 'grid', role: 'group', 'aria-labelledby': 'h' + q.n });
        grid.append(h('div', { class: 'lab' }, rows.map((r) => h('div', { class: 'c' + (r.k === 'head' ? ' head' : ' k ' + r.k) }, r.label))));
        for (const o of q.cols) {
            const col = h('div', { class: 'opt' + (o.ref ? ' ref' : '') + (o.rec ? ' rec' : ''), 'data-k': o.k, 'data-i': o.i });
            for (const r of rows) {
                let c;
                if (r.k === 'head') {
                    const eb = o.rec ? h('span', { class: 'eb rec' }, 'Recommended') : h('span', { class: 'eb' });
                    c = h('div', { class: 'c head' }, eb, h('div', { class: 'ti' }, h('b', { class: 'lt' }, o.letter), h('span', { class: 'tt' }, o.title)), q.hasShots && !o.shots.some((s) => s !== undefined) ? h('span', { class: 'noscr' }, 'no screen') : null, o.ref ? h('span', { class: 'refnote' }, 'For comparison') : pickBtn(q, o, false));
                }
                else if (r.k === 'what')
                    c = h('div', { class: 'c lead', 'data-label': r.label }, o.what);
                else if (r.k === 'level')
                    c = h('div', { class: 'c' + (o.level === '' ? ' dimc' : ''), 'data-label': r.label }, o.level === '' ? (o.today ? '' : 'not given') : o.level);
                else if (r.k === 'fact') {
                    const f = o.facts.find((x) => x[0] === r.name);
                    c = h('div', { class: 'c' + (f === undefined ? ' dimc' : ''), 'data-label': r.label }, f === undefined ? 'not given' : f[1]);
                }
                else
                    c = h('div', { class: 'c detc' }, o.details.length > 0 || o.why !== '' ? popBtn('Details', () => [h('h4', {}, h('b', { class: 'lt' }, o.letter), o.title), o.why === '' ? null : h('p', {}, h('b', {}, o.level === '' ? 'Why: ' : `Why ${o.level}: `), o.why), o.details.map((d) => h('p', {}, d))]) : null);
                col.append(c);
            }
            col.addEventListener('click', (e) => {
                const t = elOf(e.target);
                if (o.ref || (t !== null && t.closest('button,a,textarea,input') !== null) || String(getSelection()) !== '')
                    return;
                pick(q, o);
            });
            grid.append(col);
        }
        q.stack = Math.max(0, q.cols.findIndex((o) => o.rec && !o.ref));
        const bar = h('div', { class: 'stackbar' }, h('button', { class: 'arrow', type: 'button', 'aria-label': 'Previous option', onclick: () => { stackGo(q, -1); } }, icon('left')), h('div', { class: 'who' }, h('span', { class: 'pos' }), h('span', { class: 'nm' })), h('button', { class: 'arrow', type: 'button', 'aria-label': 'Next option', onclick: () => { stackGo(q, 1); } }, icon('right')));
        let sx = null;
        let sy = 0;
        grid.addEventListener('pointerdown', (e) => { if (cmp.dataset['layout'] === 'stack' && e.pointerType !== 'mouse') {
            sx = e.clientX;
            sy = e.clientY;
        } });
        grid.addEventListener('pointerup', (e) => {
            if (sx === null)
                return;
            const dx = e.clientX - sx;
            const dy = e.clientY - sy;
            sx = null;
            if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy))
                stackGo(q, dx < 0 ? 1 : -1);
        });
        grid.addEventListener('pointercancel', () => { sx = null; });
        // footer: the comment field is always there, so opening it moves nothing (owner item 5)
        const ta = h('textarea', { class: 'note', rows: '1', placeholder: DAY ? 'Comment' : 'Comment, if any (it counts as an answer)', 'aria-label': 'Comment on question ' + q.num });
        ta.addEventListener('input', () => { S.note[q.n] = ta.value; save(); refresh(); });
        ta.value = S.note[q.n] ?? '';
        const qb = (kind, label) => h('button', { class: 'qk', type: 'button', 'data-q': q.n, 'data-kind': kind, 'aria-pressed': 'false', onclick: () => { quick(q, kind); } }, label);
        const foot = h('div', { class: 'foot' }, META.voice === null ? ta : withMic(ta, META.voice, q), q.type === 'multi' ? qb('all', 'Take all') : null, q.type === 'rank' ? qb('any', 'Any order') : null, qb('skip', 'Skip'), same.length > 0 ? popBtn(`Same for all (${same.length})`, () => [h('dl', { class: 'same' }, same.map(([n, v]) => [h('dt', {}, n), h('dd', {}, v)]))]) : null, DAY ? navEl() : null);
        cmp.append(bar, grid);
        const recs = q.cols.filter((o) => o.rec && !o.ref);
        const whys = recs.filter((o) => o.why !== '').map((o) => o.why);
        const quiet = META.notes[String(q.n)];
        const chat = D.chats[q.chat];
        const rec = recs[0];
        // The day page shows one sentence of the story; the rest and how sure the recommendation is wait behind Details (owner,
        // 2026-12-16: less text). A recommendation that is not a sure one says so at once.
        const cut = DAY ? /^(.{20,}?[.!?])\s+(?=[\p{Lu}«"])/u.exec(q.ctx)?.[1] ?? q.ctx : q.ctx;
        const level = rec?.level ?? '';
        const sure = level === '' ? null : h('p', {}, h('b', {}, 'Confidence: '), level, rec?.why === '' ? null : `, ${rec?.why ?? ''}`);
        const deeper = [q.ctx.slice(cut.length).trim(), ...q.more].filter((t) => t !== '');
        const head = DAY ? h('header', { class: 'qh' }, h('h2', { id: 'h' + q.n }, q.title), h('div', { class: 'qx' }, q.ctx === '' ? null : h('p', { class: 'line' }, cut), level === '' || /^(?:высокая|high)$/iu.test(level) ? null : h('p', { class: 'why' }, `Confidence: ${level}`), sure === null && deeper.length === 0 ? null : popBtn('Details', () => [...deeper.map((t) => h('p', {}, t)), sure])))
            : h('header', { class: 'qh' }, h('div', { class: 'folio num' }, String(q.n).padStart(2, '0')), h('div', { class: 'qt' }, D.chats.length > 1 && chat !== undefined ? h('p', { class: 'qchat' }, chat.name) : null, h('h2', { id: 'h' + q.n }, q.title), whys.length > 0 ? h('p', { class: 'why' }, h('b', {}, 'Why recommended: '), whys.join('; ')) : null, q.type === 'one' ? null : h('p', { class: 'kindq' }, q.type === 'multi' ? 'Pick any number: every option has its own checkbox under the screens, or take them all at the bottom.' : 'Click the options in order: the first one you click goes first.')), h('div', { class: 'qx' }, q.ctx === '' ? null : h('p', { class: 'line' }, q.ctx), quiet === undefined ? null : h('p', { class: 'quiet' }, quiet), q.more.length > 0 ? popBtn('Details', () => q.more.map((t) => h('p', {}, t))) : null));
        return h('section', { class: 'q', id: 'q' + q.n, 'data-q': q.n, 'data-chat': q.chat }, head, q.hasShots ? buildViewer(q) : null, h('div', { class: 'qb' }, cmp, foot));
    }
    function stackGo(q, d) { q.stack = clamp(q.stack + d, 0, q.cols.length - 1); paintStack(q); }
    const cmpOf = (q) => need(`.cmp[data-q="${q.n}"]`);
    function paintStack(q) {
        const cmp = cmpOf(q);
        $$('.opt', cmp).forEach((e) => { e.classList.toggle('on', Number(e.dataset['k']) === q.stack); });
        const o = q.cols[q.stack];
        if (o === undefined)
            return;
        need('.pos', cmp).textContent = `${q.stack + 1} of ${q.cols.length}${o.rec ? ', recommended' : ''}`;
        const nm = need('.nm', cmp);
        nm.replaceChildren(h('b', { class: 'lt' }, o.letter), h('span', { class: 't' }, o.title), icon('check', 'ck'));
        nm.classList.toggle('picked', isPicked(q, o));
        const [p, n] = $$('.arrow', cmp);
        if (p !== undefined)
            p.disabled = q.stack === 0;
        if (n !== undefined)
            n.disabled = q.stack === q.cols.length - 1;
    }
    function layout(q) {
        const cmp = cmpOf(q);
        if (cmp.clientWidth === 0)
            return;
        const labw = parseFloat(getComputedStyle(cmp).getPropertyValue('--labw')) || 132;
        const per = (cmp.clientWidth - labw) / q.cols.length;
        const want = innerWidth < 600 || per < 220 ? 'stack' : 'grid';
        if (cmp.dataset['layout'] !== want)
            cmp.dataset['layout'] = want;
        if (want === 'stack')
            paintStack(q);
    }
    /* ---------- summary strip, top bar ---------- */
    function buildStrip() {
        const rows = D.qs.map((q) => {
            const rec = q.cols.filter((o) => o.rec && !o.ref).map((o) => o.label).join(', ');
            return h('a', { class: 'sr', href: '#q' + q.n, 'data-q': q.n }, h('span', { class: 'n' }, String(q.n).padStart(2, '0')), h('span', { class: 't' }, q.title), h('span', { class: 'r', title: rec }, rec === '' ? (q.type === 'one' ? 'no recommendation' : q.type === 'multi' ? 'pick several' : 'order') : rec), h('span', { class: 'a' }, icon('check'), h('span', { class: 'tx' }, '\u00a0')));
        });
        return h('section', { class: 'strip', 'aria-labelledby': 'strip-h' }, h('div', { class: 'strip-h' }, h('h2', { id: 'strip-h' }, 'Summary'), h('button', { class: 'btn go', id: 'accept', type: 'button', onclick: acceptRecs }, 'Accept recommendations')), h('div', { class: 'sr hd' }, h('span', { class: 'n' }), h('span', { class: 't' }, REPORT ? 'Change' : 'Question'), h('span', { class: 'r' }, 'Recommended'), h('span', { class: 'a' }, 'My answer')), rows);
    }
    function refresh() {
        if (D.qs.length === 0)
            return;
        for (const q of D.qs) {
            const cmp = cmpOf(q);
            $$('.opt', cmp).forEach((e) => { e.classList.toggle('picked', picks(q).includes(Number(e.dataset['i']))); });
            const r = document.querySelector(`.sr[data-q="${q.n}"]`);
            if (r !== null) {
                r.classList.toggle('done', answered(q));
                const t = answerText(q) || (hasNote(q) ? 'comment' : '');
                // A no-break space keeps an empty answer cell one line high, so the row does not change height on the first answer.
                need('.a .tx', r).textContent = t === '' ? '\u00a0' : t;
                need('.a', r).title = t;
                need('.a .ico', r).style.visibility = answered(q) ? 'visible' : 'hidden';
            }
            if (cmp.dataset['layout'] === 'stack')
                paintStack(q);
            for (const b of $$(`.qk[data-q="${q.n}"]`))
                b.setAttribute('aria-pressed', String(b.dataset['kind'] === 'all' ? picks(q).length === q.cols.filter((o) => !o.ref).length : S.skip[q.n] === b.dataset['kind']));
        }
        if (DAY)
            paintRail();
        const here = D.qs.filter(inView);
        const n = here.filter(answered).length;
        need('#count').textContent = `${n} of ${here.length}`;
        need('#copy').classList.toggle('ready', n > 0);
        document.documentElement.style.setProperty('--prog', (here.length === 0 ? 0 : n / here.length * 100) + '%');
        const accept = document.querySelector('#accept');
        if (accept !== null)
            accept.disabled = recLeft() === 0;
        paintPicks();
    }
    const copyBtn = () => h('button', { class: 'btn copy', id: 'copy', type: 'button', onclick: (e) => { copyAndFlash(e, answersText); } }, h('span', { class: 'no' }, 'Copy answers'), h('span', { class: 'ok', 'aria-hidden': 'true' }, 'Copied'));
    function buildBar() {
        const chats = D.chats.map((c) => h('button', { class: 'chat', type: 'button', title: 'Copy the chat name', onclick: (e) => { copyAndFlash(e, () => c.name); } }, h('b', {}, c.name), c.account === '' ? null : h('span', { class: 'acc' }, c.account)));
        return h('div', { class: 'bar' }, h('div', { class: 'wrap' }, chats, D.qs.length > 0 ? [h('span', { class: 'count', id: 'count' }), copyBtn()] : null));
    }
    /* ---------- the day page: a list of everything done, one change at a time beside it ---------- */
    const qsOf = (si) => D.qs.filter((q) => q.sec === si);
    const navEl = () => h('div', { class: 'nav' }, h('button', { class: 'btn prev', type: 'button', onclick: () => { go(openAt - 1); } }, 'Back'), h('button', { class: 'btn next', type: 'button', onclick: () => { go(openAt + 1); } }, 'Next'));
    function readSecs(chats, qs) {
        $$('body > section[data-chat]').forEach((el, si) => {
            const m = readMeta($('.sec-meta', el));
            const d = el.dataset;
            SECS.push({ key: el.id, chat: d['chat'] ?? '', account: d['account'] ?? '', project: d['project'] ?? '', at: d['at'] ?? '', title: d['title'] ?? '', kind: d['kind'] ?? '', lead: m.lead, rest: need('.sec-rest', el) });
            PRE = `${si}/`;
            for (const k of ['media', 'poster', 'dpr']) {
                const own = m[k];
                for (const [f, x] of Object.entries(own))
                    Object.assign(META[k], { [PRE + f]: x });
            }
            let before = 0;
            for (const s of $$('script.ask-src', el)) {
                const got = parseAsk((s.textContent ?? '').replace(/<\\([/!])/gu, '<$1'), chats.length, qs.length + 1, si, before);
                chats.push(got.chat);
                qs.push(...got.qs);
                before += got.qs.length;
            }
            PRE = '';
        });
    }
    // "14.12 16:54" for a report of another day than the page's, the time alone for the page's own day.
    const when = (s) => {
        const m = /^(\d{4}-(\d\d)-(\d\d))(?: (\d\d:\d\d))?$/u.exec(s.at);
        if (m === null)
            return '';
        return [m[1] === document.body.dataset['day'] ? '' : `${m[3] ?? ''}.${m[2] ?? ''}`, m[4] ?? ''].filter((x) => x !== '').join(' ');
    };
    const under = (s) => [s.project, when(s)].filter((x) => x !== '').join(' · ');
    function aboutEl(s, asks) {
        const lead = h('div', { class: 'mlead' });
        lead.innerHTML = s.lead;
        s.rest.className = 'rest';
        // The story is the paragraph above; everything else opens on a click (owner, 2026-12-16: less text).
        const proof = s.rest.lastElementChild instanceof HTMLDetailsElement ? s.rest.lastElementChild : null;
        const more = [...s.rest.childNodes].filter((n) => n !== proof);
        if (more.some((n) => n instanceof HTMLElement))
            s.rest.prepend(h('details', { class: 'more' }, h('summary', {}, 'More'), more));
        return h('article', { class: 'about', hidden: true }, h('div', { class: 'about-in' }, asks ? null : h('p', { class: 'kindq' }, 'Nothing needed from you'), h('h2', {}, s.title), lead.childNodes.length > 0 ? lead : null, s.rest), h('div', { class: 'foot' }, navEl()));
    }
    function buildDay(app) {
        const rail = h('nav', { class: 'rail', 'aria-label': 'Everything done' });
        const stage = h('div', { class: 'stage' }, h('button', { class: 'btn railbtn', type: 'button', onclick: () => { rail.classList.toggle('open'); } }, 'All changes'));
        const add = (id, sec, q, el, btn) => {
            const i = VIEWS.length;
            btn.addEventListener('click', () => { go(i); });
            el.hidden = true;
            VIEWS.push({ id, sec, q, el, btn });
            stage.append(el);
        };
        const asks = SECS.map((_, si) => si).filter((si) => qsOf(si).length > 0);
        const told = SECS.map((_, si) => si).filter((si) => qsOf(si).length === 0);
        if (asks.length > 0)
            rail.append(h('p', { class: 'rail-h' }, 'Keep or take back'));
        for (const si of asks) {
            const s = SECS[si];
            if (s === undefined)
                continue;
            const list = h('ol', {});
            for (const q of qsOf(si)) {
                const b = h('button', { class: 'ri', type: 'button', 'data-q': q.n }, h('span', { class: 'n num' }, q.num), h('span', { class: 't' }, q.title), h('span', { class: 'st' }));
                list.append(h('li', {}, b));
                add(`${s.key}:${q.num}`, si, q, buildQuestion(q), b);
            }
            const b = h('button', { class: 'ri info', type: 'button' }, h('span', { class: 'n' }), h('span', { class: 't' }, 'About and proof'), h('span', { class: 'st' }));
            list.append(h('li', {}, b));
            add(`${s.key}:about`, si, null, aboutEl(s, true), b);
            const head = h('button', { class: 'rt', type: 'button', onclick: () => { openReport(si); } }, h('b', {}, s.title), h('small', {}, h('span', {}, under(s)), h('span', { class: 'rc num' })));
            rail.append(h('section', { class: 'rg', 'data-s': si }, head, list));
        }
        if (told.length > 0)
            rail.append(h('button', { class: 'rail-h told', type: 'button', 'aria-expanded': 'false', onclick: () => { showTold(!rail.classList.contains('all')); } }, `Nothing needed from you · ${told.length}`));
        for (const si of told) {
            const s = SECS[si];
            if (s === undefined)
                continue;
            const b = h('button', { class: 'rt', type: 'button' }, h('b', {}, s.title), h('small', {}, h('span', {}, under(s))));
            add(`${s.key}:about`, si, null, aboutEl(s, false), b);
            rail.append(h('section', { class: 'rg tg2', 'data-s': si }, b));
        }
        const bar = h('div', { class: 'bar' }, h('div', { class: 'day-bar' }, h('b', { class: 'day-t' }, META.doc), h('button', { class: 'chat', type: 'button', title: 'Copy the chat name', onclick: (e) => { copyAndFlash(e, () => SECS[VIEWS[openAt]?.sec ?? 0]?.chat ?? ''); } }, h('span', { class: 'proj' }), h('b', {}), h('span', { class: 'acc' })), h('button', { class: 'btn go', id: 'accept', type: 'button', onclick: acceptRecs }, 'Accept recommendations'), h('span', { class: 'count', id: 'count' }), copyBtn()));
        app.replaceChildren(bar, h('main', { class: 'day' }, rail, stage));
        document.title = `✅ ${META.doc}`;
    }
    function showTold(on) {
        need('.rail').classList.toggle('all', on);
        $('.told')?.setAttribute('aria-expanded', String(on));
    }
    // What was answered, as a sign in the list: kept, taken back, a comment alone, skipped.
    function paintRail() {
        for (const v of VIEWS) {
            const q = v.q;
            const st = $('.st', v.btn);
            if (q === null || st === null)
                continue;
            const back = q.cols.some((o) => o.today && isPicked(q, o));
            const given = back ? 'back' : picks(q).length > 0 ? 'check' : 'note';
            const sign = answered(q) ? (S.skip[q.n] === undefined ? given : 'minus') : null;
            st.replaceChildren(...(sign === null ? [] : [icon(sign)]));
            st.className = 'st' + (sign === null ? '' : ' ' + sign);
            v.btn.title = [q.title, answerText(q) || (hasNote(q) ? 'comment' : '')].filter((t) => t !== '').join(': ');
        }
        SECS.forEach((_, si) => {
            const c = $(`.rg[data-s="${si}"] .rc`);
            const all = qsOf(si);
            if (c !== null)
                c.textContent = `${all.filter(answered).length} of ${all.length}`;
        });
    }
    // A report opens on its first unanswered change; only the open one lists its changes, so every report fits the window.
    function openReport(si) {
        if (VIEWS[openAt]?.sec !== si)
            go(Math.max(VIEWS.findIndex((v) => v.sec === si), VIEWS.findIndex((v) => v.sec === si && v.q !== null && !answered(v.q))));
    }
    const PLACE = `${KEY}:at`;
    function go(i) {
        const v = VIEWS[i];
        if (v === undefined || i === openAt)
            return;
        closePop();
        if (fullQ !== null)
            setFull(fullQ, false);
        const old = VIEWS[openAt];
        if (old !== undefined) {
            old.el.hidden = true;
            old.btn.removeAttribute('aria-current');
            const ov = old.q?.v;
            // A clip left behind stops; its place is kept and the player is back when the change is opened again.
            if (ov !== null && ov !== undefined && ov.pl !== null) {
                ov.pl.destroy();
                ov.pl = null;
            }
        }
        openAt = i;
        v.el.hidden = false;
        v.btn.setAttribute('aria-current', 'true');
        const s = SECS[v.sec];
        const chat = need('.bar .chat');
        need('b', chat).textContent = s?.chat ?? '';
        need('.proj', chat).textContent = s?.project ?? '';
        need('.acc', chat).textContent = s?.account ?? '';
        document.body.dataset['asks'] = qsOf(v.sec).length > 0 ? '1' : '0';
        for (const b of $$('.nav .prev', v.el))
            b.disabled = i === 0;
        for (const b of $$('.nav .next', v.el))
            b.disabled = i === VIEWS.length - 1;
        const rail = need('.rail');
        rail.classList.remove('open');
        if (qsOf(v.sec).length === 0)
            showTold(true);
        for (const g of $$('.rg', rail))
            g.classList.toggle('cur', g.dataset['s'] === String(v.sec));
        const r = v.btn.getBoundingClientRect();
        const box = rail.getBoundingClientRect();
        if (r.top < box.top + 40)
            rail.scrollTop += r.top - box.top - 40;
        else if (r.bottom > box.bottom - 40)
            rail.scrollTop += r.bottom - box.bottom + 40;
        scrollTo(0, 0);
        refresh();
        try {
            localStorage.setItem(PLACE, v.id);
        }
        catch {
            // storage blocked: the page opens on its first change
        }
    }
    function firstView() {
        let id = null;
        try {
            id = localStorage.getItem(PLACE);
        }
        catch {
            id = null;
        }
        return Math.max(0, VIEWS.findIndex((v) => v.id === id));
    }
    /* ---------- voice: a microphone beside each comment (voice.mts writes the words down with OxiYapper, on this machine) ---------- */
    /** Ten minutes: the most voice.mts takes. */
    const MAX_TALK = 600000;
    /** Esc drops what the last pressed microphone is doing; null when none is at work. */
    let dropVoice = null;
    /** Ends the recording that is on, so its words go to its own field. */
    let endTalk = null;
    /** A running time beside what the microphone does; `each` runs with it, `end` stops it. */
    function timer(each = () => undefined) {
        const el = h('b', { class: 'num', 'aria-hidden': 'true' }, '0:00');
        const from = Date.now();
        const id = window.setInterval(() => {
            const ms = Date.now() - from;
            el.textContent = `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
            each(ms);
        }, 200);
        return { el, end: () => { window.clearInterval(id); } };
    }
    /** 16 kHz mono 16-bit WAV of what the browser recorded: the one format OxiYapper reads without another tool. */
    async function wavOf(rec) {
        const RATE = 16000;
        const a = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await rec.arrayBuffer());
        const chans = Array.from({ length: a.numberOfChannels }, (_, c) => a.getChannelData(c));
        const v = new DataView(new ArrayBuffer(44 + a.length * 2));
        const word = (at, s) => { for (let i = 0; i < s.length; i++)
            v.setUint8(at + i, s.charCodeAt(i)); };
        word(0, 'RIFF');
        v.setUint32(4, 36 + a.length * 2, true);
        word(8, 'WAVEfmt ');
        v.setUint32(16, 16, true);
        v.setUint16(20, 1, true);
        v.setUint16(22, 1, true);
        v.setUint32(24, RATE, true);
        v.setUint32(28, RATE * 2, true);
        v.setUint16(32, 2, true);
        v.setUint16(34, 16, true);
        word(36, 'data');
        v.setUint32(40, a.length * 2, true);
        for (let i = 0; i < a.length; i++)
            v.setInt16(44 + i * 2, clamp(chans.reduce((sum, ch) => sum + (ch[i] ?? 0), 0) / chans.length, -1, 1) * 32767, true);
        return new Blob([v.buffer], { type: 'audio/wav' });
    }
    function withMic(ta, voice, q) {
        const OFF = `Voice is off. Double-click ${voice.start} and press the microphone again. Typing works as always.`;
        const btn = h('button', { class: 'mic', type: 'button', 'aria-label': `Dictate the comment on question ${q.num}`, title: 'Dictate', onclick: () => { press(); } }, icon('mic'), icon('square', 'stop'));
        const line = h('div', { class: 'mic-say', role: 'status', hidden: true });
        const box = h('div', { class: 'say', 'data-voice': 'idle' }, ta, btn, line);
        // A recording whose words did not come: the next press sends it again.
        let kept = null;
        // A new press or Esc makes every answer of the turn before it late.
        let turn = 0;
        let stop = () => undefined;
        const show = (s, ...say) => {
            box.dataset['voice'] = s;
            btn.title = s === 'rec' ? 'Stop and write it down' : s === 'busy' ? 'Writing it down' : kept === null ? 'Dictate' : 'Send the recording again';
            line.replaceChildren();
            kidsOf(line, say);
            line.hidden = say.length === 0;
            if (s === 'idle' && kept === null) {
                if (dropVoice === drop)
                    dropVoice = null;
            }
            else
                dropVoice = drop;
        };
        const drop = () => { turn++; stop(); kept = null; show('idle'); };
        ta.addEventListener('input', () => { if (box.dataset['voice'] === 'idle')
            show('idle'); });
        const put = (text) => {
            const at = ta.selectionEnd;
            const before = ta.value.slice(0, at);
            const after = ta.value.slice(at);
            ta.setRangeText(`${before === '' || /\s$/u.test(before) ? '' : ' '}${text}${after === '' || /^\s/u.test(after) ? '' : ' '}`, at, at, 'end');
            ta.dispatchEvent(new Event('input'));
            // The words are edited next, unless the person is already somewhere else.
            if (document.activeElement === btn || document.activeElement === document.body)
                ta.focus({ preventScroll: true });
            ta.scrollTop = ta.scrollHeight;
        };
        const ask = (body, signal) => fetch(`http://127.0.0.1:${voice.port}/${body === null ? 'ahead' : ''}`, { method: body === null ? 'GET' : 'POST', headers: { 'X-Voice-Key': voice.key }, body, signal });
        async function send(rec) {
            const mine = ++turn;
            const ctl = new AbortController();
            stop = () => { ctl.abort(); };
            kept = rec;
            const time = timer();
            show('busy', 'Writing it down ', time.el, '. Esc cancels.');
            let fail = OFF;
            try {
                const wav = await wavOf(rec).catch(() => null);
                if (mine !== turn)
                    return;
                if (wav === null) {
                    kept = null;
                    show('idle', 'The microphone recorded nothing.');
                    return;
                }
                const r = await ask(wav, AbortSignal.any([ctl.signal, AbortSignal.timeout(600000)]));
                const text = await r.text();
                if (mine !== turn)
                    return;
                if (r.ok) {
                    kept = null;
                    show('idle', ...(text === '' ? ['Nothing was heard.'] : []));
                    if (text !== '')
                        put(text);
                    return;
                }
                fail = `No text: ${text}.`;
            }
            catch {
                // The helper went to sleep or was closed: OFF says how to wake it.
            }
            finally {
                time.end();
            }
            if (mine === turn)
                show('idle', fail, ' The recording is kept: the next press sends it again, Esc drops it.');
        }
        async function talk() {
            const mine = ++turn;
            stop = () => undefined;
            show('ask', 'Allow the microphone if the browser asks.');
            try {
                // Asked before the microphone, so nobody speaks to a helper that is not there.
                if (!(await ask(null, AbortSignal.timeout(3000))).ok)
                    throw new Error('wrong key');
            }
            catch {
                if (mine === turn)
                    show('idle', OFF);
                return;
            }
            if (mine !== turn)
                return;
            let mic;
            try {
                mic = await navigator.mediaDevices.getUserMedia({ audio: true });
            }
            catch {
                if (mine === turn)
                    show('idle', 'The browser gave no microphone: allow it for this page and press again.');
                return;
            }
            const off = () => { for (const t of mic.getTracks())
                t.stop(); };
            if (mine !== turn) {
                off();
                return;
            }
            const rec = new MediaRecorder(mic);
            const parts = [];
            const end = () => { if (rec.state !== 'inactive')
                rec.stop(); };
            // Turning to another change on the day page hides the button: a recording nobody sees must not go on.
            const time = timer((ms) => { if (ms >= MAX_TALK || !btn.checkVisibility())
                end(); });
            rec.addEventListener('dataavailable', (e) => { parts.push(e.data); });
            rec.addEventListener('stop', () => {
                time.end();
                off();
                if (endTalk === end)
                    endTalk = null;
                if (mine === turn)
                    void send(new Blob(parts, { type: rec.mimeType }));
            });
            stop = end;
            endTalk = end;
            rec.start();
            show('rec', h('span', { class: 'dot', 'aria-hidden': 'true' }), 'Recording ', time.el, '. Press again to write it down, Esc cancels.');
        }
        function press() {
            const s = box.dataset['voice'];
            if (s === 'rec') {
                stop();
                return;
            }
            if (s !== 'idle')
                return;
            endTalk?.();
            if (kept === null)
                void talk();
            else
                void send(kept);
        }
        return box;
    }
    /* ---------- keys ---------- */
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            if (dropVoice !== null) {
                dropVoice();
                e.preventDefault();
                return;
            }
            if (pop !== null) {
                closePop();
                e.preventDefault();
            }
            else if (fullQ !== null) {
                setFull(fullQ, false);
                e.preventDefault();
            }
            return;
        }
        const t = elOf(e.target);
        if (t !== null && t.matches('input, textarea, select'))
            return;
        const vr = fullQ === null ? t?.closest('.viewer') : fullQ.v?.root;
        if (vr === undefined || vr === null)
            return;
        const q = questionOf(vr);
        const v = q?.v;
        if (q === undefined || v === null || v === undefined)
            return;
        if (v.pl !== null && t?.closest('.handle') === null && v.pl.handleKey(e)) {
            e.preventDefault();
            return;
        }
        const f = $('.frame.curtain', v.canvas);
        const mv = f === null ? undefined : setX.get(f);
        if (mv !== undefined && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && t?.closest('.handle, .v-player') === null) {
            mv(viewState(q).x + (e.key === 'ArrowLeft' ? -2 : 2) * (e.shiftKey ? 5 : 1));
            save();
            e.preventDefault();
        }
    });
    /* ---------- prose below the questions: code copy buttons, auto-height live frames ---------- */
    document.addEventListener('click', (e) => {
        const b = elOf(e.target)?.closest('pre button');
        const code = b?.nextElementSibling;
        if (!(b instanceof HTMLElement) || !code)
            return;
        void copyText(code.textContent ?? '').then((ok) => {
            if (!ok)
                return;
            const was = b.textContent;
            b.textContent = 'Copied';
            window.setTimeout(() => { b.textContent = was; }, 2000);
        });
    });
    addEventListener('message', (e) => {
        const data = e.data;
        const hgt = isRec(data) ? data['rpH'] : undefined;
        if (typeof hgt !== 'number')
            return;
        for (const f of $$('iframe[data-auto]'))
            if (f.contentWindow === e.source)
                f.style.height = Math.ceil(hgt) + 'px';
    });
    /* ---------- boot ---------- */
    function buildPage(app) {
        const n = D.qs.length;
        const recs = D.qs.filter((q) => q.cols.some((o) => o.rec)).length;
        const word = REPORT ? (n === 1 ? 'change' : 'changes') : (n === 1 ? 'question' : 'questions');
        // One question: its own table already shows the recommendation and the pick, so a one-row summary and its count
        // only repeat it (owner, 2026-12-15: «Одинаковые блоки подряд», «много текста»).
        const sub = n < 2 ? '' : `${n} ${word}, ${recs === n ? 'each with a recommendation' : `${recs} with a recommendation`}`;
        const lead = h('div', { class: 'mlead' });
        lead.innerHTML = META.lead;
        const wrap = h('div', { class: 'wrap' }, h('header', { class: 'mast' }, h('p', { class: 'kind' }, META.title), h('h1', {}, META.doc), lead.childNodes.length > 0 ? lead : null, sub === '' ? null : h('p', { class: 'sub' }, sub)), n > 1 ? buildStrip() : null, D.qs.map(buildQuestion));
        const rest = document.getElementById('rest');
        if (rest !== null)
            wrap.append(rest);
        app.replaceChildren(buildBar(), h('main', {}, wrap));
        document.title = `${META.title}: ${META.doc}`;
    }
    async function boot() {
        const chats = [];
        const qs = [];
        if (DAY)
            readSecs(chats, qs);
        else
            for (const el of $$('script.ask-src')) {
                const src = (el.textContent ?? '').replace(/<\\([/!])/gu, '<$1');
                const got = parseAsk(src, chats.length, qs.length + 1);
                chats.push(got.chat);
                qs.push(...got.qs);
            }
        D = { chats: chats.length > 0 ? chats : [{ name: document.body.dataset['chat'] ?? '', account: document.body.dataset['account'] ?? '' }], qs };
        arrange(D.qs);
        await probeAll(D);
        load();
        const app = need('#app');
        if (DAY)
            buildDay(app);
        else
            buildPage(app);
        const ro = new ResizeObserver((es) => { for (const e of es) {
            const q = e.target instanceof HTMLElement ? questionOf(e.target) : undefined;
            if (q !== undefined)
                layout(q);
        } });
        for (const q of D.qs) {
            layout(q);
            ro.observe(cmpOf(q));
        }
        for (const q of D.qs)
            if (q.v !== null)
                paint(q);
        refresh();
        if (DAY)
            go(firstView());
        // Decode every still once, in the background, so the first switch to any screen is instant.
        const keep = [];
        const warm = () => { for (const sh of allShots(D))
            if (sh.ok && sh.kind === 'img') {
                const i = new Image();
                i.src = mediaUrl(sh.file);
                void i.decode().catch(() => undefined);
                keep.push(i);
            } };
        if (typeof window.requestIdleCallback === 'function')
            window.requestIdleCallback(warm);
        else
            window.setTimeout(warm, 1);
        // oxlint-disable-next-line no-underscore-dangle -- the name check.mts reads
        window.__r2keep = keep;
        // oxlint-disable-next-line no-underscore-dangle -- the name check.mts reads
        window.__r2 = { S, get D() { return D; }, answersText, setFull, paint, go, VIEWS };
        document.body.dataset['ready'] = '1';
    }
    boot().catch((err) => {
        need('#app').textContent = 'The page did not open: ' + (err instanceof Error ? err.message : String(err));
        console.error(err);
        document.body.dataset['ready'] = 'error';
    });
})();
