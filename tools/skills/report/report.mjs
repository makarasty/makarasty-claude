#!/usr/bin/env node
var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
// Turns an explanation written in Markdown into one self-contained, readable HTML page (an article, not a dashboard).
// Usage: node report.mjs <explain.md> <out.html>
// Supported: # to ####, paragraphs, - * and 1. lists (nested by indent), > note boxes, ``` or ~~~ code (copy button),
// ```flow, ```bars and ```svg pictures, ![caption](image.png) on its own line (embedded), | tables |, **bold**, *italic*,
// `code`, [text](url), ---. An ERROR writes no file. Whether the page explains anything is judged by the blind reader
// in SKILL.md, not here. After changing a check: node selftest.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, realpathSync } from 'node:fs';
import { dirname, resolve, extname, basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const at = (a, i) => a[i] ?? '';
const grp = (m, i) => m[i] ?? '';
const words = (s) => s.split(/\s+/u).filter((w) => /\p{L}/u.test(w)).length;
// A decoder that throws on a stray "%" leaves the text as written.
const tryDecode = (decode, s) => {
    try {
        return decode(s);
    }
    catch {
        return s;
    }
};
// The placeholder of a code span: a NUL the text cannot hold.
const NUL = String.fromCharCode(0);
const PLACEHOLDER = new RegExp(`${NUL}(\\d+)${NUL}`, 'gu');
// A path may hold spaces and one level of parentheses ("a (1).png"); a trailing "title" is dropped.
const IMG = /!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+?)(?:\s+"[^"]*")?\)/gu;
const SURE = /^(высокая|средняя|низкая|вкус|high|medium|low|taste)(?!\p{L})[\s:—–-]*(.*)$/iu;
const LEVEL = { высокая: 'hi', high: 'hi', средняя: 'mid', medium: 'mid', низкая: 'lo', low: 'lo', вкус: 'taste', taste: 'taste' };
const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)/u;
const MARK = /^(\s*)([-*+]|\d{1,3}[.)]) (.*)$/u;
const PROOF = /^##\s+(чем проверено|как доказано|как проверено|how it was checked|how it was proven)(?!\p{L})/iu;
const UN = /не доказано|не проверено|не подтверждено|not proven|not checked|unverified/iu;
// Common live-key shapes, code included; a report is read by others and kept on the Desktop.
const SECRET = /\b(?:sk-(?:ant-)?[A-Za-z0-9_-]{20,}|[sr]k_live_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|\d{8,10}:AA[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b[a-z][a-z0-9+]*:\/\/[^\s:/@]+:(?!\*+@)[^\s@/]{3,}@|\bBearer\s+[A-Za-z0-9._~+/-]{20,}|\b(?:password|passwd|pwd)\s*[=:]\s*['"]?(?=[^\s'"]*[\d!@#$%^&_])[\x21-\x7e]{6,}/iu;
const plural = (n, one, few, many) => {
    let form = many;
    if (n % 10 === 1 && n % 100 !== 11)
        form = one;
    else if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14))
        form = few;
    return `${n} ${form}`;
};
const UI_RU = {
    lang: 'ru', copy: 'Копировать', done: 'Скопировано', sel: 'Выделено, нажми Ctrl+C', from: 'Страницу сделал чат', to: 'Ответ — в чат', name: 'Скопировать название', acct: 'аккаунт',
    rec: 'рекомендую', sure: 'Уверенность:', taste: 'Дело вкуса, решаешь ты', proof: 'Чем проверено и как доказано', un: 'не доказано', none: 'От тебя ничего не нужно: вопросов на этой странице нет.',
    sum: (q, c) => `<b>Нужно от тебя: ${plural(q, 'ответ', 'ответа', 'ответов')}${c > 1 ? ` в ${c} чат${c % 10 === 1 && c % 100 !== 11 ? 'е' : 'ах'}` : ''}.</b> Нажми вариант в каждой карточке; выбор сохраняется сам. ${c > 1 ? 'У каждого чата своя кнопка «Скопировать ответы» в конце его блока: вставь текст в этот чат, он продолжит работу сам.' : 'Затем «Скопировать ответы» в конце блока: вставь текст в этот чат, он продолжит работу сам.'}`,
    proofSum: (a, b) => `Доказано: ${a}. Не доказано: ${b}.`,
};
const UI_EN = {
    lang: 'en', copy: 'Copy', done: 'Copied', sel: 'Selected, press Ctrl+C', from: 'Page made by the chat', to: 'Answers go to the chat', name: 'Copy name', acct: 'account',
    rec: 'recommended', sure: 'Confidence:', taste: 'A taste call, yours to make', proof: 'How it was checked and proven', un: 'not proven', none: 'Nothing needed from you: this page asks no questions.',
    sum: (q, c) => `<b>Needed from you: ${q} answer${q === 1 ? '' : 's'}${c > 1 ? ` for ${c} chats` : ''}.</b> Press an option on each card; picks save themselves. ${c > 1 ? 'Each chat has its own "Copy answers" at the end of its block: paste the text into that chat and it carries on.' : 'Then "Copy answers" at the end of the block: paste the text into that chat and it carries on.'}`,
    proofSum: (a, b) => `Proven: ${a}. Not proven: ${b}.`,
};
const esc = (s) => s.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
// Split on a separator outside parentheses and backticks, so "(bad: a -> b)" and `a | b` stay whole.
const splitOutside = (s, sep, parens = true) => {
    const out = [];
    let depth = 0;
    let code = false;
    let cur = '';
    for (let i = 0; i < s.length; i++) {
        const c = s.charAt(i);
        if (c === '`')
            code = !code;
        else if (parens && !code && c === '(')
            depth++;
        else if (parens && !code && c === ')')
            depth = Math.max(0, depth - 1);
        if (!code && depth === 0 && s.startsWith(sep, i) && s.charAt(i - 1) !== '\\') {
            out.push(cur);
            cur = '';
            i += sep.length - 1;
            continue;
        }
        cur += c;
    }
    out.push(cur);
    return out;
};
const caption = (lines) => lines.find((l) => /^=\s/u.test(l.trim()));
// A rounded rectangle path, the corner radius never past half a side.
const rr = (a, b, c, d, radius) => {
    const r = Math.max(0, Math.min(radius, (c - a) / 2, (d - b) / 2));
    return `M${a + r} ${b}H${c - r}Q${c} ${b} ${c} ${b + r}V${d - r}Q${c} ${d} ${c - r} ${d}H${a + r}Q${a} ${d} ${a} ${d - r}V${b + r}Q${a} ${b} ${a + r} ${b}Z`;
};
const tip = (cx, cy, ex, ey, len) => {
    const t = Math.atan2(ey - cy, ex - cx);
    return `M${ex - len * Math.cos(t - 0.5)} ${ey - len * Math.sin(t - 0.5)}L${ex} ${ey}L${ex - len * Math.cos(t + 0.5)} ${ey - len * Math.sin(t + 0.5)}`;
};
const r1 = (v) => Math.round(v * 10) / 10;
const pct = (v, total) => `${((v / total) * 100).toFixed(2)}%`;
const corners = (m) => [m.n[0] ?? 0, m.n[1] ?? 0, m.n[2] ?? 0, m.n[3] ?? 0];
// The length of the whitespace a line starts with.
const lead = (s) => /^\s*/u.exec(s)?.[0].length ?? 0;
// chat: the sidebar title of the chat that made the page; account: its Desktop account; accountOf(title): the account of
// another chat a block names, '' when unknown (several devices can feed one machine, so the owner needs both to paste).
export function build(md, baseDir = '.', options = {}) {
    const chat = options.chat ?? '';
    const account = options.account ?? '';
    const accountOf = options.accountOf ?? (() => '');
    const errors = [];
    const notes = [];
    const asks = [];
    let qn = 0;
    let askWords = 0;
    const lines = md.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').split('\n');
    // Checks look at the prose only: code may legitimately hold "# comment", {{ x }}, TODO or <style>.
    const inFence = lines.map(() => false);
    let open = null;
    for (let i = 0; i < lines.length; i++) {
        const m = FENCE.exec(at(lines, i));
        if (open !== null) {
            inFence[i] = true;
            if (m !== null && grp(m, 2).charAt(0) === open.charAt(0) && grp(m, 2).length >= open.length && grp(m, 3) === '')
                open = null;
        }
        else if (m !== null) {
            inFence[i] = true;
            open = grp(m, 2);
        }
    }
    const outside = (i) => inFence[i] !== true;
    const prose = lines.filter((_l, i) => outside(i)).join('\n').replace(/`[^`]*`/gu, '');
    // The page speaks the text's language: Russian when Cyrillic letters outnumber Latin ones.
    const cyr = (prose.match(/\p{Script=Cyrillic}/gu) ?? []).length;
    const lat = (prose.match(/[A-Za-z]/gu) ?? []).length;
    const ui = cyr >= lat ? UI_RU : UI_EN;
    // Code spans become placeholders first, so bold and links may wrap them and nothing inside them is touched.
    const inline = (s) => {
        const codes = [];
        let t = esc(s.replace(/`([^`]+)`/gu, (_m, c) => `${NUL}${codes.push(c) - 1}${NUL}`));
        t = t.replace(/&lt;br\s*\/?&gt;/giu, '<br>').replace(/\*\*(.+?)\*\*/gu, '<strong>$1</strong>')
            .replace(/(^|[\s(«])\*(?=\S)([^*]*?\S)\*(?=[\s).,;:!?»]|$)/gu, '$1<em>$2</em>')
            .replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/gu, (m, txt, u) => (/^(https?:|file:|mailto:)/iu.test(u) ? `<a href="${u}">${txt}</a>` : m));
        return t.replace(PLACEHOLDER, (_m, n) => `<code>${esc(codes[Number(n)] ?? '')}</code>`);
    };
    const svgSafe = (svg) => {
        if (!/^\s*<svg[\s>]/iu.test(svg) || !/<\/svg>\s*$/iu.test(svg)) {
            errors.push('an ```svg block must start with <svg and end with </svg>');
            return '';
        }
        if (/<(script|style|foreignObject|iframe|object|embed)|[\s/"']on\w+\s*=|javascript:|&#|&(?!(?:amp|lt|gt|quot);)[a-z]+;|(?:href|src)\s*=\s*(?!["']?#)/iu.test(svg)) {
            errors.push('an svg picture holds a script, a style, an event handler, an encoded character or an outside link: draw it with shapes and text only');
            return '';
        }
        if (!/<svg[^>]*\sviewBox=/iu.test(svg)) {
            errors.push('an svg picture needs a viewBox, or it will not shrink to a phone');
            return '';
        }
        return svg.trim();
    };
    const image = (alt, path) => {
        const fig = (src) => `<figure><img src="${src}" alt="${esc(alt)}">${alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`}</figure>`;
        if (/^https?:\/\//iu.test(path))
            return fig(esc(path));
        const file = resolve(baseDir, path);
        const mime = MIME[extname(file).toLowerCase()];
        if (mime === undefined) {
            errors.push(`image "${path}": use png, jpg, gif, webp or svg`);
            return '';
        }
        if (!existsSync(file)) {
            errors.push(`image "${path}" not found (paths are relative to the .md file)`);
            return '';
        }
        return fig(`data:${mime};base64,${readFileSync(file).toString('base64')}`);
    };
    // A shot inside a question: ![caption](a.png#box=x1,y1,x2,y2:label;…&dim=x1,y1,x2,y2:16 px;…) in image pixels of a PNG
    // (its size is in the header). box frames a changed spot, the first one gets the arrow; dim is a ruler with its size
    // written on it (vertical when x1=x2, horizontal when y1=y2), with dashed level lines back to the first box.
    const marksOf = (path, frag) => {
        const out = { box: [], dim: [] };
        for (const part of frag.split('&').filter(Boolean)) {
            const eq = part.indexOf('=');
            const key = part.slice(0, eq);
            const val = part.slice(eq + 1);
            if (key !== 'box' && key !== 'dim') {
                errors.push(`shot "${path}": unknown mark "${part.slice(0, 20)}", write #box=…&dim=…`);
                continue;
            }
            for (const it of val.split(';').filter((x) => x.trim() !== '')) {
                const c = it.indexOf(':');
                const t = c < 0 ? '' : tryDecode(decodeURIComponent, it.slice(c + 1).trim());
                out[key].push({ n: (c < 0 ? it : it.slice(0, c)).split(',').map(Number), t });
            }
        }
        return out;
    };
    // The overlay of a shot: SVG boxes, one curved arrow onto the first box, the rulers, and their text labels.
    const overlay = (boxes, dims, w, h) => {
        // Geometry is in image pixels; s keeps the arrow and ticks the same on screen for a 2x shot.
        const s = Math.max(1, w / 1000);
        const two = (p) => `<path class="h" d="${p}"/><path d="${p}"/>`;
        let svg = '';
        let labs = '';
        for (const box of boxes) {
            const [a, b, c, d] = corners(box);
            svg += two(rr(a, b, c, d, 8 * s));
            if (box.t !== '')
                labs += `<span class="ak-lab ak-lab-box" style="left:${pct(a, w)};top:${pct(b, h)}">${inline(box.t)}</span>`;
        }
        const first = boxes[0];
        if (first !== undefined) {
            // One curved arrow onto the first box, from above it, or from below when there is no room above.
            const [a, b, c, d] = corners(first);
            const ex = r1(c - Math.min(80 * s, (c - a) / 2));
            const up = b - 62 * s < 0;
            const ey = r1(up ? Math.min(h, d + 4 * s) : b - 4 * s);
            const sy = r1(up ? Math.min(h - 2, d + 62 * s) : b - 62 * s);
            const sx = r1(ex + 120 * s <= w - 4 ? ex + 120 * s : Math.max(4, ex - 120 * s));
            svg += two(`M${sx} ${sy}Q${ex} ${sy} ${ex} ${ey}${tip(ex, sy, ex, ey, 17 * s)}`);
        }
        const bx = first === undefined ? undefined : corners(first);
        for (const dim of dims) {
            const [a, b, c, d] = corners(dim);
            const v = a === c;
            const tick = 6 * s;
            if (bx !== undefined) {
                let level;
                if (v)
                    level = a > bx[0] ? `M${bx[0]} ${b}H${a}M${bx[0]} ${d}H${a}` : `M${a} ${b}H${bx[2]}M${a} ${d}H${bx[2]}`;
                else
                    level = b > bx[1] ? `M${a} ${bx[1]}V${b}M${c} ${bx[1]}V${d}` : `M${a} ${b}V${bx[3]}M${c} ${d}V${bx[3]}`;
                svg += `<path class="lv" d="${level}"/>`;
            }
            svg += two(v ? `M${a} ${b}V${d}M${a - tick} ${b}H${a + tick}M${a - tick} ${d}H${a + tick}` : `M${a} ${b}H${c}M${a} ${b - tick}V${b + tick}M${c} ${d - tick}V${d + tick}`);
            labs += `<span class="ak-lab ${v ? 'ak-lab-v' : 'ak-lab-h'}" style="left:${pct(v ? a : (a + c) / 2, w)};top:${pct(v ? (b + d) / 2 : b, h)}">${inline(dim.t)}</span>`;
        }
        return `<div class="ak-mk"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${svg}</svg>${labs}</div>`;
    };
    const shot = (alt, ref) => {
        const parts = ref.split('#');
        const path = at(parts, 0);
        const { box: boxes, dim: dims } = marksOf(path, parts.slice(1).join('#'));
        const rel = tryDecode(decodeURI, path.trim());
        const file = resolve(baseDir, rel);
        const mime = MIME[extname(file).toLowerCase()];
        if (mime === undefined || !existsSync(file)) {
            errors.push(`shot "${path}": ${mime === undefined ? 'use png, jpg, gif, webp or svg' : 'not found (paths are relative to the .md file)'}`);
            return '';
        }
        const buf = readFileSync(file);
        let mk = '';
        if (boxes.length > 0 || dims.length > 0) {
            if (mime !== 'image/png' || buf.length < 24) {
                errors.push(`shot "${path}": a #box or #dim mark needs a PNG`);
                return '';
            }
            const w = buf.readUInt32BE(16);
            const h = buf.readUInt32BE(20);
            const inside = (m) => m.n.length === 4 && m.n.every((v) => Number.isFinite(v) && v >= 0) && corners(m)[2] <= w && corners(m)[3] <= h;
            if (boxes.some((b) => !inside(b) || corners(b)[0] >= corners(b)[2] || corners(b)[1] >= corners(b)[3])) {
                errors.push(`shot "${path}": #box=x1,y1,x2,y2 in pixels inside ${w}x${h}`);
                return '';
            }
            if (dims.some((x) => !inside(x) || (corners(x)[0] === corners(x)[2]) === (corners(x)[1] === corners(x)[3]))) {
                errors.push(`shot "${path}": #dim=x1,y1,x2,y2 inside ${w}x${h}, either x1=x2 (vertical) or y1=y2 (horizontal)`);
                return '';
            }
            if (dims.some((x) => x.t === '')) {
                errors.push(`shot "${path}": a #dim ruler says its size after a colon, e.g. dim=432,154,432,170:16 px`);
                return '';
            }
            mk = overlay(boxes, dims, w, h);
        }
        return `<figure class="ak-shot">${alt === '' ? '' : `<figcaption>${inline(alt)}</figcaption>`}<div class="ak-frame"><img src="data:${mime};base64,${buf.toString('base64')}" alt="${esc(alt)}">${mk}</div></figure>`;
    };
    const shots = (list) => (list.length > 0 ? `<div class="ak-shots">${list.map(([a, p]) => shot(a, p)).join('')}</div>` : '');
    // The options of one question block: "* label | what changes | level: why" or "- label ...", the * marks the recommended one.
    const optionOf = (m) => {
        const f = splitOutside(grp(m, 2), '|', false).map((s) => s.trim().replace(/\\\|/gu, '|'));
        if (f.length > 3)
            errors.push(`option "${f[0]}": write "label | what changes | level: why", a | inside text goes in \`code\``);
        const third = f[2] ?? '';
        const s = third === '' ? null : SURE.exec(third);
        if (third !== '' && s === null)
            errors.push(`option "${f[0]}": the third part says how sure: высокая / средняя / низкая (вкус when it is a taste call; high / medium / low / taste), then why`);
        const word = s === null ? '' : grp(s, 1).toLowerCase();
        return { rec: grp(m, 1) === '*', label: at(f, 0), what: f[1] ?? '', sure: s === null ? null : { lv: LEVEL[word] ?? '', word, why: grp(s, 2) }, extra: [], shots: [] };
    };
    // The lines of an ask block, sorted into the intro, questions, their context, shots and options.
    const questionsOf = (blockLines) => {
        const intro = [];
        const qs = [];
        let q = null;
        let o = null;
        for (const raw of blockLines) {
            if (raw.trim() === '')
                continue;
            const ind = /^\s/u.test(raw);
            const l = raw.trim();
            if (!ind && l.startsWith('? ')) {
                q = { text: l.slice(2).trim(), ctx: [], shots: [], opts: [] };
                qs.push(q);
                o = null;
                continue;
            }
            if (q === null) {
                intro.push(l);
                continue;
            }
            const m = ind ? null : /^([*-])\s+(.+)$/u.exec(l);
            if (m !== null) {
                o = optionOf(m);
                q.opts.push(o);
                continue;
            }
            const imgs = [...l.matchAll(IMG)].map((x) => [x[1] ?? '', x[2] ?? '']);
            const rest = l.replace(IMG, '').trim();
            if (ind && o !== null) {
                o.shots.push(...imgs);
                if (rest !== '')
                    o.extra.push(rest);
                continue;
            }
            if (o === null) {
                q.shots.push(...imgs);
                if (rest !== '')
                    q.ctx.push(rest);
                continue;
            }
            errors.push(`question "${q.text}": the line "${l}" comes after its options; indent it under an option or start a new "? " question`);
        }
        return { intro, qs };
    };
    const optionCard = (y) => {
        const recTag = y.rec ? `<span class="ak-rec">${ui.rec}</span>` : '';
        const what = y.what === '' ? '' : `<p>${inline(y.what)}</p>`;
        const extra = y.extra.map((e) => `<p>${inline(e)}</p>`).join('');
        let sure = '';
        if (y.sure !== null) {
            const why = y.sure.why === '' ? '' : `${y.sure.why.startsWith('(') ? ' ' : ': '}${inline(y.sure.why)}`;
            sure = `<p class="ak-sure ${y.sure.lv}"><span>${y.sure.lv === 'taste' ? ui.taste : `${ui.sure} ${esc(y.sure.word)}`}</span>${why}</p>`;
        }
        return `<div class="ak-opt" data-v="${esc(y.label)}"${y.rec ? ' data-rec' : ''}><div class="ak-opt-h"><b>${inline(y.label)}</b>${recTag}</div>${what}${extra}${sure}${shots(y.shots)}</div>`;
    };
    // ```ask <chat name as in the sidebar>: the chat's questions as cards. Lines before the first "? " are the block's intro;
    // "? question", then context lines and its shots; "* label | what changes | level: why" (the * marks the recommended one)
    // or "- label | what changes | level: why"; lines indented under an option add text or shots to it.
    const ask = (info, blockLines) => {
        const [named = '', acctNamed = ''] = splitOutside(info, '|', false).map((s) => s.trim());
        const to = named === '' ? chat : named;
        const acct = [acctNamed, to === chat ? account : accountOf(to)].find((x) => x !== '') ?? '';
        if (to === '')
            errors.push('an ```ask block needs the chat its answers go to: ```ask <title as in the sidebar>, or pass --chat');
        askWords += words(blockLines.join(' '));
        const { intro, qs } = questionsOf(blockLines);
        if (qs.length === 0)
            errors.push('an ```ask block has no "? " question');
        const cards = qs.map((x) => {
            const n = ++qn;
            if (x.opts.length < 2)
                errors.push(`question ${n} "${x.text}": give at least two options to press`);
            if (x.opts.filter((y) => y.rec).length > 1)
                errors.push(`question ${n}: mark one recommended option (*), not several`);
            if (!x.opts.some((y) => y.sure !== null))
                errors.push(`question ${n}: say how sure you are on at least one option (| высокая: why), a taste call says so`);
            for (const y of x.opts)
                if (y.what === '')
                    errors.push(`question ${n}, option "${y.label}": say what changes if it is picked ("label | what changes | level: why")`);
            const qWords = x.text.split(/\s+/u).length;
            if (qWords > 22)
                notes.push(`question ${n} is ${qWords} words: keep the question short, the rest goes in the line under it`);
            const wide = x.opts.some((y) => y.shots.length > 0);
            const opts = x.opts.map(optionCard).join('');
            return `<article class="ak-q" data-n="${n}" data-q="${esc(x.text.replace(/`/gu, ''))}"><h3><span class="ak-n">${n}</span><span>${inline(x.text)}</span></h3>${x.ctx.map((c) => `<p class="ak-ctx">${inline(c)}</p>`).join('')}${shots(x.shots)}<div class="ak-opts${wide ? ' ak-wide' : ''}">${opts}</div></article>`;
        });
        // Two blocks for one chat become one section: one copy button must carry all of that chat's answers.
        const same = asks.find((a) => a.to === to);
        if (same === undefined) {
            asks.push({ to, acct, intro, cards });
        }
        else {
            same.intro.push(...intro);
            same.cards.push(...cards);
            if (same.acct === '')
                same.acct = acct;
        }
    };
    const acctTag = (a) => (a === '' ? '' : `<span class="ak-acct">${ui.acct} <b>${esc(a)}</b></span>`);
    const askSection = (a) => `<section class="ak-chat" data-chat="${esc(a.to)}" data-account="${esc(a.acct)}"><header class="ak-chat-h"><span>${ui.to}</span><b>«${esc(a.to)}»</b>${acctTag(a.acct)}<button type="button" class="ak-name" data-ak-name="${esc(a.to)}">${ui.name}</button></header>${a.intro.length > 0 ? `<p class="ak-intro">${a.intro.map(inline).join('<br>')}</p>` : ''}${a.cards.join('')}</section>`;
    // ```flow: one row per line, "label | step -> step (ok: note) -> step (bad: note)"; a last line "= caption".
    // Boxes are HTML, not SVG, so long words wrap instead of overflowing.
    const flowStep = (s) => {
        const m = /^(.*?)\s*\((ok|bad|wait)(?::\s*(.*))?\)$/iu.exec(s.trim());
        if (m !== null)
            return { t: grp(m, 1), st: grp(m, 2).toLowerCase(), note: m[3] };
        // A plain "(frontend)" is text; only a near-miss of a status is a mistake worth stopping for.
        if (/\((fail(ed)?|error|warn(ing)?|done|good|success|pending)(:[^)]*)?\)$/iu.test(s.trim()))
            errors.push(`flow step "${s.trim()}": the status is ok, bad or wait`);
        return { t: s.trim() };
    };
    const flow = (flowLines) => {
        const cap = caption(flowLines);
        const rows = flowLines.filter((l) => l.trim() !== '' && l !== cap).map((l) => {
            const parts = splitOutside(l, '|');
            const label = parts.length > 1 ? at(parts, 0).trim() : '';
            const chain = (parts.length > 1 ? parts.slice(1).join('|') : at(parts, 0)).trim();
            const steps = splitOutside(chain.replace(/-->|→/gu, '->'), '->').map(flowStep);
            if (steps.some((s) => s.t === ''))
                errors.push(`flow row "${l.trim()}": an empty step around "->"`);
            const stepHtml = steps.map((s) => `<div class="step${s.st === undefined ? '' : ` ${s.st}`}"><b>${inline(s.t)}</b>${s.note === undefined || s.note === '' ? '' : `<em class="sr">: </em><span>${inline(s.note)}</span>`}</div>`).join(' <i aria-hidden="true">→</i> ');
            return `<div class="flow-row">${label === '' ? '' : `<div class="flow-label">${inline(label)}</div>`}<div class="flow-steps">${stepHtml}</div></div>`;
        });
        if (rows.length === 0)
            errors.push('an empty ```flow block');
        return `<figure class="flow">${rows.join('')}${cap === undefined ? '' : `<figcaption>${inline(cap.trim().replace(/^=\s*/u, ''))}</figcaption>`}</figure>`;
    };
    // ```bars: "label: 62 %" per line (the number is the last colon's value; thousands with a space, decimals with a
    // comma or dot), "*" before a label marks the one that matters, a last line "= caption" says what they count.
    const barRow = (raw) => {
        const l = raw.replace(/\*\*/gu, '');
        // The label ends at the first colon followed by a space and a number, so "В 12:30: 5 мин" and "Run: 5 at 10:30" both read right.
        const m = /^\s*(?:[-+]\s+)?(\*?)\s*(.+?):\s+([$€£₽]?)\s*([−-]?\d{1,3}(?:[ ]\d{3})+(?![\d.,])(?:[.,]\d+)?|[−-]?\d+(?:[.,]\d+)?)\s*(.*)$/u.exec(l);
        if (m === null) {
            errors.push(`bars line "${l.trim()}": write "label: number unit"`);
            return null;
        }
        const v = Number(grp(m, 4).replace(/[ ]/gu, '').replace(',', '.').replace('−', '-'));
        if (v < 0) {
            errors.push(`bars line "${l.trim()}": bars show sizes; put signed numbers in a table`);
            return null;
        }
        return { hot: grp(m, 1) !== '', label: grp(m, 2).replace(/\*\*/gu, '').trim(), v, shown: `${grp(m, 3)}${grp(m, 4)}${grp(m, 5) === '' ? '' : ` ${grp(m, 5)}`}` };
    };
    const bars = (barLines) => {
        const cap = caption(barLines);
        const rows = [];
        for (const raw of barLines.filter((l) => l.trim() !== '' && l !== cap)) {
            const row = barRow(raw);
            if (row !== null)
                rows.push(row);
        }
        if (cap === undefined)
            errors.push('a ```bars block needs a last line "= what the bars count"');
        const top = Math.max(...rows.map((r) => r.v), 0);
        const max = Number.isNaN(top) || top === 0 ? 1 : top;
        return `<figure class="bars">${rows.map((r) => `<div class="bar${r.hot ? ' hot' : ''}"><span>${inline(r.label)}</span><div><i style="width:${Math.max(1, Math.round((r.v / max) * 100))}%"></i><b>${esc(r.shown)}</b></div></div>`).join('')}${cap === undefined ? '' : `<figcaption>${inline(cap.trim().replace(/^=\s*/u, ''))}</figcaption>`}</figure>`;
    };
    const isBreak = (l) => /^\s*$/u.test(l) || FENCE.test(l) || /^(#{1,4} |> ?|\s*(?:[-*+]|\d{1,3}[.)]) |\|.*\||---\s*$|!\[)/u.test(l);
    // A fenced block: the info after the fence picks the picture or the code box. Returns the HTML and the next line.
    const fenced = (all, start, m) => {
        const fence = grp(m, 2);
        const lang = grp(m, 3).toLowerCase();
        const close = new RegExp(`^\\s*${fence.startsWith('`') ? '`' : '~'}{${fence.length},}\\s*$`, 'u');
        const body = [];
        let i = start + 1;
        while (i < all.length && !close.test(at(all, i)))
            body.push(at(all, i++));
        if (i >= all.length)
            errors.push('a code block is never closed');
        i++;
        const info = at(all, start).slice(grp(m, 0).length);
        if (lang === 'ask') {
            ask(info, body);
            return ['', i];
        }
        if (lang === 'svg') {
            const s = svgSafe(body.join('\n'));
            return [s === '' ? '' : `<figure>${s}</figure>`, i];
        }
        if (lang === 'flow')
            return [flow(body), i];
        if (lang === 'bars')
            return [bars(body), i];
        return [`<pre><button type="button">${ui.copy}</button><code>${esc(body.join('\n'))}</code></pre>`, i];
    };
    // The lines an item owns past its marker, and the blank lines between them. Returns them and the next line.
    const itemBody = (all, start, indent, markerLen) => {
        const body = [];
        let i = start;
        while (i < all.length) {
            const nx = at(all, i);
            if (/^\s*$/u.test(nx)) {
                let j = i;
                while (j < all.length && /^\s*$/u.test(at(all, j)))
                    j++;
                if (j >= all.length || lead(at(all, j)) <= indent)
                    break;
                while (i < j) {
                    body.push('');
                    i++;
                }
                continue;
            }
            const ld = lead(nx);
            if (ld > indent) {
                body.push(nx.slice(Math.min(ld, indent + markerLen + 1)));
                i++;
            }
            else if (ld === indent && !isBreak(nx)) {
                body.push(nx.trim());
                i++;
            }
            else {
                break;
            }
        }
        return [body, i];
    };
    // A list: the items of one marker kind at one indent. Returns the HTML and the next line.
    const listBlock = (all, start, m) => {
        const indent = grp(m, 1).length;
        const ordered = /\d/u.test(grp(m, 2));
        const first = ordered ? parseInt(grp(m, 2), 10) : 1;
        const items = [];
        let i = start;
        while (i < all.length) {
            const im = MARK.exec(at(all, i));
            if (im === null || grp(im, 1).length !== indent || /\d/u.test(grp(im, 2)) !== ordered)
                break;
            i++;
            const [body, next] = itemBody(all, i, indent, grp(im, 2).length);
            i = next;
            const inner = blocks([grp(im, 3), ...body]);
            items.push(`<li>${inner.replace(/^<p>([\s\S]*?)<\/p>(?=\n|$)/u, '$1')}</li>`);
            // A blank line between two items of the same list keeps the list going ("loose" list).
            let j = i;
            while (j < all.length && /^\s*$/u.test(at(all, j)))
                j++;
            const nx = j < all.length ? MARK.exec(at(all, j)) : null;
            if (j > i && nx !== null && grp(nx, 1).length === indent && /\d/u.test(grp(nx, 2)) === ordered)
                i = j;
        }
        return [ordered ? `<ol${first === 1 ? '' : ` start="${first}"`}>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`, i];
    };
    const tableBlock = (all, start) => {
        const rows = [];
        let i = start;
        while (i < all.length && /^\|.*\|\s*$/u.test(at(all, i)))
            rows.push(at(all, i++));
        const cells = (r) => splitOutside(r.trim().slice(1, -1), '|', false).map((c) => c.trim().replace(/\\\|/gu, '|'));
        const underline = rows[1];
        if (underline === undefined || !/^\|[\s:|-]+\|\s*$/u.test(underline)) {
            errors.push('a table needs a | --- | line under its header');
            return ['', i];
        }
        const head = cells(at(rows, 0));
        const row = (r) => {
            const c = cells(r);
            while (c.length < head.length)
                c.push('');
            return c;
        };
        return [`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(2).map((r) => `<tr>${row(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`, i];
    };
    function blocks(src) {
        const out = [];
        let i = 0;
        while (i < src.length) {
            const l = at(src, i);
            if (/^\s*$/u.test(l)) {
                i++;
                continue;
            }
            const heading = /^(#{1,4}) (.+)$/u.exec(l);
            if (heading !== null) {
                const n = Math.min(grp(heading, 1).length, 3);
                out.push(`<h${n}>${inline(grp(heading, 2).trim())}</h${n}>`);
                i++;
                continue;
            }
            const fence = FENCE.exec(l);
            if (fence !== null) {
                const [html, next] = fenced(src, i, fence);
                if (html !== '')
                    out.push(html);
                i = next;
                continue;
            }
            if (/^> ?/u.test(l)) {
                const body = [];
                while (i < src.length && /^> ?/u.test(at(src, i)))
                    body.push(at(src, i++).replace(/^> ?/u, ''));
                out.push(`<blockquote>${blocks(body)}</blockquote>`);
                continue;
            }
            const img = /^!\[([^\]]*)\]\(((?:[^()]|\([^()]*\))+)\)\s*$/u.exec(l);
            if (img !== null) {
                out.push(image(grp(img, 1), grp(img, 2)));
                i++;
                continue;
            }
            if (/^---\s*$/u.test(l)) {
                out.push('<hr>');
                i++;
                continue;
            }
            if (/^\|.*\|\s*$/u.test(l)) {
                const [html, next] = tableBlock(src, i);
                if (html !== '')
                    out.push(html);
                i = next;
                continue;
            }
            const mark = MARK.exec(l);
            if (mark !== null) {
                const [html, next] = listBlock(src, i, mark);
                out.push(html);
                i = next;
                continue;
            }
            const para = [];
            while (i < src.length && !isBreak(at(src, i)))
                para.push(at(src, i++).trim());
            if (para.length === 0) {
                para.push(l.trim());
                i++;
            }
            out.push(`<p>${para.map(inline).join('<br>\n')}</p>`);
        }
        return out.join('\n');
    }
    const h1 = lines.map((l, i) => (outside(i) && /^# /u.test(l) ? i : -1)).filter((i) => i >= 0);
    if (h1.length !== 1)
        errors.push(`${h1.length} "# " titles: write exactly one, the main news in one plain sentence`);
    const firstH1 = h1[0];
    const title = firstH1 === undefined ? '' : at(lines, firstH1).slice(2).trim();
    const firstText = lines.slice((firstH1 ?? 0) + 1).find((l) => l.trim() !== '');
    if (h1.length === 1 && (firstText === undefined || /^(#|```|~~~|\||!\[|>|\s*(?:[-*+]|\d+[.)]) )/u.test(firstText)))
        errors.push('the title must be followed by a plain paragraph: the whole story in a few sentences for someone who knows nothing');
    if (SECRET.test(md))
        errors.push('the text holds what looks like a key, token or password: remove it, the page must never carry a secret');
    if (/\[\[|\{\{|\bTODO\b|\bTBD\b|<placeholder>/u.test(prose))
        errors.push('a template leftover ([[, {{, TODO, TBD) in the text: finish or remove it');
    if (/<(script|style|iframe|object|embed)\b/iu.test(prose))
        errors.push('raw HTML in the text: write Markdown, pictures go in ```svg blocks');
    if (chat === '')
        errors.push('the page must name the chat that made it: pass --chat "<this chat\'s title as in the sidebar>" or --chat-id <session id>');
    // The fixed skeleton: chat bar, title, lead, the questions, the rest, then "Чем проверено" last whatever its place in the text.
    const h2s = lines.map((l, i) => (outside(i) && /^## /u.test(l) ? i : -1)).filter((i) => i >= 0);
    const pis = h2s.filter((i) => PROOF.test(at(lines, i)));
    const pi = pis[0];
    if (pis.length > 1)
        errors.push('two "## Чем проверено" sections: keep one, every check as a line of its list');
    if (pi === undefined)
        errors.push('no "## Чем проверено" section: every page ends with how each claim was checked, and says "не доказано" where it was not');
    const pEnd = pi === undefined ? undefined : (h2s.find((i) => i > pi) ?? lines.length);
    const keep = (i) => i !== firstH1 && (pi === undefined || pEnd === undefined || i < pi || i >= pEnd);
    // The lead ends at the first other heading or the first question block, so text after the cards never rises above them.
    const firstAsk = lines.findIndex((l, i) => (FENCE.exec(l)?.[3] ?? '').toLowerCase() === 'ask' && !(i > 0 && inFence[i - 1] === true && !FENCE.test(at(lines, i - 1))));
    const firstH2 = Math.min(h2s.find((i) => i !== pi) ?? lines.length, firstAsk < 0 ? lines.length : firstAsk);
    const leadHtml = blocks(lines.filter((_l, i) => keep(i) && i < firstH2));
    const rest = blocks(lines.filter((_l, i) => keep(i) && i >= firstH2));
    let proofHtml = '';
    if (pi !== undefined && pEnd !== undefined) {
        let good = 0;
        let bad = 0;
        // Each item is judged by its own text only, up to its nested list, so a child line marks the child.
        const list = blocks(lines.slice(pi + 1, pEnd)).replace(/<li>((?:(?!<\/?li>|<[uo]l[ >])[\s\S])*)/gu, (m, own) => {
            if (UN.test(own)) {
                bad++;
                return `<li class="ak-un" data-un="${ui.un}">${own}`;
            }
            good++;
            return m;
        });
        if (good === 0 && bad === 0)
            errors.push('"## Чем проверено" has no list: one item per claim, how it was checked, «не доказано» where it was not');
        proofHtml = `<section class="ak-proof"><h2>${ui.proof}</h2>${good + bad > 0 ? `<p class="ak-proof-sum">${ui.proofSum(good, bad)}</p>` : ''}${list}</section>`;
    }
    const body = leadHtml + rest + proofHtml;
    const leadWords = words(leadHtml.replace(/<[^>]+>/gu, ' '));
    if (leadWords > 50)
        notes.push(`the part above the questions is ${leadWords} words: the owner reads the top in a minute, move the rest below`);
    const firstAskBlock = asks[0];
    const askHtml = firstAskBlock === undefined
        ? `<p class="ak-none">${ui.none}</p>`
        : `<section class="ak-asks">${asks.length > 1 || firstAskBlock.to !== chat || qn > 1 ? `<p class="ak-sum">${ui.sum(qn, asks.length)}</p>` : ''}${asks.map(askSection).join('')}</section>`;
    const total = words(prose) + askWords;
    if (total > 1500)
        notes.push(`${total} words: long. Fine if it explains; cut whatever the reader would skip`);
    for (const p of body.match(/<p>[\s\S]*?<\/p>/gu) ?? []) {
        const n = p.split(/\s+/u).length;
        if (n > 130)
            notes.push(`a paragraph of ${n} words: split it where the thought turns`);
    }
    const css = readFileSync(new URL('./report.css', import.meta.url), 'utf8') + readFileSync(new URL('./ask.css', import.meta.url), 'utf8');
    // Always inlined: the chat bar's copy button needs it on a page without questions too; it stops early there.
    const askJs = readFileSync(new URL('./ask.js', import.meta.url), 'utf8');
    // Code blocks copy through ask.js's one copy routine (clipboard, then execCommand, then a box to copy by hand).
    const copy = `document.addEventListener('click',e=>{const b=e.target.closest('pre button');if(!b)return;const c=b.nextElementSibling;window.akCopy(c.textContent,()=>{b.textContent=${JSON.stringify(ui.done)};setTimeout(()=>b.textContent=${JSON.stringify(ui.copy)},2000)})})`;
    const html = `<!doctype html>
<html lang="${ui.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title.replace(/`/gu, ''))}</title><style>${css}</style></head>
<body data-chat="${esc(chat)}" data-account="${esc(account)}" data-page="${esc(title.replace(/`/gu, ''))}"><main>
<div class="ak-chatbar">${ui.from} <b>«${esc(chat)}»</b>${acctTag(account)}<button type="button" class="ak-name" data-ak-name="${esc(chat)}">${ui.name}</button></div>
<h1>${inline(title)}</h1>
${leadHtml}
${askHtml}
${rest}
${proofHtml}
</main><script>${copy}</script>${askJs === '' ? '' : `<script>${askJs.replace(/<\/script/giu, '<\\/script')}</script>`}</body></html>
`;
    return { html, errors, notes, words: total, title, questions: qn, chats: asks.map((a) => a.to) };
}
// Windows refuses <>:"/\|?* in a file name, and a ":" silently makes an empty file with a hidden stream instead.
const BAD_NAME = new RegExp(`[<>:"/\\\\|?*${NUL}-${String.fromCharCode(31)}]+`, 'gu');
export const safeName = (name) => {
    const clean = name.replace(BAD_NAME, ' - ').replace(/\s+/gu, ' ').replace(/^[\s.-]+|[\s.-]+$/gu, '').slice(0, 120);
    return clean === '' ? 'report' : clean;
};
const real = (p) => {
    try {
        return realpathSync(p);
    }
    catch {
        return resolve(p);
    }
};
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v) => (typeof v === 'string' ? v : '');
// The Desktop app's session records, or none on a machine that has no Desktop app.
async function desktopSessions() {
    const spec = '../unfinished/chats.mjs';
    try {
        const mod = await import(__rewriteRelativeImportExtension(spec));
        const fn = isRecord(mod) ? mod['desktopSessions'] : undefined;
        if (typeof fn !== 'function')
            return [];
        const rows = Reflect.apply(fn, mod, []);
        return (Array.isArray(rows) ? rows : []).flatMap((r) => (isRecord(r) ? [{ id: text(r['id']), title: text(r['title']), account: text(r['account']) }] : []));
    }
    catch {
        return [];
    }
}
const entry = process.argv[1];
if (entry !== undefined && entry !== '' && import.meta.url === pathToFileURL(real(entry)).href) {
    const args = process.argv.slice(2);
    const flag = (k) => {
        const i = args.indexOf(k);
        return i < 0 ? undefined : args.splice(i, 2)[1];
    };
    let chat = flag('--chat');
    let account = flag('--account');
    const chatId = flag('--chat-id');
    const [src, out] = args;
    if (src === undefined || src === '' || out === undefined || out === '') {
        console.error('usage: node report.mjs <explain.md> <out.html> --chat "<this chat\'s sidebar title>" | --chat-id <session id> [--account <name>]');
        process.exit(2);
    }
    // The Desktop app's session records give each chat's sidebar title and account; a block's chat gets its account when its title is unique.
    const sessions = await desktopSessions();
    const me = chatId === undefined || chatId === '' ? undefined : sessions.find((s) => s.id === chatId);
    if (chat === undefined || chat === '')
        chat = me?.title ?? '';
    if (account === undefined || account === '')
        account = me?.account ?? '';
    if (chatId !== undefined && chatId !== '' && me === undefined)
        console.error(`NOTE no Desktop record for session ${chatId}: pass --chat "<title as in the sidebar>" and --account`);
    const accountOf = (title) => {
        const found = [...new Set(sessions.filter((s) => s.title === title).map((s) => s.account))];
        return found.length === 1 ? found[0] ?? '' : '';
    };
    const source = readFileSync(src, 'utf8');
    if (/\.json$/iu.test(src) || /^\s*\{\s*"/u.test(source)) {
        console.error('ERROR the report skill changed: it now takes a Markdown explanation, not JSON. Re-read the skill\'s SKILL.md and write the text again from the facts.');
        process.exit(1);
    }
    const r = build(source, dirname(resolve(src)), { chat, account, accountOf });
    for (const n of r.notes)
        console.error(`NOTE ${n}`);
    if (r.errors.length > 0) {
        for (const e of r.errors)
            console.error(`ERROR ${e}`);
        process.exit(1);
    }
    const dir = dirname(resolve(out));
    const ext = extname(out) === '' ? '.html' : extname(out);
    const file = join(dir, `${safeName(basename(out, extname(out)))}${ext}`);
    mkdirSync(dir, { recursive: true });
    // Write beside and rename, so a reader never opens a half-written page.
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, r.html);
    renameSync(tmp, file);
    console.log(`wrote ${file} (${r.words} words, about ${Math.max(1, Math.round(r.words / 180))} min to read)`);
}
