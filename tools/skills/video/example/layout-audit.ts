// Layout helpers and the render gate. `hyperframes check` samples a few frames and misses text that spills out of a
// fixed-width box (a node sized for Russian words, then English ones): layoutAudit throws, so check fails and names it.
// A plain script the example page loads with <script src>: no imports, no exports. The build compiles it to layout-audit.js.

// oxlint-disable-next-line no-unused-vars -- merges into the browser's global Window, which the lint cannot see as a use
interface Window {
  /** Lays boxes out left to right from `x` by their measured width, `gap` apart, so any language fits. */
  flow: (els: HTMLElement[], x: number, gap?: number) => void;
  /** The same, centred on `cx`. */
  center: (els: HTMLElement[], cx: number, gap?: number) => void;
  /** Shrinks a one-line text to `maxW`; never grows it. */
  fitText: (e: HTMLElement, maxW: number) => void;
  layoutAudit: (tl: { seek: (t: number) => unknown }, scenes: HTMLElement[], ends: number[], boxes?: string, skip?: string) => void;
}

window.flow = (els, x, gap = 20) => {
  let left = x;
  els.forEach((e) => {
    e.style.left = `${left}px`;
    left += e.offsetWidth + gap;
  });
};
window.center = (els, cx, gap = 20) => {
  window.flow(els, cx - (els.reduce((total, e) => total + e.offsetWidth, 0) + gap * (els.length - 1)) / 2, gap);
};
window.fitText = (e, maxW) => {
  if (e.scrollWidth > maxW) e.style.fontSize = `${(parseFloat(getComputedStyle(e).fontSize) * maxW) / e.scrollWidth}px`;
};

// At each scene's last frame (before its exit at ends[i]): every text inside its box minus half the padding, every box
// inside its parent box, every free text inside the safe zone (x 132-876, y 288-1248, nowhere right of 780 below 840).
// boxes: the selector of every element that frames text; skip: containers whose text is a screenshot or texture.
window.layoutAudit = (tl, scenes, ends, boxes = '.node,.pill,.chip,.card', skip = '.win') => {
  const bad: string[] = [];
  scenes.forEach((s, i) => {
    tl.seek((ends[i] ?? Number.NaN) - 0.26);
    s.querySelectorAll<HTMLElement>(boxes).forEach((el) => {
      const p = el.parentElement?.closest(boxes);
      if (p === null || p === undefined || !s.contains(p)) return;
      const r = el.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      if (r.left < b.left - 1 || r.right > b.right + 1) bad.push(`scene ${i + 1} "${(el.textContent ?? '').trim()}" sticks out of "${(p.textContent ?? '').trim().slice(0, 30)}"`);
    });
    s.querySelectorAll('*').forEach((el) => {
      const tn = [...el.childNodes].filter((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '');
      const firstText = tn[0];
      const lastText = tn.at(-1);
      if (firstText === undefined || lastText === undefined || el.closest('svg') !== null) return;
      const rg = document.createRange();
      rg.setStartBefore(firstText);
      rg.setEndAfter(lastText);
      const r = rg.getBoundingClientRect();
      const say = (why: string): void => { bad.push(`scene ${i + 1} "${(el.textContent ?? '').trim()}" ${why}`); };
      if (r.width === 0) return;
      const box = el.closest<HTMLElement>(boxes);
      if (box !== null) {
        const b = box.getBoundingClientRect();
        const cs = getComputedStyle(box);
        const k = b.width / box.offsetWidth;
        const pl = (parseFloat(cs.paddingLeft) / 2 + parseFloat(cs.borderLeftWidth)) * k;
        const pr = (parseFloat(cs.paddingRight) / 2 + parseFloat(cs.borderRightWidth)) * k;
        if (r.left < b.left + pl - 1 || r.right > b.right - pr + 1) say(`spills out of its box by ${Math.round(Math.max(b.left + pl - r.left, r.right - b.right + pr))}px`);
      }
      if (skip !== '' && el.closest(skip) !== null) return;
      if (r.left < 130 || r.right > 878 || r.top < 286 || r.bottom > 1250) say(`leaves the safe zone (${Math.round(r.left)}..${Math.round(r.right)}, ${Math.round(r.top)}..${Math.round(r.bottom)})`);
      else if (r.bottom > 840 && r.right > 782) say(`runs under the platform buttons (right ${Math.round(r.right)})`);
    });
  });
  tl.seek(0);
  if (bad.length > 0) {
    console.error(bad.join('\n'));
    throw new Error(`layout: ${bad.length} text overflow(s): ${bad.join('; ')}`);
  }
};
