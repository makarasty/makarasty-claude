export interface DiffBox {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface DiffResult {
    changed: number;
    share: number;
    boxes: DiffBox[];
    mask: Uint8Array;
}
/** Changed-pixel mask plus boxes of 16px cells joined when they touch. Pure, for the test. */
export declare function diffImages(a: Uint8Array, b: Uint8Array, width: number, height: number, tolerance?: number): DiffResult;
