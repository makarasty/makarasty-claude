export interface Rgba {
    width: number;
    height: number;
    data: Uint8Array;
}
export declare function decodePng(input: Uint8Array): Rgba;
export declare function encodePng({ width, height, data }: Rgba): Buffer;
