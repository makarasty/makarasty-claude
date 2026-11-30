"use strict";
// The answer runtime of every page a chat hands the owner (report.mjs pages, LifeLines mockup choice pages).
// It runs in the browser, inlined into the page, so it is a plain script: no imports, no exports. The build
// (tools/src/skills/tsconfig.page.json) compiles this file to ask.js beside report.mjs, which reads and inlines that.
// Markup: .ak-chat[data-chat] blocks hold .ak-q[data-q] questions; a question holds .ak-opt[data-v] options, or carries
// data-options="A|B|C" and gets plain ones. A question outside every .ak-chat belongs to body[data-chat], and its notes and
// copy button go to [data-ak-end] or the end of the page. Picks, comments, marked spots and notes autosave per page; the
// copied text starts with the chat name. A question with a before and an after shot shows them as one swipe frame.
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
        c: 'Комментарий', cph: 'Что поправить, что добавить (необязательно)', notes: 'Общие заметки для этого чата', nph: 'Всё, что не про один вопрос',
        pnotes: 'Замечания к этой странице', copy: 'Скопировать ответы', copyTo: (c) => `Скопировать ответы для «${c}»`, done: 'Скопировано: вставь в чат', none: 'не отвечено',
        of: (a, b) => `Отвечено ${a} из ${b}`, saved: 'сохранено', unsaved: 'не сохраняется: скопируй ответы до закрытия', name: 'Скопировать название',
        named: 'Название скопировано', mk: (on) => `Рамки: ${on ? 'вкл' : 'выкл'}`, head: (c, p, a) => `Чат «${c}»${a === '' ? '' : ` (аккаунт ${a})`}: мои ответы со страницы «${p}»`, acct: 'аккаунт',
        cm: 'комментарий', gn: 'Общие заметки', from: 'Страницу сделал чат', un: 'не доказано', all: 'Взять все рекомендованные', manual: 'Скопировать не вышло: выдели текст (Ctrl+A, Ctrl+C) и вставь в чат', close: 'Закрыть',
        pin: 'Отметить место на картинке', pinOn: 'Нажми на картинку: туда встанет точка', pinOff: 'Отмена', pinPh: 'Что здесь не так',
        pinLine: (i, cap, x, y, t) => `   точка ${i} на «${cap}» (${x} % слева, ${y} % сверху): ${t}`, pinItem: (i, cap) => `Точка ${i} на «${cap}»`, rm: (i) => `Убрать точку ${i}`,
        pg: 'Точки на картинках страницы', step: (n, total) => `Решение ${n} из ${total} · клавиши 1–9 выбирают, → следующее`, swipe: 'Шторка: двигай, чтобы сравнить', swipeCap: 'шторка', was: 'как было', will: 'как станет',
    };
    const enWords = {
        c: 'Comment', cph: 'What to fix or add (optional)', notes: 'General notes for this chat', nph: 'Anything not about one question',
        pnotes: 'Notes on this page', copy: 'Copy answers', copyTo: (c) => `Copy answers for "${c}"`, done: 'Copied: paste it into the chat', none: 'no answer',
        of: (a, b) => `Answered ${a} of ${b}`, saved: 'saved', unsaved: 'not saved: copy the answers before closing', name: 'Copy name',
        named: 'Name copied', mk: (on) => `Marks: ${on ? 'on' : 'off'}`, head: (c, p, a) => `Chat "${c}"${a === '' ? '' : ` (account ${a})`}: my answers from the page "${p}"`, acct: 'account',
        cm: 'comment', gn: 'General notes', from: 'Page made by the chat', un: 'not proven', all: 'Take all recommended', manual: 'Copy failed: select the text (Ctrl+A, Ctrl+C) and paste it into the chat', close: 'Close',
        pin: 'Mark a spot on a picture', pinOn: 'Click a picture to drop a point', pinOff: 'Cancel', pinPh: 'What is wrong here',
        pinLine: (i, cap, x, y, t) => `   point ${i} on "${cap}" (${x} % from left, ${y} % from top): ${t}`, pinItem: (i, cap) => `Point ${i} on "${cap}"`, rm: (i) => `Remove point ${i}`,
        pg: 'Points on the page pictures', step: (n, total) => `Decision ${n} of ${total} · keys 1–9 pick, → next`, swipe: 'Swipe: drag to compare', swipeCap: 'swipe', was: 'before', will: 'after',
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
    const save = () => {
        try {
            localStorage.setItem(KEY, JSON.stringify(st));
            msg.dataset['s'] = T.saved;
        }
        catch {
            msg.dataset['s'] = T.unsaved;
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
    const flashTimers = new WeakMap();
    const flash = (b, t) => {
        b.dataset['label'] ??= b.textContent ?? '';
        b.textContent = t;
        clearTimeout(flashTimers.get(b));
        flashTimers.set(b, setTimeout(() => {
            b.textContent = b.dataset['label'] ?? '';
            delete b.dataset['label'];
        }, 2000));
    };
    const has = (s) => s !== undefined && s !== '';
    // A hand-written page (a mockup) gets the chat bar from body[data-chat] and its unproven lines marked, as report.mjs does at build.
    const bodyChat = B.dataset['chat'];
    if (has(bodyChat) && D.querySelector('.ak-chatbar') === null) {
        const bar = el('div', 'ak-chatbar');
        const nb = el('button', 'ak-name', T.name);
        nb.type = 'button';
        nb.dataset['akName'] = bodyChat;
        bar.append(T.from, ' ', el('b', '', `«${bodyChat}»`));
        const bodyAccount = B.dataset['account'];
        if (has(bodyAccount)) {
            const ac = el('span', 'ak-acct', `${T.acct} `);
            ac.append(el('b', '', bodyAccount));
            bar.append(ac);
        }
        bar.append(nb);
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
    D.querySelectorAll('[data-ak-name]').forEach((b) => {
        b.onclick = () => { void copyText(b.dataset['akName'] ?? '', () => { flash(b, T.named); }); };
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
    // What a question's buttons and its swipe hold, kept beside the element: its options and how to paint its pick.
    const optsOf = new Map();
    const painters = new Map();
    // Swipe: question shots "before, after", or one shot of now plus a shot per option (the right side follows the pick).
    const capOf = (fig) => fig?.querySelector('figcaption')?.textContent?.trim() ?? '';
    const layer = (fig, cls) => {
        const d = el('div', cls);
        const f = fig.querySelector('.ak-frame')?.cloneNode(true);
        if (f instanceof HTMLElement) {
            f.className = 'ak-sw-f';
            d.append(f);
        }
        return d;
    };
    const shotOf = (o) => (o === undefined ? null : o.querySelector('.ak-shot'));
    const buildSwipe = (q, opts) => {
        const wrap = q.querySelector(':scope > .ak-shots');
        const ctx = wrap === null ? [] : [...wrap.querySelectorAll('.ak-shot')].filter((f) => f.querySelector('.ak-frame') !== null);
        const [first, second] = ctx;
        if (wrap === null || first === undefined || (second === undefined && !opts.some((o) => shotOf(o) !== null)))
            return undefined;
        const box = el('div', 'ak-swipe');
        const range = el('input', 'ak-sw-range');
        const bar = el('div', 'ak-sw-bar');
        const tagA = el('span', 'ak-sw-tag ak-l');
        const tagB = el('span', 'ak-sw-tag ak-r');
        box.style.setProperty('--x', '50%');
        range.type = 'range';
        range.min = '0';
        range.max = '100';
        range.value = '50';
        range.setAttribute('aria-label', T.swipe);
        const setX = (x) => {
            box.style.setProperty('--x', `${x}%`);
            range.value = String(Math.round(x));
        };
        range.oninput = () => { setX(Number(range.value)); };
        let right = null;
        const show = () => {
            const k = q.dataset['k'] ?? '';
            const picked = opts.find((o) => o.dataset['v'] === st.p[k]);
            const rec = opts.find((o) => o.hasAttribute('data-rec'));
            // The right side names the option whose shot it shows: a picked option without a shot leaves the recommended one there.
            const srcOpt = second === undefined ? [picked, rec, ...opts].find((o) => shotOf(o) !== null) : undefined;
            const src = srcOpt === undefined ? second : shotOf(srcOpt);
            const lbl = srcOpt === undefined ? (capOf(second) || T.will) : (srcOpt.dataset['v'] ?? '');
            if (src === undefined || src === null)
                return;
            const nr = layer(src, 'ak-sw-b');
            if (right === null)
                box.prepend(nr);
            else
                right.replaceWith(nr);
            right = nr;
            tagB.textContent = `${lbl} →`;
            box.dataset['cap'] = `${T.swipeCap}: ${capOf(first) || T.was} / ${lbl}`;
        };
        box.append(layer(first, 'ak-sw-a'), bar, tagA, tagB);
        tagA.textContent = `← ${capOf(first) || T.was}`;
        show();
        box.addEventListener('pointerdown', (e) => {
            if (B.classList.contains('ak-pinning'))
                return;
            const move = (ev) => {
                const r = box.getBoundingClientRect();
                setX(Math.max(0, Math.min(100, ((ev.clientX - r.left) / r.width) * 100)));
            };
            move(e);
            const up = () => {
                removeEventListener('pointermove', move);
                removeEventListener('pointerup', up);
            };
            addEventListener('pointermove', move);
            addEventListener('pointerup', up);
        });
        wrap.before(box, range);
        wrap.classList.add('ak-hide');
        return show;
    };
    // Marked spots: a point on a picture plus what is wrong there, kept per question (or per page) and copied as text.
    let pinning = null;
    const framesOf = (scope) => (scope === 'page'
        ? [...D.querySelectorAll('.ak-pf')]
        : [...scope.querySelectorAll('.ak-frame, .ak-swipe')].filter((f) => f.closest('.ak-hide') === null));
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
                const f = frames[p.f];
                if (f !== undefined) {
                    const dot = el('span', 'ak-pin', String(i + 1));
                    dot.style.left = `${p.x}%`;
                    dot.style.top = `${p.y}%`;
                    f.append(dot);
                }
                const li = el('li');
                const x = el('button', 'ak-pin-x', '×');
                const ta = el('textarea');
                li.append(T.pinItem(i + 1, p.cap), ' ', x, ta);
                x.type = 'button';
                x.setAttribute('aria-label', T.rm(i + 1));
                x.onclick = () => {
                    mine.splice(i, 1);
                    if (mine.length === 0)
                        delete st.pins[k];
                    paintPins();
                    save();
                };
                ta.rows = 1;
                ta.placeholder = T.pinPh;
                ta.value = p.t;
                ta.oninput = () => {
                    p.t = ta.value;
                    save();
                };
                ol.append(li);
            });
        }
    };
    const clearPinHints = () => {
        D.querySelectorAll('.ak-pinhint').forEach((h) => { h.textContent = ''; });
        D.querySelectorAll('.ak-pinon').forEach((x) => {
            x.classList.remove('ak-pinon');
            x.textContent = T.pin;
        });
    };
    const pinButton = (scope, holder) => {
        if (framesOf(scope).length === 0)
            return;
        const b = el('button', 'ak-cbtn', T.pin);
        const hint = el('span', 'ak-msg');
        const ol = el('ol', 'ak-pins');
        b.type = 'button';
        b.onclick = () => {
            const on = pinning !== scope;
            clearPinHints();
            pinning = on ? scope : null;
            B.classList.toggle('ak-pinning', on);
            if (on) {
                hint.textContent = T.pinOn;
                b.textContent = T.pinOff;
                b.classList.add('ak-pinon');
            }
        };
        hint.classList.add('ak-pinhint');
        const row = el('div', 'ak-row');
        row.append(b, hint);
        holder.append(row, ol);
        lists.set(scope, ol);
    };
    D.addEventListener('click', (e) => {
        if (pinning === null)
            return;
        const f = closestEl(e.target, '.ak-frame, .ak-swipe, .ak-pf');
        if (f === null || !framesOf(pinning).includes(f))
            return;
        // Immediate: the zoom listener on the same document must not open the picture under the new point.
        e.preventDefault();
        e.stopImmediatePropagation();
        const r = f.getBoundingClientRect();
        const k = scopeKey(pinning);
        const list = st.pins[k] ?? [];
        st.pins[k] = list;
        list.push({ f: framesOf(pinning).indexOf(f), cap: frameCap(f), x: Math.round(((e.clientX - r.left) / r.width) * 100), y: Math.round(((e.clientY - r.top) / r.height) * 100), t: '' });
        const scope = pinning;
        pinning = null;
        B.classList.remove('ak-pinning');
        clearPinHints();
        paintPins();
        save();
        [...(lists.get(scope)?.querySelectorAll('textarea') ?? [])].pop()?.focus();
    }, true);
    const pinLines = (k) => (st.pins[k] ?? []).map((p, i) => T.pinLine(i + 1, p.cap, p.x, p.y, p.t.trim() || '—'));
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
        const swipe = buildSwipe(q, opts);
        const paint = () => {
            opts.forEach((o) => { o.setAttribute('aria-checked', String(st.p[k] === o.dataset['v'])); });
            q.classList.toggle('ak-done', has(st.p[k]));
            swipe?.();
        };
        opts.forEach((o) => {
            o.setAttribute('role', 'radio');
            o.tabIndex = 0;
            const pick = (e) => {
                if (closestEl(e.target, 'a,.ak-frame,textarea') !== null)
                    return;
                st.p[k] = st.p[k] === o.dataset['v'] ? '' : (o.dataset['v'] ?? '');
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
        q.querySelector('.ak-opts')?.setAttribute('role', 'radiogroup');
        painters.set(q, paint);
        paint();
        const cb = el('button', 'ak-cbtn', T.c);
        const ta = el('textarea');
        cb.type = 'button';
        ta.rows = 2;
        ta.placeholder = T.cph;
        ta.value = st.c[k] ?? '';
        ta.hidden = ta.value === '';
        cb.onclick = () => {
            ta.hidden = false;
            ta.focus();
        };
        ta.oninput = () => {
            st.c[k] = ta.value;
            save();
        };
        const row = el('div', 'ak-row');
        row.append(cb);
        q.append(row, ta);
        pinButton(q, q);
    }
    const textFor = (c) => {
        const mine = qs.filter((q) => chatOf(q) === c);
        const lines = [T.head(name(c), pageName(), acctOf(c))];
        mine.forEach((q) => {
            const n = q.dataset['n'] ?? '';
            const k = q.dataset['k'] ?? '';
            lines.push(`${n}. ${q.dataset['q'] ?? ''} — ${(st.p[k] ?? '') || T.none}`);
            const comment = (st.c[k] ?? '').trim();
            if (comment !== '')
                lines.push(`   ${T.cm}: ${comment}`);
            lines.push(...pinLines(k));
        });
        if (c === pageChat && (st.pins['page']?.length ?? 0) > 0)
            lines.push(`${T.pg}:`, ...pinLines('page'));
        const notes = (st.n[name(c)] ?? '').trim();
        if (notes !== '')
            lines.push(`${T.gn}: ${notes}`);
        return lines.join('\n');
    };
    chats.forEach((c, i) => {
        const mine = qs.filter((q) => chatOf(q) === c);
        if (mine.length === 0 && !c.classList.contains('ak-page'))
            return;
        const recs = mine.filter((q) => q.querySelector('.ak-opt[data-rec]') !== null);
        const head = c.querySelector('.ak-chat-h');
        if (head !== null && recs.length > 1) {
            const all = el('button', 'ak-btn ak-sec ak-all', T.all);
            all.type = 'button';
            all.onclick = () => {
                recs.forEach((q) => {
                    const k = q.dataset['k'] ?? '';
                    if (!has(st.p[k]))
                        st.p[k] = q.querySelector('.ak-opt[data-rec]')?.dataset['v'] ?? '';
                    painters.get(q)?.();
                });
                save();
            };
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
        if (c === pageChat)
            pinButton('page', end);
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
        const set = (on) => {
            B.classList.toggle('ak-nomk', !on);
            mk.textContent = T.mk(on);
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
    let cur = firstLive;
    const inView = () => {
        cur = live.filter((c) => c.getBoundingClientRect().top < innerHeight * 0.5).pop() ?? firstLive;
        const t = live.length > 1 ? T.copyTo(name(cur)) : T.copy;
        if (has(dcopy.dataset['label']))
            dcopy.dataset['label'] = t;
        else
            dcopy.textContent = t;
    };
    dcopy.onclick = () => { void copyText(textFor(cur), () => { flash(dcopy, T.done); }); };
    function count() {
        const answered = qs.filter((q) => has(st.p[q.dataset['k'] ?? ''])).length;
        const state = msg.dataset['s'] ?? '';
        msg.textContent = `${qs.length > 0 ? T.of(answered, qs.length) : ''}${state === '' ? '' : `${qs.length > 0 ? ' · ' : ''}${state}`}`;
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
    D.addEventListener('keydown', (e) => {
        if (qs.length === 0 || e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof Element && e.target.closest('textarea,input,select,[contenteditable]') !== null))
            return;
        const now = qs.filter((q) => q.getBoundingClientRect().top < innerHeight * 0.4).pop() ?? qs[0];
        if (now === undefined)
            return;
        if (/^[1-9]$/u.test(e.key)) {
            const o = optsOf.get(now)?.[Number(e.key) - 1];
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
                nx.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
            }
        }
    });
    // A click on a shot opens it whole; a click or Escape closes it.
    D.addEventListener('click', (e) => {
        const f = closestEl(e.target, '.ak-frame');
        if (f === null || pinning !== null)
            return;
        e.stopPropagation();
        const z = el('div', 'ak-zoom');
        const img = el('img');
        const shot = f.querySelector('img');
        if (shot !== null) {
            img.src = shot.src;
            img.alt = shot.alt;
        }
        z.append(img);
        z.onclick = () => { z.remove(); };
        B.append(z);
    }, true);
    D.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            D.querySelectorAll('.ak-zoom,.ak-manual').forEach((z) => { z.remove(); });
            if (pinning !== null)
                D.querySelector('.ak-pinon')?.click();
        }
    });
})();
