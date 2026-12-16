"use strict";
/* Clip player (design in DESIGN.md). One clock per player; videos and animated pictures only follow it.
   Script form of the player module the page-shell work keeps beside its tests (handoff folder player/player.ts): the same
   code inside one function, so it can be inlined into a page as a classic script (Chrome refuses ES modules on file://
   pages, where the owner opens them) and sets window.createPlayer. Build: src/tsconfig.page.json compiles it to player.js
   beside this file; report.mts inlines that. Its look is player.css. Change the module there, copy it here, build. */
(() => {
    // A video drifting further than this from the clock is seeked back; 0.12 keeps it under the 0.15 s the tests hold.
    const DRIFT = 0.12;
    // A shorter clip stops this far before its own end and shows its last frame; playing into the end would make the browser restart it.
    const HOLD_MARGIN = 0.08;
    const LAST_FRAME = 0.02;
    // A GIF frame delay under 20 ms plays as 100 ms in every browser.
    const MIN_DELAY = 0.02;
    const SAVE_EVERY_MS = 1000;
    const MAX_STEP = 0.1;
    const h = (tag, cls, text) => {
        const e = document.createElement(tag);
        e.className = cls;
        if (text !== undefined)
            e.textContent = text;
        return e;
    };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const nameOf = (spec) => spec.label ?? spec.src.split(/[/\\]/u).pop()?.split(/[?#]/u)[0] ?? spec.src;
    const isImage = (spec) => (spec.kind ?? (/\.(?:gif|webp)(?:[?#]|$)/iu.test(spec.src) ? 'image' : 'video')) === 'image';
    const fmt = (s) => {
        const x = Math.max(0, s);
        const m = Math.floor(x / 60);
        return `${m}:${(x - m * 60).toFixed(1).padStart(4, '0')}`;
    };
    const failBox = (box, spec) => {
        box.dataset['state'] = 'error';
        box.querySelector('.pl-media')?.remove();
        const e = h('div', 'pl-err', `Failed to load: ${nameOf(spec)}`);
        e.setAttribute('role', 'status');
        box.append(e);
    };
    const makeVideo = (spec, box) => {
        const v = h('video', 'pl-media');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.disablePictureInPicture = true;
        let bad = false;
        let target = Number.NaN;
        let wasGoing = false;
        const settled = new Promise((done) => {
            v.addEventListener('loadeddata', () => {
                if (!Number.isFinite(v.duration) || v.duration <= 0) {
                    bad = true;
                    failBox(box, spec);
                }
                else
                    box.style.setProperty('--ar', `${v.videoWidth} / ${v.videoHeight}`);
                done();
            }, { once: true });
            v.addEventListener('error', () => { bad = true; failBox(box, spec); done(); }, { once: true });
        });
        v.src = spec.src;
        box.prepend(v);
        return {
            box,
            settled,
            length: () => (bad ? 0 : v.duration),
            failed: () => bad,
            waiting: () => !bad && wasGoing && !v.paused && v.readyState < 3,
            sync(t, running, rate) {
                // Before the first frame the duration is NaN; a seek to NaN throws.
                if (bad || !Number.isFinite(v.duration))
                    return;
                const end = v.duration;
                const go = running && t < end - HOLD_MARGIN;
                if (v.playbackRate !== rate)
                    v.playbackRate = rate;
                if (go) {
                    if (Math.abs(v.currentTime - t) > DRIFT) {
                        v.currentTime = t;
                        target = t;
                    }
                    if (v.paused && !v.ended)
                        void v.play().catch(() => undefined);
                }
                else {
                    if (!v.paused)
                        v.pause();
                    if (wasGoing)
                        target = Number.NaN;
                    const want = Math.min(t, Math.max(0, end - LAST_FRAME));
                    // Compared with the last target asked for, not with currentTime: a browser may land a seek on a frame boundary.
                    if (!(Math.abs(want - target) <= 0.001)) {
                        v.currentTime = want;
                        target = want;
                    }
                }
                wasGoing = go;
            },
            dispose() {
                v.pause();
                v.removeAttribute('src');
                v.load();
                v.remove();
            },
        };
    };
    const makeImage = (spec, box) => {
        const cv = h('canvas', 'pl-media');
        box.prepend(cv);
        let bad = false;
        let total = 0;
        let starts = [0];
        let dec = null;
        let shown = -1;
        let busy = false;
        let dead = false;
        const draw = (src, w, hh) => {
            if (cv.width !== w || cv.height !== hh) {
                cv.width = w;
                cv.height = hh;
                box.style.setProperty('--ar', `${w} / ${hh}`);
            }
            cv.getContext('2d')?.drawImage(src, 0, 0);
        };
        const still = (note) => new Promise((done) => {
            const img = new Image();
            img.onload = () => { draw(img, img.naturalWidth, img.naturalHeight); cv.dataset['at'] = '0'; box.append(h('div', 'pl-note', note)); done(); };
            img.onerror = () => { bad = true; failBox(box, spec); done(); };
            img.src = spec.src;
        });
        const settled = (async () => {
            if (typeof ImageDecoder === 'undefined') {
                await still('This browser cannot drive a GIF from the timeline: the first frame is shown');
                return;
            }
            try {
                const res = await fetch(spec.src);
                if (!res.ok)
                    throw new Error(String(res.status));
                const blob = await res.blob();
                const type = blob.type.startsWith('image/') ? blob.type : (/\.webp(?:[?#]|$)/iu.test(spec.src) ? 'image/webp' : 'image/gif');
                if (!(await ImageDecoder.isTypeSupported(type))) {
                    await still('This format cannot be driven from the timeline: the first frame is shown');
                    return;
                }
                const d = new ImageDecoder({ data: blob.stream(), type });
                dec = d;
                await d.tracks.ready;
                await d.completed;
                const track = d.tracks.selectedTrack;
                if (track === null)
                    throw new Error('no track');
                const s = [];
                let at = 0;
                for (let i = 0; i < track.frameCount; i++) {
                    const { image } = await d.decode({ frameIndex: i });
                    s.push(at);
                    const delay = (image.duration ?? 0) / 1e6;
                    at += delay < MIN_DELAY ? 0.1 : delay;
                    if (i === 0)
                        draw(image, image.displayWidth, image.displayHeight);
                    image.close();
                }
                starts = s;
                total = track.animated && s.length > 1 ? at : 0;
                shown = 0;
                cv.dataset['at'] = '0';
            }
            catch {
                bad = true;
                failBox(box, spec);
            }
        })();
        const pick = (t) => {
            let lo = 0;
            let hi = starts.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if ((starts[mid] ?? 0) <= t)
                    lo = mid;
                else
                    hi = mid - 1;
            }
            return lo;
        };
        return {
            box,
            settled,
            length: () => (bad ? 0 : total),
            failed: () => bad,
            waiting: () => false,
            sync(t) {
                if (bad || dec === null || starts.length < 2 || busy || dead)
                    return;
                const want = pick(Math.min(t, total - 0.001));
                if (want === shown)
                    return;
                busy = true;
                dec.decode({ frameIndex: want }).then(({ image }) => {
                    if (!dead) {
                        draw(image, image.displayWidth, image.displayHeight);
                        shown = want;
                        cv.dataset['at'] = String(starts[want] ?? 0);
                    }
                    image.close();
                }).catch(() => undefined).finally(() => { busy = false; });
            },
            dispose() {
                dead = true;
                dec?.close();
                cv.remove();
            },
        };
    };
    function createPlayer(root, media, opts = {}) {
        const fps = opts.fps ?? 15;
        const markers = opts.markers ?? [];
        const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        let t = 0;
        let length = 0;
        let playing = false;
        let speed = opts.rate ?? 1;
        let looping = opts.loop ?? true;
        let resting = -1;
        let scrubbing = false;
        let ready = false;
        let dead = false;
        let raf = 0;
        let last = 0;
        let lastSave = 0;
        // DOM: a stage for the clips that have no box of their own, then one bar. Fixed widths and heights live in player.css.
        root.classList.add('pl');
        const own = media.filter((s) => s.box === undefined).length;
        const stage = own > 0 ? h('div', 'pl-stage') : null;
        stage?.style.setProperty('--n', String(own));
        const bar = h('div', 'pl-bar');
        const iconButton = (cls, label, svg) => {
            const b = h('button', cls);
            b.type = 'button';
            b.setAttribute('aria-label', label);
            b.title = label;
            b.innerHTML = svg;
            return b;
        };
        const SVG = (body) => `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">${body}</svg>`;
        const pp = iconButton('pl-pp', 'Play', `${SVG('<path class="pl-i-play" d="M8 5.5v13l11-6.5z"/>')}${SVG('<path class="pl-i-pause" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/>')}`);
        const FRAME_HINT = '(← →, Shift: 10 frames)';
        const fb = iconButton('pl-fb', 'Previous frame', SVG('<path d="M14.5 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'));
        fb.title = `Previous frame ${FRAME_HINT}`;
        const ff = iconButton('pl-ff', 'Next frame', SVG('<path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'));
        ff.title = `Next frame ${FRAME_HINT}`;
        const line = h('div', 'pl-line');
        line.tabIndex = 0;
        line.setAttribute('role', 'slider');
        line.setAttribute('aria-label', 'Timeline');
        line.setAttribute('aria-valuemin', '0');
        const track = h('div', 'pl-track');
        const fill = h('div', 'pl-fill');
        const head = h('div', 'pl-playhead');
        track.append(fill, head);
        line.append(track);
        const timeText = () => `${fmt(t)} / ${fmt(length)} · frame ${Math.round(t * fps)}`;
        const time = h('span', 'pl-time', `${fmt(0)} / ${fmt(0)} · frame 0`);
        const rates = h('div', 'pl-rates');
        rates.setAttribute('role', 'group');
        rates.setAttribute('aria-label', 'Speed');
        const rateButtons = [0.5, 1].map((r) => {
            const b = h('button', 'pl-rate', `${r}×`);
            b.type = 'button';
            b.dataset['rate'] = String(r);
            b.addEventListener('click', () => { api.rate(r); });
            rates.append(b);
            return b;
        });
        const loopBtn = h('button', 'pl-loop');
        loopBtn.type = 'button';
        loopBtn.title = 'Loop: start over at the end';
        loopBtn.append(h('span', 'pl-loop-text', 'Loop'), h('span', 'pl-switch'));
        bar.append(pp, fb, ff, line, time, rates, loopBtn);
        if (stage !== null)
            root.append(stage);
        root.append(bar);
        const externalBoxes = [];
        const clips = media.map((spec) => {
            const external = spec.box !== undefined;
            const box = spec.box ?? h('div', 'pl-clip');
            box.dataset['state'] = 'ok';
            if (external)
                externalBoxes.push(box);
            else {
                if (spec.label !== undefined)
                    box.append(h('span', 'pl-tag', spec.label));
                stage?.append(box);
            }
            return isImage(spec) ? makeImage(spec, box) : makeVideo(spec, box);
        });
        // paint() writes only what changed, so it is cheap to call every frame and after every action.
        const cache = new Map();
        const put = (key, value, write) => {
            if (cache.get(key) === value)
                return;
            cache.set(key, value);
            write();
        };
        const paint = () => {
            const frac = length > 0 ? clamp(t / length, 0, 1) : 0;
            put('p', frac.toFixed(5), () => { track.style.setProperty('--p', frac.toFixed(5)); });
            put('pp', String(playing), () => {
                const name = playing ? 'Pause' : 'Play';
                pp.dataset['state'] = playing ? 'playing' : 'paused';
                pp.setAttribute('aria-label', name);
                pp.title = `${name} (Space)`;
            });
            put('time', timeText(), () => { time.textContent = timeText(); });
            put('now', t.toFixed(1), () => {
                line.setAttribute('aria-valuenow', t.toFixed(1));
                line.setAttribute('aria-valuetext', `${fmt(t)} of ${fmt(length)}`);
            });
            put('max', length.toFixed(2), () => { line.setAttribute('aria-valuemax', length.toFixed(2)); });
            put('rate', String(speed), () => { for (const b of rateButtons)
                b.setAttribute('aria-pressed', String(Number(b.dataset['rate']) === speed)); });
            put('loop', String(looping), () => { loopBtn.setAttribute('aria-pressed', String(looping)); });
        };
        const save = () => {
            if (opts.storageKey === undefined)
                return;
            try {
                localStorage.setItem(opts.storageKey, JSON.stringify({ t, playing }));
            }
            catch {
                // Storage may be blocked; the player works without it.
            }
        };
        const drawMarkers = () => {
            track.querySelectorAll('.pl-mark').forEach((m) => { m.remove(); });
            if (length <= 0)
                return;
            for (const m of markers) {
                const b = h('button', 'pl-mark');
                b.type = 'button';
                b.dataset['t'] = String(m.t);
                const name = m.label === undefined ? `Marker ${fmt(m.t)}` : `${m.label} ${fmt(m.t)}`;
                b.setAttribute('aria-label', name);
                b.title = name;
                b.style.setProperty('--p', (clamp(m.t, 0, length) / length).toFixed(5));
                // A marker must not start a drag on the timeline under it.
                b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
                b.addEventListener('click', () => { userSeek(m.t); });
                track.append(b);
            }
        };
        const running = () => playing && ready;
        const syncAll = () => { for (const c of clips)
            c.sync(t, running(), speed); };
        const tick = (now) => {
            if (dead)
                return;
            // Asked for first: an error below must not stop the clock for good.
            raf = requestAnimationFrame(tick);
            const dt = last === 0 ? 0 : Math.min(MAX_STEP, (now - last) / 1000);
            last = now;
            if (running() && !clips.some((c) => c.waiting())) {
                t += dt * speed;
                if (t >= length) {
                    if (looping)
                        t = length > 0 ? t % length : 0;
                    else {
                        t = length;
                        playing = false;
                        save();
                    }
                }
            }
            syncAll();
            paint();
            if (playing && now - lastSave > SAVE_EVERY_MS) {
                lastSave = now;
                save();
            }
        };
        const seekTo = (to) => {
            t = ready ? clamp(to, 0, length) : Math.max(0, to);
            syncAll();
            paint();
            save();
        };
        // 2026-12-10: a seek the user makes (timeline, marker, Home/End) pauses, as in any player; the owner: "если отжать паузу и куда-то перемотать, ... там автоматически пауза должна быть". api.seek() from code keeps the play state.
        const userSeek = (to) => { playing = false; seekTo(to); };
        const fromPointer = (e) => {
            const r = track.getBoundingClientRect();
            if (r.width > 0)
                userSeek(clamp((e.clientX - r.left) / r.width, 0, 1) * length);
        };
        line.addEventListener('pointerdown', (e) => {
            if (e.button !== 0)
                return;
            line.setPointerCapture(e.pointerId);
            scrubbing = true;
            line.focus({ preventScroll: true });
            fromPointer(e);
        });
        line.addEventListener('pointermove', (e) => { if (scrubbing)
            fromPointer(e); });
        const release = () => {
            if (!scrubbing)
                return;
            scrubbing = false;
            save();
        };
        line.addEventListener('pointerup', release);
        line.addEventListener('pointercancel', release);
        line.addEventListener('lostpointercapture', release);
        const readyP = Promise.all(clips.map((c) => c.settled)).then(() => {
            if (dead)
                return;
            length = Math.max(0, ...clips.map((c) => c.length()));
            const fallback = clips.find((c) => !c.failed());
            const ar = fallback?.box.style.getPropertyValue('--ar') ?? '';
            for (const c of clips)
                if (c.failed() && ar !== '')
                    c.box.style.setProperty('--ar', ar);
            ready = true;
            let start = 0;
            let wasPlaying = opts.autoplay ?? true;
            if (opts.storageKey !== undefined) {
                try {
                    const saved = JSON.parse(localStorage.getItem(opts.storageKey) ?? 'null');
                    if (typeof saved === 'object' && saved !== null && 't' in saved && typeof saved.t === 'number' && Number.isFinite(saved.t)) {
                        start = clamp(saved.t, 0, Math.max(0, length - 0.1));
                        wasPlaying = 'playing' in saved && saved.playing === true;
                    }
                }
                catch {
                    // A damaged entry is the same as none.
                }
            }
            t = start;
            playing = wasPlaying && !reduced && length > 0;
            drawMarkers();
            syncAll();
            paint();
        });
        const api = {
            // Play on the last frame (loop off) starts again from 0, as every player does.
            play() { if (ready && length > 0 && (t === resting || t >= length - LAST_FRAME))
                t = 0; playing = true; syncAll(); paint(); save(); },
            pause() { playing = false; syncAll(); paint(); save(); },
            toggle() { if (playing)
                api.pause();
            else
                api.play(); },
            seek: seekTo,
            rest(to) {
                t = clamp(to, 0, Math.max(0, length - 1 / fps));
                resting = t;
                syncAll();
                paint();
            },
            step(n) {
                playing = false;
                const frame = Math.round(t * fps) + n;
                seekTo(clamp(frame / fps, 0, Math.max(0, length - 1 / fps)));
            },
            rate(r) { speed = r; syncAll(); paint(); },
            loop(on) { looping = on; paint(); },
            state: () => ({ t, length, playing, rate: speed, loop: looping, ready }),
            handleKey: (e) => onKey(e),
            ready: readyP,
            destroy() {
                dead = true;
                cancelAnimationFrame(raf);
                removeEventListener('pagehide', save);
                root.removeEventListener('keydown', onKeyDown);
                for (const c of clips)
                    c.dispose();
                for (const b of externalBoxes) {
                    b.querySelector('.pl-err')?.remove();
                    delete b.dataset['state'];
                }
                root.replaceChildren();
                root.classList.remove('pl');
            },
        };
        pp.addEventListener('click', () => { api.toggle(); });
        fb.addEventListener('click', (e) => { api.step(e.shiftKey ? -10 : -1); });
        ff.addEventListener('click', (e) => { api.step(e.shiftKey ? 10 : 1); });
        loopBtn.addEventListener('click', () => { api.loop(!looping); });
        // Only the player's own stage toggles on a click; boxes the page laid out are the page's.
        stage?.addEventListener('click', (e) => {
            if (e.target instanceof Element && e.target.closest('.pl-err') !== null)
                return;
            api.toggle();
            line.focus({ preventScroll: true });
        });
        function onKey(e) {
            if (e.ctrlKey || e.altKey || e.metaKey)
                return false;
            const target = e.target instanceof HTMLElement ? e.target : null;
            if (target !== null && (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/u.test(target.tagName)))
                return false;
            const n = e.shiftKey ? 10 : 1;
            if (e.key === 'ArrowRight')
                api.step(n);
            else if (e.key === 'ArrowLeft')
                api.step(-n);
            else if (e.key === 'Home')
                userSeek(0);
            else if (e.key === 'End')
                userSeek(length);
            // A button inside the player turns Space into its own click; toggling here too would press twice.
            else if (e.key === ' ' && !(target?.tagName === 'BUTTON' && root.contains(target)))
                api.toggle();
            else
                return false;
            e.preventDefault();
            return true;
        }
        const onKeyDown = (e) => { onKey(e); };
        root.addEventListener('keydown', onKeyDown);
        addEventListener('pagehide', save);
        raf = requestAnimationFrame(tick);
        paint();
        return api;
    }
    window.createPlayer = createPlayer;
})();
