// jpeg-js のデコーダーだけを読み込むための型（本体の index は Buffer を使うエンコーダーも含むため）
declare module 'jpeg-js/lib/decoder' {
  export default function decode(
    data: Uint8Array | ArrayLike<number>,
    opts: { useTArray: true; formatAsRGBA?: boolean; maxMemoryUsageInMB?: number },
  ): { width: number; height: number; data: Uint8Array };
}
