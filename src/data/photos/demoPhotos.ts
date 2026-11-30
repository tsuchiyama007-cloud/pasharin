/**
 * ブラウザ版の「お試し写真」の一覧（public/demo/ の画像）。架空のイラスト風の写真で、実在の人物は写っていない。
 * 品質チェックの動作確認ができるよう、わざとぼかした・暗くした・明るくした写真を混ぜている（expect）。
 * 撮影日時は端末のタイムゾーンの時刻として扱う。
 */
export interface DemoPhoto {
  file: string;
  createdAt: number;
  width: number;
  height: number;
  /** 品質チェックで期待する判定（テスト用） */
  expect: 'ok' | 'blur' | 'dark' | 'bright';
}

const at = (s: string) => new Date(s).getTime();

export const DEMO_PHOTOS: DemoPhoto[] = [
  { file: '2026-11-29_park_01.jpg', createdAt: at('2026-11-29T10:12:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-11-29_park_02.jpg', createdAt: at('2026-11-29T10:12:02'), width: 1024, height: 768, expect: 'blur' },
  { file: '2026-11-29_park_03.jpg', createdAt: at('2026-11-29T10:40:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-11-23_cake_01.jpg', createdAt: at('2026-11-23T18:30:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-11-23_cake_02.jpg', createdAt: at('2026-11-23T18:31:00'), width: 1024, height: 768, expect: 'dark' },
  { file: '2026-11-23_balloons_01.jpg', createdAt: at('2026-11-23T18:45:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-11-03_park_04.jpg', createdAt: at('2026-11-03T13:05:00'), width: 1024, height: 768, expect: 'bright' },
  { file: '2026-11-03_park_05.jpg', createdAt: at('2026-11-03T13:20:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-10-12_beach_01.jpg', createdAt: at('2026-10-12T11:00:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-10-12_beach_02.jpg', createdAt: at('2026-10-12T11:00:03'), width: 1024, height: 768, expect: 'blur' },
  { file: '2026-10-12_beach_03.jpg', createdAt: at('2026-10-12T15:10:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-08-15_balloons_02.jpg', createdAt: at('2026-08-15T16:00:00'), width: 1024, height: 768, expect: 'ok' },
  { file: '2026-08-15_balloons_03.jpg', createdAt: at('2026-08-15T19:30:00'), width: 1024, height: 768, expect: 'dark' },
  { file: '2025-12-24_cake_03.jpg', createdAt: at('2025-12-24T19:00:00'), width: 1024, height: 768, expect: 'ok' },
];
