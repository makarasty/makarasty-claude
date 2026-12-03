// crop.mts - crops a before/after pair of PNGs to the same rectangle around the changed spot, with no dependency:
// a PNG is inflated, unfiltered, sliced and deflated again by node:zlib. proof.mts report uses it so a
// 1440-wide viewport is not shown at half the page width with 7 px text.
import { inflateSync, deflateSync } from 'node:zlib';

export interface Rect { x: number; y: number; w: number; h: number }

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

export const CROP_PAD = 64;
export const CROP_MIN_W = 480;
export const CROP_MIN_H = 270;
// A crop that keeps most of the shot buys no readability: show the whole shot.
export const CROP_MAX_SHARE = 0.8;

function span(lo: number, hi: number, min: number, max: number): [number, number] {
    let a = lo - CROP_PAD;
    let b = hi + CROP_PAD;
    if (b - a < min) {
        const c = (a + b) / 2;
        a = c - min / 2;
        b = c + min / 2;
    }
    if (a < 0) {
        b -= a;
        a = 0;
    }
    if (b > max) {
        a -= b - max;
        b = max;
    }
    return [Math.max(0, Math.floor(a)), Math.min(max, Math.ceil(b))];
}

// `marks` are [x1,y1,x2,y2] in image pixels (every box and ruler of the block); w x h is the smaller of the two shots.
// null = do not crop (nothing marked, a mark outside the shot, or the crop would keep most of it).
export function cropRect(marks: readonly (readonly number[])[], w: number, h: number): Rect | null {
    if (marks.length === 0 || marks.some((m) => m.length < 4 || m.some((n) => !Number.isFinite(n)))) {
        return null;
    }
    const x1 = Math.min(...marks.map((m) => m[0] ?? 0));
    const y1 = Math.min(...marks.map((m) => m[1] ?? 0));
    const x2 = Math.max(...marks.map((m) => m[2] ?? 0));
    const y2 = Math.max(...marks.map((m) => m[3] ?? 0));
    if (x1 < 0 || y1 < 0 || x2 > w || y2 > h) {
        return null;
    }
    const [ax, bx] = span(x1, x2, Math.min(CROP_MIN_W, w), w);
    const [ay, by] = span(y1, y2, Math.min(CROP_MIN_H, h), h);
    const r = { x: ax, y: ay, w: bx - ax, h: by - ay };
    return r.w * r.h >= CROP_MAX_SHARE * w * h ? null : r;
}

// "x1,y1,x2,y2[:label];…" moved so the crop's corner is the origin
export function shiftMarks(s: string, r: Rect): string {
    return s.split(';').map((p) => {
        const [nums = '', ...label] = p.split(':');
        const n = nums.split(',').map(Number);
        const moved = [(n[0] ?? 0) - r.x, (n[1] ?? 0) - r.y, (n[2] ?? 0) - r.x, (n[3] ?? 0) - r.y].join(',');
        return label.length > 0 ? `${moved}:${label.join(':')}` : moved;
    }).join(';');
}

const CRC = ((): Uint32Array => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        t[n] = c >>> 0;
    }
    return t;
})();
export const crc32 = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const x of b) {
        c = (CRC[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, crc]);
}

export interface Raw8 { w: number; h: number; colorType: number; ch: number; pix: Buffer }

// 8-bit, non-interlaced grey/RGB/with alpha only (what canvas.toDataURL and Playwright write); anything else: null
export function decodeRaw(png: Buffer): Raw8 | null {
    if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIG)) {
        return null;
    }
    let w = 0;
    let h = 0;
    let colorType = -1;
    const idat: Buffer[] = [];
    for (let p = 8; p + 12 <= png.length;) {
        const len = png.readUInt32BE(p);
        const type = png.toString('latin1', p + 4, p + 8);
        const data = png.subarray(p + 8, p + 8 + len);
        if (type === 'IHDR') {
            w = data.readUInt32BE(0);
            h = data.readUInt32BE(4);
            colorType = data[9] ?? -1;
            if (data[8] !== 8 || data[12] !== 0 || CHANNELS[colorType] === undefined) {
                return null;
            }
        } else if (type === 'IDAT') {
            idat.push(data);
        } else if (type === 'IEND') {
            break;
        }
        p += 12 + len;
    }
    const ch = CHANNELS[colorType];
    if (ch === undefined || w === 0 || h === 0) {
        return null;
    }
    const stride = w * ch;
    const src = inflateSync(Buffer.concat(idat));
    if (src.length !== (stride + 1) * h) {
        return null;
    }
    const pix = Buffer.alloc(stride * h);
    for (let y = 0; y < h; y++) {
        const f = src[y * (stride + 1)] ?? 0;
        const row = y * stride;
        for (let i = 0; i < stride; i++) {
            const x = src[y * (stride + 1) + 1 + i] ?? 0;
            const a = i >= ch ? pix[row + i - ch] ?? 0 : 0;
            const b = y > 0 ? pix[row - stride + i] ?? 0 : 0;
            const c = i >= ch && y > 0 ? pix[row - stride + i - ch] ?? 0 : 0;
            let v: number;
            if (f === 0) {
                v = x;
            } else if (f === 1) {
                v = x + a;
            } else if (f === 2) {
                v = x + b;
            } else if (f === 3) {
                v = x + ((a + b) >> 1);
            } else if (f === 4) {
                const pa = Math.abs(b - c);
                const pb = Math.abs(a - c);
                const pc = Math.abs(a + b - 2 * c);
                v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
            } else {
                return null;
            }
            pix[row + i] = v & 0xff;
        }
    }
    return { w, h, colorType, ch, pix };
}

export function encodeRaw(img: Raw8): Buffer {
    const stride = img.w * img.ch;
    const rows = Buffer.alloc((stride + 1) * img.h);
    for (let y = 0; y < img.h; y++) {
        img.pix.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(img.w, 0);
    ihdr.writeUInt32BE(img.h, 4);
    ihdr[8] = 8;
    ihdr[9] = img.colorType;
    return Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// null when the PNG is of a kind decodeRaw does not read or r is not inside it: the caller keeps the whole shot
export function cropPng(png: Buffer, r: Rect): Buffer | null {
    const img = decodeRaw(png);
    if (img === null || r.x < 0 || r.y < 0 || r.x + r.w > img.w || r.y + r.h > img.h) {
        return null;
    }
    const out = Buffer.alloc(r.w * r.h * img.ch);
    for (let y = 0; y < r.h; y++) {
        const from = ((r.y + y) * img.w + r.x) * img.ch;
        img.pix.copy(out, y * r.w * img.ch, from, from + r.w * img.ch);
    }
    return encodeRaw({ w: r.w, h: r.h, colorType: img.colorType, ch: img.ch, pix: out });
}
