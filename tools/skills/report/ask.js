"use strict";
// The answer runtime of every page a chat hands the owner (report.mts pages, LifeLines mockup choice pages).
// It runs in the browser, inlined into the page, so it is a plain script: no imports, no exports. The build
// (src/tsconfig.page.json) compiles this file to ask.js beside report.mts, which reads and inlines that.
// Markup: .ak-chat[data-chat] blocks hold .ak-q[data-q] questions; a question holds .ak-opt[data-v] options, or carries
// data-options="A|B|C" and gets plain ones. A question outside every .ak-chat belongs to body[data-chat], and its notes and
// copy button go to [data-ak-end] or the end of the page. Picks, comments, marked spots and notes autosave per page; the
// copied text starts with the chat name. Pictures and before/after halves are compare.js's; a click opens a shot 1:1.
// Keys: 1-9 pick an option of the question in view, arrows go to the next or previous one.
// LifeLines tools/design/mockup/kit/ask.js is a copy of the built ask.js: copy it there after a change.
(() => {
    const D = document;
    const B = D.body;
    const isRec = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);
    const strMap = (x) => {
        const out = {};
        if (isRec(x))
            for (const [k, v] of Object.entries(x))
                if (typeof v === 'string')
                    out[k] = v;
        return out;
    };
    const pinsOf = (x) => {
        const out = {};
        if (!isRec(x))
            return out;
        for (const [k, list] of Object.entries(x)) {
            if (!Array.isArray(list))
                continue;
            const pins = [];
            for (const p of list) {
                if (isRec(p) && typeof p['f'] === 'number' && typeof p['cap'] === 'string' && typeof p['x'] === 'number' && typeof p['y'] === 'number') {
                    pins.push({ f: p['f'], cap: p['cap'], x: p['x'], y: p['y'], t: typeof p['t'] === 'string' ? p['t'] : '' });
                }
            }
            out[k] = pins;
        }
        return out;
    };
    const langAttr = B.dataset['akLang'];
    const lang = langAttr !== undefined && langAttr !== '' ? langAttr : (D.documentElement.lang || 'ru');
    const ru = !/^en/iu.test(lang);
    const ruWords = {
        c: 'Комментарий', cph: 'Комментарий…', notes: 'Общие заметки для этого чата', nph: 'Всё, что не про один вопрос',
        pnotes: 'Замечания к этой странице', copy: 'Скопировать ответы', copyTo: (c) => `Скопировать ответы для «${c}»`, done: 'Скопировано: вставь в чат', none: 'не отвечено',
        copyNone: 'Скопировать: ответов пока нет', copyAll: (n) => (n === 1 ? 'Скопировать ответ' : `Скопировать ответы · ${n === 2 ? 'оба' : `все ${n}`}`), allKeep: 'Оставить всё как стало',
        allShort: 'Рекомендованные', keepShort: 'Всё как стало', copyOne: 'Скопировать ответ', zoom: 'Картинка крупно', pinHow: 'Нажми на картинку, чтобы поставить точку',
        of: (a, b) => `Отвечено ${a} из ${b}`, saved: 'сохранено', unsaved: 'не сохраняется', unsavedWhy: 'Ответы не сохраняются в этом окне: скопируй их до закрытия', nameHint: 'Нажми, чтобы скопировать название',
        mk: (on) => `Рамки: ${on ? 'вкл' : 'выкл'}`, head: (c, p, a) => `Чат «${c}»${a === '' ? '' : ` (аккаунт ${a})`}: мои ответы со страницы «${p}»`, acct: 'аккаунт',
        cm: 'комментарий', gn: 'Общие заметки', to: 'Ответ в чат', un: 'не доказано', all: 'Принять рекомендованные', manual: 'Скопировать не вышло: выдели текст (Ctrl+A, Ctrl+C) и вставь в чат', close: 'Закрыть',
        pin: 'Отметить место на картинке', pinShort: 'Точка', pinOn: 'Нажми на картинку: туда встанет точка', pinOff: 'Отмена', pinPh: 'Что здесь не так', letters: 'абвгдежзиклмнопрстуфхцчшэюя',
        pinLine: (i, cap, x, y, t) => `   точка ${i} на «${cap}» (${x} % слева, ${y} % сверху)${t === '' ? '' : `: ${t}`}`, pinItem: (i, cap) => `Точка ${i} · ${cap}`, rm: (i) => `Убрать точку ${i}`,
        pg: 'Точки на картинках страницы', step: (n, total) => `Решение ${n} из ${total} · клавиши 1–9 выбирают, → следующее`,
    };
    const enWords = {
        c: 'Comment', cph: 'Comment…', notes: 'General notes for this chat', nph: 'Anything not about one question',
        pnotes: 'Notes on this page', copy: 'Copy answers', copyTo: (c) => `Copy answers for "${c}"`, done: 'Copied: paste it into the chat', none: 'no answer',
        copyNone: 'Copy: no answers yet', copyAll: (n) => (n === 1 ? 'Copy the answer' : `Copy answers · all ${n}`), allKeep: 'Keep everything as it became',
        allShort: 'Recommended', keepShort: 'Keep all', copyOne: 'Copy the answer', zoom: 'Picture, large', pinHow: 'Click a picture to drop a point',
        of: (a, b) => `Answered ${a} of ${b}`, saved: 'saved', unsaved: 'not saved', unsavedWhy: 'Answers are not saved in this window: copy them before closing', nameHint: 'Click to copy the name',
        mk: (on) => `Marks: ${on ? 'on' : 'off'}`, head: (c, p, a) => `Chat "${c}"${a === '' ? '' : ` (account ${a})`}: my answers from the page "${p}"`, acct: 'account',
        cm: 'comment', gn: 'General notes', to: 'Answers go to the chat', un: 'not proven', all: 'Take recommended', manual: 'Copy failed: select the text (Ctrl+A, Ctrl+C) and paste it into the chat', close: 'Close',
        pin: 'Mark a spot on a picture', pinShort: 'Point', pinOn: 'Click a picture to drop a point', pinOff: 'Cancel', pinPh: 'What is wrong here', letters: 'abcdefghijklmnopqrstuvwxyz',
        pinLine: (i, cap, x, y, t) => `   point ${i} on "${cap}" (${x} % from left, ${y} % from top)${t === '' ? '' : `: ${t}`}`, pinItem: (i, cap) => `Point ${i} · ${cap}`, rm: (i) => `Remove point ${i}`,
        pg: 'Points on the page pictures', step: (n, total) => `Decision ${n} of ${total} · keys 1–9 pick, → next`,
    };
    const T = ru ? ruWords : enWords;
    const el = (tag, cls, text) => {
        const e = D.createElement(tag);
        if (cls !== undefined && cls !== '')
            e.className = cls;
        if (text !== undefined)
            e.textContent = text;
        return e;
    };
    /** The nearest element up from an event target that matches, if any. */
    const closestEl = (target, selector) => (target instanceof Element ? target.closest(selector) : null);
    const pageName = () => {
        const p = B.dataset['page'];
        return p !== undefined && p !== '' ? p : D.title;
    };
    const KEY = `ak:${location.pathname}|${pageName()}`;
    let st = { p: {}, c: {}, n: {}, pins: {}, nomk: undefined };
    try {
        const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}');
        if (isRec(stored))
            st = { p: strMap(stored['p']), c: strMap(stored['c']), n: strMap(stored['n']), pins: pinsOf(stored['pins']), nomk: typeof stored['nomk'] === 'boolean' ? stored['nomk'] : undefined };
    }
    catch {
        st = { p: {}, c: {}, n: {}, pins: {}, nomk: undefined };
    }
    const msg = el('span', 'ak-msg');
    // Known from the start, so the count never grows a word after the first pick.
    try {
        localStorage.setItem(`${KEY}?`, '1');
        localStorage.removeItem(`${KEY}?`);
        msg.dataset['s'] = T.saved;
    }
    catch {
        msg.dataset['s'] = T.unsaved;
        msg.title = T.unsavedWhy;
    }
    // What the copy button shows of the count, once it exists.
    let afterCount = (_n) => undefined;
    const save = () => {
        try {
            localStorage.setItem(KEY, JSON.stringify(st));
            msg.dataset['s'] = T.saved;
        }
        catch {
            msg.dataset['s'] = T.unsaved;
            msg.title = T.unsavedWhy;
        }
        count();
    };
    const copyText = async (text, ok) => {
        try {
            await navigator.clipboard.writeText(text);
            ok();
            return;
        }
        catch {
            // a file:// page may have no clipboard API
        }
        const a = el('textarea');
        a.value = text;
        a.style.cssText = 'position:fixed;left:-99rem';
        B.append(a);
        a.select();
        let done = false;
        try {
            // The old copy command is the fallback for a page opened from a file, where the clipboard API is missing.
            // oxlint-disable-next-line no-deprecated
            done = D.execCommand('copy');
        }
        catch {
            done = false;
        }
        a.remove();
        if (done) {
            ok();
            return;
        }
        const box = el('div', 'ak-manual');
        const ta = el('textarea');
        const x = el('button', 'ak-btn ak-sec', T.close);
        ta.value = text;
        ta.readOnly = true;
        x.type = 'button';
        x.onclick = () => { box.remove(); };
        box.append(el('b', '', T.manual), ta, x);
        B.append(box);
        ta.focus();
        ta.select();
    };
    window.akCopy = copyText;
    const say = (b, i) => {
        [...b.children].forEach((s, j) => { s.classList.toggle('ak-on', j === i); });
    };
    /** Labels that share one grid cell (ask.css .ak-two), so a button never resizes when its text changes. */
    const labels = (b, list) => {
        b.classList.add('ak-two');
        b.replaceChildren(...list.map((t) => el('span', '', t)));
        say(b, 0);
    };
    const flashTimers = new WeakMap();
    /** Label i for four seconds, then the label back() names at that moment. */
    const flash = (b, i, back) => {
        say(b, i);
        clearTimeout(flashTimers.get(b));
        flashTimers.set(b, setTimeout(() => {
            flashTimers.delete(b);
            say(b, back());
        }, 4000));
    };
    const has = (s) => s !== undefined && s !== '';
    /** A field one line high until its text needs more (red team: growing on focus alone pushed the page 90 px). */
    const grow = (ta) => {
        ta.style.height = '';
        // Empty, it keeps its own one-line height: measured before the shell moved it, it once kept a stale taller one.
        if (ta.value !== '' && ta.scrollHeight > ta.clientHeight)
            ta.style.height = `${ta.scrollHeight + ta.offsetHeight - ta.clientHeight}px`;
    };
    // A field focused by Tab while partly under the window's edge: Chrome only reveals its caret line, which leaves the
    // field's bottom (and its scroll-margin) cut off (check.mts, 2026-12-04, 1440x900). After the browser's own scroll the
    // whole field is brought in with block 'nearest', which keeps the bar's scroll-margin; a field already in view stays put.
    // Only a focus by Tab: the shell focuses notes itself with preventScroll (a point just placed), and the page must stay.
    let tabbed = false;
    D.addEventListener('keydown', (e) => { tabbed = e.key === 'Tab'; }, true);
    D.addEventListener('pointerdown', () => { tabbed = false; }, true);
    D.addEventListener('focusin', (e) => {
        const ta = e.target;
        const byTab = tabbed;
        tabbed = false;
        if (!byTab || !(ta instanceof HTMLTextAreaElement) || ta.closest('.ak-chat, .ak-end, .ak-cm') === null)
            return;
        requestAnimationFrame(() => {
            const r = ta.getBoundingClientRect();
            const cs = getComputedStyle(ta);
            if (r.top < parseFloat(cs.scrollMarginTop) || r.bottom > innerHeight - parseFloat(cs.scrollMarginBottom))
                ta.scrollIntoView({ block: 'nearest' });
        });
    });
    // A hand-written page (a mockup) gets the chat bar from body[data-chat] and its unproven lines marked, as report.mts does at build.
    const bodyChat = B.dataset['chat'];
    if (has(bodyChat) && D.querySelector('.ak-chatbar') === null) {
        const bar = el('div', 'ak-chatbar');
        const nb = el('b', 'ak-name', `«${bodyChat}»`);
        nb.dataset['akName'] = bodyChat;
        bar.append(T.to, ' ', nb);
        const bodyAccount = B.dataset['account'];
        if (has(bodyAccount)) {
            const ac = el('span', 'ak-acct', `${T.acct} `);
            ac.append(el('b', '', bodyAccount));
            bar.append(ac);
        }
        // A page with its own toolbar marks it [data-ak-bar] and the bar joins it; on bare body it would sit outside the page's theme.
        const slot = D.querySelector('[data-ak-bar]');
        if (slot === null)
            (D.querySelector('body > main') ?? B).prepend(bar);
        else
            slot.append(bar);
    }
    D.querySelectorAll('.ak-proof li:not(.ak-un)').forEach((li) => {
        if (/не доказано|не проверено|не подтверждено|not proven|not checked|unverified/iu.test(li.textContent)) {
            li.className = 'ak-un';
            li.dataset['un'] = T.un;
        }
    });
    // A chat's name copies itself on a click (owner, 2026-12-02: a separate copy button is useless); a tick shows in a slot
    // that is always there, so nothing moves. Delegated, so a copy of the name elsewhere (compare.js's top bar) works too.
    D.querySelectorAll('[data-ak-name]').forEach((b) => {
        b.title = T.nameHint;
        b.tabIndex = 0;
        b.setAttribute('role', 'button');
    });
    const copyName = (b) => {
        void copyText(b.dataset['akName'] ?? '', () => {
            D.querySelectorAll('[data-ak-name]').forEach((x) => { x.classList.toggle('ak-copied', x === b); });
            clearTimeout(flashTimers.get(b));
            flashTimers.set(b, setTimeout(() => { b.classList.remove('ak-copied'); }, 2000));
        });
    };
    D.addEventListener('click', (e) => {
        const b = closestEl(e.target, '[data-ak-name]');
        if (b !== null)
            copyName(b);
    });
    D.addEventListener('keydown', (e) => {
        const b = closestEl(e.target, '[data-ak-name]');
        if (b !== null && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            copyName(b);
        }
    });
    // Chats: every .ak-chat, plus one tail block for questions that stand outside any (mockup pages), or for a page
    // without questions, so a remark or a marked spot can still be copied to the chat that made it.
    const qs = [...D.querySelectorAll('.ak-q')];
    // Picks are kept by number and question text, so a rebuilt page with other questions does not inherit old answers.
    qs.forEach((q, i) => {
        if (!has(q.dataset['n']))
            q.dataset['n'] = String(i + 1);
        q.dataset['k'] = `${q.dataset['n'] ?? ''}|${q.dataset['q'] ?? ''}`;
    });
    const chats = [...D.querySelectorAll('.ak-chat')];
    const allButtons = [];
    const main = D.querySelector('body > main') ?? B;
    if (qs.some((q) => q.closest('.ak-chat') === null) || (qs.length === 0 && has(bodyChat))) {
        const tail = el('section', `ak-chat ak-tail${qs.length > 0 ? '' : ' ak-page'}`);
        tail.dataset['chat'] = bodyChat ?? '';
        (D.querySelector('[data-ak-end]') ?? main).append(tail);
        chats.push(tail);
    }
    const chatOf = (q) => q.closest('.ak-chat') ?? chats.at(-1);
    const name = (c) => {
        const own = c.dataset['chat'];
        return has(own) ? own : (bodyChat ?? '');
    };
    const acctOf = (c) => {
        const own = c.dataset['account'];
        if (has(own))
            return own;
        return name(c) === bodyChat ? (B.dataset['account'] ?? '') : '';
    };
    // Pictures outside the questions get a frame a point can sit in; their points go to the page's own chat.
    D.querySelectorAll('main figure > img').forEach((img) => {
        if (img.closest('.ak-q') !== null)
            return;
        const f = el('span', 'ak-pf');
        img.before(f);
        f.append(img);
    });
    const pageChat = chats.find((c) => name(c) === bodyChat) ?? chats[0];
    // What a question's buttons hold, kept beside the element: its options and how to paint its pick.
    const optsOf = new Map();
    const painters = new Map();
    const capOf = (fig) => fig?.querySelector('figcaption')?.textContent?.trim() ?? '';
    // Marked spots: a point on a picture plus what is wrong there, kept per question (or per page) and copied as text.
    let pinning = null;
    // Kept in the order of the first look, before compare.js moves screens between halves: a saved point names its frame by place.
    const frameLists = new Map();
    const framesOf = (scope) => {
        const known = frameLists.get(scope);
        if (known !== undefined)
            return known;
        const list = scope === 'page' ? [...D.querySelectorAll('.ak-pf')] : [...scope.querySelectorAll('.ak-frame')];
        list.forEach((f, i) => { f.dataset['akf'] = String(i); });
        frameLists.set(scope, list);
        return list;
    };
    /* A copy of a frame (compare.js shows one screen in both halves as the screen and its copy) is that frame: a point shows
       on both and can be placed on either (red team: the copy took no point and opened the zoom instead). */
    const indexIn = (scope, f) => {
        const list = framesOf(scope);
        const at = list.indexOf(f);
        if (at >= 0)
            return at;
        const host = scope === 'page' ? D.body : scope;
        return has(f.dataset['akf']) && host.contains(f) && f.matches('.ak-frame, .ak-pf') ? Number(f.dataset['akf']) : -1;
    };
    const shownFrames = (scope, i) => {
        const host = scope === 'page' ? D : scope;
        return [...host.querySelectorAll(`:is(.ak-frame, .ak-pf)[data-akf="${i}"]`)];
    };
    // Points are lettered, so a point of yours never reads as the chat's numbered mark beside it (red team: two «1» on one spot).
    const letter = (i) => T.letters[i] ?? String(i + 1);
    const scopeKey = (scope) => (scope === 'page' ? 'page' : (scope.dataset['k'] ?? ''));
    const frameCap = (f) => [f.dataset['cap'], capOf(f.closest('figure')), f.querySelector('img')?.alt].find(has) ?? '?';
    const lists = new Map();
    const paintPins = () => {
        D.querySelectorAll('.ak-pin').forEach((p) => { p.remove(); });
        for (const [scope, ol] of lists) {
            const k = scopeKey(scope);
            const mine = st.pins[k] ?? [];
            const frames = framesOf(scope);
            ol.textContent = '';
            mine.forEach((p, i) => {
                if (frames[p.f] !== undefined) {
                    for (const f of shownFrames(scope, p.f)) {
                        const dot = el('span', 'ak-pin', letter(i));
                        dot.style.left = `${p.x}%`;
                        dot.style.top = `${p.y}%`;
                        dot.dataset['i'] = String(i);
                        dot.title = `${T.pinItem(letter(i), p.cap)}${p.t.trim() === '' ? '' : `: ${p.t.trim()}`}`;
                        f.append(dot);
                    }
                }
                const li = el('li');
                // A point and its row light together, either one hovered (red team, round 4: the dot said nothing).
                const hot = (on) => {
                    li.classList.toggle('ak-hot', on);
                    (scope === 'page' ? D : scope).querySelectorAll(`.ak-pin[data-i="${i}"]`).forEach((d) => { d.classList.toggle('ak-hot', on); });
                };
                li.addEventListener('mouseenter', () => { hot(true); });
                li.addEventListener('mouseleave', () => { hot(false); });
                const x = el('button', 'ak-pin-x', '×');
                const ta = el('textarea');
                li.append(T.pinItem(letter(i), p.cap), ' ', x, ta);
                x.type = 'button';
                x.setAttribute('aria-label', T.rm(letter(i)));
                x.onclick = () => {
                    mine.splice(i, 1);
                    if (mine.length === 0)
                        delete st.pins[k];
                    paintPins();
                    save();
                    (scope === 'page' ? null : scope.querySelector('.ak-cm textarea'))?.focus();
                };
                ta.rows = 1;
                ta.placeholder = T.pinPh;
                ta.value = p.t;
                ta.oninput = () => {
                    p.t = ta.value;
                    grow(ta);
                    (scope === 'page' ? D : scope).querySelectorAll(`.ak-pin[data-i="${i}"]`).forEach((d) => { d.title = `${T.pinItem(letter(i), p.cap)}${p.t.trim() === '' ? '' : `: ${p.t.trim()}`}`; });
                    save();
                };
                ol.append(li);
                requestAnimationFrame(() => { grow(ta); });
                (scope === 'page' ? D : scope).querySelectorAll(`.ak-pin[data-i="${i}"]`).forEach((d) => {
                    d.addEventListener('mouseenter', () => { hot(true); });
                    d.addEventListener('mouseleave', () => { hot(false); });
                });
            });
        }
    };
    // Pin mode lights only its own question's pictures (or the page's own pictures), never every picture on the page.
    const clearPinHints = () => {
        D.querySelectorAll('.ak-pinscope').forEach((x) => { x.classList.remove('ak-pinscope'); });
        B.classList.remove('ak-pinpage');
        D.querySelectorAll('.ak-cm-h > textarea').forEach((t) => { t.placeholder = T.cph; });
        D.querySelectorAll('.ak-pinon').forEach((x) => {
            x.classList.remove('ak-pinon');
            if (x.classList.contains('ak-pinic'))
                x.title = T.pin;
            say(x.classList.contains('ak-pinic') ? x.querySelector(':scope > span') ?? x : x, 0);
        });
    };
    /** The "mark a spot" button and its hint go into row, the list of points into holder; icon: a small icon button
        (beside a comment) whose words are its title. */
    const pinButton = (scope, row, holder, icon = false) => {
        if (framesOf(scope).length === 0)
            return;
        const b = el('button', icon ? 'ak-cbtn ak-pinic' : 'ak-cbtn');
        const ol = el('ol', 'ak-pins');
        b.type = 'button';
        if (icon) {
            // Icon and word together in each label, so whichever shows is centred in the button (red team: 2 px off).
            const svg = () => {
                const g = D.createElementNS('http://www.w3.org/2000/svg', 'svg');
                g.setAttribute('viewBox', '0 0 24 24');
                g.setAttribute('aria-hidden', 'true');
                g.innerHTML = '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/>';
                return g;
            };
            const words = el('span');
            labels(words, [T.pinShort, T.pinOff]);
            words.querySelectorAll(':scope > span').forEach((w) => { w.prepend(svg()); });
            b.append(words);
            b.title = T.pin;
            b.setAttribute('aria-label', T.pin);
        }
        else
            labels(b, [T.pin, T.pinOff]);
        b.onclick = () => {
            const on = pinning !== scope;
            clearPinHints();
            pinning = on ? scope : null;
            B.classList.toggle('ak-pinning', on);
            if (on) {
                if (scope === 'page')
                    B.classList.add('ak-pinpage');
                else
                    scope.classList.add('ak-pinscope');
                const field = row.querySelector(':scope > textarea');
                if (field !== null)
                    field.placeholder = T.pinOn;
                // The placeholder goes once the comment holds text; the button still says it (red team, round 4).
                b.title = T.pinHow;
                say(icon ? b.querySelector(':scope > span') ?? b : b, 1);
                b.classList.add('ak-pinon');
            }
        };
        row.append(b);
        holder.append(ol);
        lists.set(scope, ol);
    };
    D.addEventListener('click', (e) => {
        if (pinning === null)
            return;
        const f = closestEl(e.target, '.ak-frame, .ak-pf');
        const fi = f === null ? -1 : indexIn(pinning, f);
        if (f === null || fi < 0) {
            // A click anywhere else ends pin mode and does what it always does (owner, round 3); the pin button toggles it
            // itself, and compare.js's swipe hands its click on to the picture under it.
            if (closestEl(e.target, '.ak-cbtn') !== null || (pinning !== 'page' && closestEl(e.target, '.dv-sw-in') !== null && pinning.contains(e.target instanceof Node ? e.target : null)))
                return;
            pinning = null;
            B.classList.remove('ak-pinning');
            clearPinHints();
            return;
        }
        // Immediate: the zoom listener on the same document must not open the picture under the new point.
        e.preventDefault();
        e.stopImmediatePropagation();
        const r = f.getBoundingClientRect();
        const k = scopeKey(pinning);
        const list = st.pins[k] ?? [];
        st.pins[k] = list;
        list.push({ f: fi, cap: frameCap(f), x: Math.round(((e.clientX - r.left) / r.width) * 100), y: Math.round(((e.clientY - r.top) / r.height) * 100), t: '' });
        const scope = pinning;
        pinning = null;
        B.classList.remove('ak-pinning');
        clearPinHints();
        paintPins();
        save();
        /* The note is typed right beside the new point, the page does not move (reader: scrolling to the field below took
           the picture off the screen); it is the same text as the point's field in the list. Enter, Esc or a click away
           closes it. */
        const ix = list.length - 1;
        const note = [...(lists.get(scope)?.querySelectorAll('textarea') ?? [])].pop();
        const dot = f.querySelector(`.ak-pin[data-i="${ix}"]`);
        const p = list[ix];
        if (note === undefined || dot === null || p === undefined)
            return;
        const d = dot.getBoundingClientRect();
        const pop = el('textarea', 'ak-pin-pop');
        pop.rows = 1;
        pop.placeholder = T.pinPh;
        pop.setAttribute('aria-label', T.pinItem(letter(ix), p.cap));
        pop.style.left = `${Math.max(8, Math.min(innerWidth - 272, d.right + 8)) + scrollX}px`;
        pop.style.top = `${d.top + scrollY}px`;
        pop.oninput = () => {
            note.value = pop.value;
            note.dispatchEvent(new Event('input'));
            grow(pop);
        };
        const done = () => {
            pop.remove();
        };
        pop.addEventListener('blur', done);
        pop.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' || (ev.key === 'Enter' && !ev.shiftKey)) {
                ev.preventDefault();
                ev.stopPropagation();
                pop.blur();
            }
        });
        B.append(pop);
        pop.focus({ preventScroll: true });
    }, true);
    /** Lines after the first indented under it; a blank line stays empty (red team, round 4: it carried 6 spaces). */
    const indent = (t, pad) => t.split('\n').map((l, i) => (i === 0 || l.trim() === '' ? l.trimEnd() : pad + l.trimEnd())).join('\n');
    const pinLines = (k) => (st.pins[k] ?? []).map((p, i) => T.pinLine(letter(i), p.cap, p.x, p.y, indent(p.t.trim(), '      ')));
    // Option cards fill balanced rows (owner, 2026-12-04: 3 + 1 read as broken): as many columns of the cards' least width
    // as fit, then the fewest rows that hold them split evenly, so 4 cards stand 4 or 2 + 2, 5 cards 5 or 3 + 2 (ask.css --ak-cols).
    const balanceRows = new ResizeObserver((seen) => {
        for (const { target } of seen) {
            if (!(target instanceof HTMLElement))
                continue;
            const cs = getComputedStyle(target);
            const gap = parseFloat(cs.columnGap) || 0;
            const least = 16 * (parseFloat(cs.getPropertyValue('--u')) || 16);
            const n = target.children.length;
            const rows = Math.ceil(n / Math.max(1, Math.floor((target.clientWidth + gap) / (least + gap))));
            target.style.setProperty('--ak-cols', String(Math.max(1, Math.ceil(n / Math.max(1, rows)))));
        }
    });
    for (const q of qs) {
        const n = q.dataset['n'] ?? '';
        const k = q.dataset['k'] ?? '';
        if (q.querySelector('h3') === null) {
            const h = el('h3');
            h.append(el('span', 'ak-n', n), el('span', '', q.dataset['q'] ?? ''));
            q.prepend(h);
        }
        if (qs.length > 1)
            q.querySelector('h3')?.before(el('div', 'ak-step', T.step(qs.indexOf(q) + 1, qs.length)));
        const optionList = q.dataset['options'];
        if (q.querySelector('.ak-opt') === null && has(optionList)) {
            const box = el('div', 'ak-opts');
            optionList.split('|').map((s) => s.trim()).filter((s) => s !== '').forEach((v) => {
                const o = el('div', 'ak-opt');
                const oh = el('div', 'ak-opt-h');
                o.dataset['v'] = v;
                oh.append(el('b', '', v));
                o.append(oh);
                box.append(o);
            });
            q.append(box);
        }
        const opts = [...q.querySelectorAll('.ak-opt')];
        optsOf.set(q, opts);
        const picked = st.p[k];
        if (has(picked) && !opts.some((o) => o.dataset['v'] === picked))
            delete st.p[k];
        const paint = () => {
            opts.forEach((o) => { o.setAttribute('aria-checked', String(st.p[k] === o.dataset['v'])); });
            q.classList.toggle('ak-done', has(st.p[k]));
        };
        opts.forEach((o) => {
            o.setAttribute('role', 'radio');
            o.tabIndex = 0;
            const pick = (e) => {
                if (closestEl(e.target, 'a,.ak-frame,textarea') !== null)
                    return;
                st.p[k] = o.dataset['v'] ?? '';
                paint();
                save();
            };
            o.addEventListener('click', pick);
            o.addEventListener('keydown', (e) => {
                if (e.target === o && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    pick(e);
                }
            });
        });
        const optBox = q.querySelector('.ak-opts');
        optBox?.setAttribute('role', 'radiogroup');
        if (optBox !== null && !optBox.classList.contains('ak-wide'))
            balanceRows.observe(optBox);
        painters.set(q, paint);
        paint();
        // The comment under the choice is one line until it is focused or holds text (owner, 2026-12-02: compact), with
        // "mark a spot" as an icon beside it.
        const cm = el('div', 'ak-cm');
        const ta = el('textarea');
        ta.id = `ak-c-${n}`;
        ta.rows = 1;
        ta.placeholder = T.cph;
        ta.setAttribute('aria-label', T.c);
        ta.value = st.c[k] ?? '';
        ta.oninput = () => {
            st.c[k] = ta.value;
            grow(ta);
            save();
        };
        requestAnimationFrame(() => { grow(ta); });
        const row = el('div', 'ak-row ak-cm-h');
        row.append(ta);
        cm.append(row);
        q.append(cm);
        pinButton(q, row, cm, true);
    }
    const textFor = (c) => {
        const mine = qs.filter((q) => chatOf(q) === c);
        const lines = [T.head(name(c), pageName(), acctOf(c))];
        mine.forEach((q) => {
            const n = q.dataset['n'] ?? '';
            const k = q.dataset['k'] ?? '';
            // The picked option's own words (what changes, how sure) go along, since a before/after pair hides them on the page.
            const picked = optsOf.get(q)?.find((o) => o.dataset['v'] === st.p[k]);
            // The chat does not need its own confidence back (red team): only what the option does.
            const pair = q.querySelector('.dv-opt[data-hint]') !== null;
            const said = picked === undefined || pair ? '' : [...picked.querySelectorAll(':scope > p:not(.ak-sure)')].map((p) => p.textContent.trim()).filter((t) => t !== '').join(' · ');
            lines.push(`${n}. ${q.dataset['q'] ?? ''} — ${(st.p[k] ?? '') || T.none}${said === '' ? '' : ` (${said})`}`);
            const comment = (st.c[k] ?? '').trim();
            if (comment !== '')
                lines.push(`   ${T.cm}: ${indent(comment, '      ')}`);
            lines.push(...pinLines(k));
        });
        if (c === pageChat && (st.pins['page']?.length ?? 0) > 0)
            lines.push(`${T.pg}:`, ...pinLines('page'));
        const notes = (st.n[name(c)] ?? '').trim();
        if (notes !== '')
            lines.push(`${T.gn}: ${notes.split('\n').join('\n   ')}`);
        return lines.join('\n');
    };
    chats.forEach((c, i) => {
        const mine = qs.filter((q) => chatOf(q) === c);
        if (mine.length === 0 && !c.classList.contains('ak-page'))
            return;
        const recs = mine.filter((q) => q.querySelector('.ak-opt[data-rec]') !== null);
        const head = c.querySelector('.ak-chat-h');
        if (head !== null && recs.length > 1) {
            const recOf = (q) => q.querySelector('.ak-opt[data-rec]')?.dataset['v'] ?? '';
            // Every recommendation keeps what the change made (report.mts marks that screen data-keep): the button says so.
            const keeps = recs.every((q) => [...q.querySelectorAll('.dv-opt[data-keep]')].some((o) => o.dataset['ak'] === recOf(q)));
            const all = el('button', 'ak-btn ak-sec ak-all', keeps ? T.allKeep : T.all);
            all.dataset['short'] = keeps ? T.keepShort : T.allShort;
            all.type = 'button';
            all.onclick = () => {
                recs.forEach((q) => {
                    const k = q.dataset['k'] ?? '';
                    if (!has(st.p[k]))
                        st.p[k] = recOf(q);
                    painters.get(q)?.();
                });
                save();
            };
            // Done once nothing is left for it to fill; a cleared answer would bring it back.
            allButtons.push(() => { all.disabled = recs.every((q) => has(st.p[q.dataset['k'] ?? ''])); });
            head.append(all);
        }
        const page = c.classList.contains('ak-page');
        const end = el('div', 'ak-end');
        const id = `ak-notes-${i}`;
        const lab = el('label', '', page ? T.pnotes : T.notes);
        const ta = el('textarea');
        const row = el('div', 'ak-row');
        const b = el('button', 'ak-btn', T.copy);
        const m = el('span', 'ak-msg');
        lab.htmlFor = id;
        ta.id = id;
        ta.rows = 2;
        ta.placeholder = T.nph;
        ta.value = st.n[name(c)] ?? '';
        ta.oninput = () => {
            st.n[name(c)] = ta.value;
            save();
        };
        b.type = 'button';
        b.onclick = () => { void copyText(textFor(c), () => { m.textContent = T.done; }); };
        row.append(b, m);
        end.append(lab, ta);
        if (c === pageChat && framesOf('page').length > 0) {
            const pr = el('div', 'ak-row');
            end.append(pr);
            pinButton('page', pr, end);
        }
        end.append(row);
        c.append(end);
    });
    paintPins();
    // Dock, fixed bottom-right: progress, the marks switch when a shot is marked, and the copy button of the chat in view.
    const live = chats.filter((c) => c.querySelector('.ak-end') !== null);
    const firstLive = live[0];
    if (firstLive === undefined)
        return;
    const dock = el('div', 'ak-dock');
    const dcopy = el('button', 'ak-btn');
    dcopy.type = 'button';
    dock.append(msg);
    if (D.querySelector('.ak-mk') !== null) {
        const mk = el('button', 'ak-btn ak-sec');
        mk.type = 'button';
        labels(mk, [T.mk(true), T.mk(false)]);
        const set = (on) => {
            B.classList.toggle('ak-nomk', !on);
            say(mk, on ? 0 : 1);
        };
        set(st.nomk !== true);
        mk.onclick = () => {
            const off = !B.classList.contains('ak-nomk');
            st.nomk = off;
            set(!off);
            save();
        };
        dock.append(mk);
    }
    dock.append(dcopy);
    B.append(dock);
    // One label per chat plus "copied", all in one cell: the button keeps its width while the page scrolls.
    /* One chat: the label says how far the answers are (reader: with none it copied a list of «не отвечено» unannounced;
       all answered, nothing said «done»): none yet, some, all (the brand colour). */
    const answered = () => qs.filter((q) => has(st.p[q.dataset['k'] ?? ''])).length;
    labels(dcopy, [...(live.length > 1 ? live.map((c) => T.copyTo(name(c))) : [qs.length === 1 ? T.copyOne : T.copy, T.copyNone, T.copyAll(qs.length)]), T.done]);
    let cur = firstLive;
    const curAt = () => {
        if (live.length > 1)
            return live.indexOf(cur);
        const n = answered();
        return qs.length === 0 || (n > 0 && n < qs.length) ? 0 : n === 0 ? 1 : 2;
    };
    const inView = () => {
        cur = live.filter((c) => c.getBoundingClientRect().top < innerHeight * 0.5).pop() ?? firstLive;
        if (!flashTimers.has(dcopy))
            say(dcopy, curAt());
    };
    dcopy.onclick = () => { void copyText(textFor(cur), () => { flash(dcopy, dcopy.children.length - 1, curAt); }); };
    afterCount = (n) => {
        if (!flashTimers.has(dcopy))
            say(dcopy, curAt());
        dcopy.classList.toggle('ak-ready', live.length === 1 && qs.length > 0 && n === qs.length);
        // Quiet until the first answer (reader, round 4: the brightest button said there was nothing to copy).
        dcopy.classList.toggle('ak-calm', qs.length > 0 && n === 0);
    };
    function count() {
        const n = qs.filter((q) => has(st.p[q.dataset['k'] ?? ''])).length;
        const state = msg.dataset['s'] ?? '';
        const warn = state === T.saved ? '' : state;
        // One question: the copy button already says whether it is answered (reader: «Отвечено 0 из 1» beside «4 из 4»).
        // Led by figure spaces (a tabular digit wide) up to the total's digits: «0 из 23» and «23 из 23» keep one width, and the
        // spare room sits on the outer side, not inside the words.
        const of = qs.length > 1 ? ' '.repeat(String(qs.length).length - String(n).length) + T.of(n, qs.length) : '';
        msg.textContent = [of, warn].filter((x) => x !== '').join(' · ');
        afterCount(n);
        allButtons.forEach((f) => { f(); });
    }
    let raf = 0;
    addEventListener('scroll', () => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(inView);
    }, { passive: true });
    inView();
    count();
    // One decision per screen: digits pick in the question in view, arrows move to the next or previous question.
    const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    let aim = null;
    addEventListener('scrollend', () => { aim = null; });
    D.addEventListener('keydown', (e) => {
        if (qs.length === 0 || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof Element && e.target.closest('textarea,input,select,[contenteditable]') !== null))
            return;
        const now = (/^Arrow(Right|Left)$/u.test(e.key) ? aim : null) ?? qs.filter((q) => q.getBoundingClientRect().top < innerHeight * 0.4).pop() ?? qs[0];
        if (now === undefined)
            return;
        if (/^[1-9]$/u.test(e.key)) {
            const opts = optsOf.get(now) ?? [];
            const ordered = opts.some((x) => has(x.dataset['ko'])) ? [...opts].sort((a, b) => Number(a.dataset['ko'] ?? 99) - Number(b.dataset['ko'] ?? 99)) : opts;
            const o = ordered[Number(e.key) - 1];
            if (o !== undefined) {
                e.preventDefault();
                o.click();
                return;
            }
        }
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            const nx = qs[qs.indexOf(now) + (e.key === 'ArrowRight' ? 1 : -1)];
            if (nx !== undefined) {
                e.preventDefault();
                // Leaving the block ends its pin mode, as a click on the pager does (red team, round 4).
                if (pinning !== null)
                    D.querySelector('.ak-pinon')?.click();
                aim = smooth ? nx : null;
                nx.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
            }
        }
    });
    /* An overlay (a shot or a frame opened large) is a real modal (red team: the page behind scrolled and took keys): the
       rest of the page is inert, the page does not scroll, Tab and every key but Esc stay inside; Esc or a click closes it
       and gives focus back with the page where it was (owner, 2026-12-03: focus on a picture taller than the window
       scrolled the page on close). */
    const modal = (z, label = '') => {
        const back = D.activeElement instanceof HTMLElement ? D.activeElement : null;
        const [sx, sy] = [scrollX, scrollY];
        const html = D.documentElement;
        const overflow = html.style.overflow;
        const frozen = [];
        const freeze = (host) => {
            for (const c of host.children) {
                if (!(c instanceof HTMLElement) || c === z || c.tagName === 'SCRIPT')
                    continue;
                if (c.contains(z))
                    freeze(c);
                else if (!c.inert) {
                    c.inert = true;
                    frozen.push(c);
                }
            }
        };
        freeze(B);
        html.style.overflow = 'hidden';
        z.setAttribute('role', 'dialog');
        z.setAttribute('aria-modal', 'true');
        z.setAttribute('aria-label', label === '' ? T.zoom : `${T.zoom}: ${label}`);
        z.tabIndex = -1;
        // A visible way out, top right (red team, round 4: only Esc or a click, nothing said so).
        const x = el('button', 'ak-zx', '×');
        x.type = 'button';
        x.title = `${T.close} (Esc)`;
        x.setAttribute('aria-label', T.close);
        z.append(x);
        /* The page behind is inert and its key handlers never see a key: Esc closes; a key aimed inside the overlay (its
           layout switch, its swipe line) reaches it there and stops at the overlay. */
        const keys = (e) => {
            if (e.key === 'Escape') {
                e.stopImmediatePropagation();
                close();
                return;
            }
            if (!(e.target instanceof Node && z.contains(e.target)))
                e.stopImmediatePropagation();
        };
        z.addEventListener('keydown', (e) => { e.stopPropagation(); });
        const close = () => {
            z.remove();
            frozen.forEach((c) => { c.inert = false; });
            html.style.overflow = overflow;
            D.removeEventListener('keydown', keys, true);
            back?.focus({ preventScroll: true });
            scrollTo(sx, sy);
        };
        D.addEventListener('keydown', keys, true);
        z.addEventListener('click', close);
        z.focus();
    };
    window.akModal = modal;
    // A click on a shot opens it at its own pixels (one to one screen pixel) with its marks (drawn in percent of the
    // picture, so they stay on their spot); a click or Escape closes it.
    D.addEventListener('click', (e) => {
        const f = closestEl(e.target, '.ak-frame');
        const shot = f?.querySelector('img');
        if (f === null || shot === null || shot === undefined || pinning !== null || closestEl(e.target, '.dv-pane') !== null)
            return;
        e.stopPropagation();
        const big = f.cloneNode(true);
        if (!(big instanceof HTMLElement))
            return;
        const z = el('div', 'ak-zoom');
        big.className = 'ak-zoom-f';
        big.style.width = shot.naturalWidth > 0 ? `${shot.naturalWidth / devicePixelRatio}px` : `${f.getBoundingClientRect().width}px`;
        z.append(big);
        B.append(z);
        modal(z);
    }, true);
    D.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            D.querySelectorAll('.ak-manual').forEach((z) => { z.remove(); });
            if (pinning !== null)
                D.querySelector('.ak-pinon')?.click();
        }
    });
})();
