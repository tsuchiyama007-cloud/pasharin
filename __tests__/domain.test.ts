import { base64ToBytes } from '../src/domain/base64';
import { formatDateTime, groupByDate, groupKey, groupTitle } from '../src/domain/dateGrouping';
import { parseExifDateTime, readExifDate } from '../src/domain/exifDate';
import { toPermissionState } from '../src/data/photos/permission';
import { pauseReasonFor } from '../src/services/powerCheck';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

describe('日付でまとめる', () => {
  test('日・月・年のキーと見出し', () => {
    const t = at(2026, 11, 30, 9);
    expect(groupKey(t, 'day')).toBe('2026-11-30');
    expect(groupKey(t, 'month')).toBe('2026-11');
    expect(groupKey(t, 'year')).toBe('2026');
    expect(groupKey(null, 'day')).toBe('unknown');
    expect(groupKey(NaN, 'day')).toBe('unknown');
    expect(groupTitle('2026-11-30')).toBe('2026年11月30日（月）');
    expect(groupTitle('2026-11')).toBe('2026年11月');
    expect(groupTitle('2026')).toBe('2026年');
    expect(groupTitle('unknown')).toBe('日付不明');
  });

  test('並び順を保ってまとめ、ページの境目で見出しが二重にならない', () => {
    const items = [at(2026, 11, 30, 18), at(2026, 11, 30, 9), at(2026, 11, 2), at(2026, 10, 5), null].map((createdAt, i) => ({ i, createdAt }));
    const page1 = groupByDate(items.slice(0, 2), 'month');
    const all = groupByDate(items.slice(2), 'month', page1);
    expect(all.map((g) => [g.key, g.items.map((x) => x.i)])).toEqual([
      ['2026-11', [0, 1, 2]],
      ['2026-10', [3]],
      ['unknown', [4]],
    ]);
    expect(page1[0].items).toHaveLength(2); // 前回の結果は書き換えない
  });

  test('日時の表示', () => {
    expect(formatDateTime(new Date(2026, 0, 5, 7, 3).getTime())).toBe('2026年1月5日 07:03');
    expect(formatDateTime(null)).toBe('日付不明');
  });
});

describe('base64', () => {
  test('ふつうの形・URL セーフ形・data URL を読める', () => {
    expect(Array.from(base64ToBytes('AAEC/w=='))).toEqual([0, 1, 2, 255]);
    expect(Array.from(base64ToBytes('AAEC_w'))).toEqual([0, 1, 2, 255]);
    expect(Array.from(base64ToBytes('data:image/jpeg;base64,aGk='))).toEqual([104, 105]);
    expect(Buffer.from(base64ToBytes(Buffer.from('ぱしゃりん').toString('base64'))).toString()).toBe('ぱしゃりん');
    expect(() => base64ToBytes('ab$c')).toThrow();
  });
});

/** テスト用：EXIF 付きの最小の JPEG を作る */
function jpegWithExif(tags: { tag: number; value: string }[], exifIfdTags: { tag: number; value: string }[], littleEndian = true): ArrayBuffer {
  const parts: number[] = [];
  const u16 = (v: number) => (littleEndian ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff]);
  const u32 = (v: number) => (littleEndian ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0)).concat(0);
  // TIFF：ヘッダー(8) → IFD0 → Exif IFD → 文字列
  const ifd0Entries = tags.length + (exifIfdTags.length ? 1 : 0);
  const ifd0Size = 2 + ifd0Entries * 12 + 4;
  const exifIfdSize = exifIfdTags.length ? 2 + exifIfdTags.length * 12 + 4 : 0;
  let dataAt = 8 + ifd0Size + exifIfdSize;
  const data: number[] = [];
  const entry = (tag: number, value: string) => {
    const bytes = ascii(value);
    const e = [...u16(tag), ...u16(2), ...u32(bytes.length), ...u32(dataAt)];
    data.push(...bytes);
    dataAt += bytes.length;
    return e;
  };
  const tiff: number[] = [...(littleEndian ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8)];
  tiff.push(...u16(ifd0Entries));
  for (const t of tags) tiff.push(...entry(t.tag, t.value));
  if (exifIfdTags.length) tiff.push(...u16(0x8769), ...u16(4), ...u32(1), ...u32(8 + ifd0Size));
  tiff.push(...u32(0));
  if (exifIfdTags.length) {
    tiff.push(...u16(exifIfdTags.length));
    for (const t of exifIfdTags) tiff.push(...entry(t.tag, t.value));
    tiff.push(...u32(0));
  }
  tiff.push(...data);
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  parts.push(0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0); // APP0（中身なし）
  parts.push(0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 0xff, ...app1);
  parts.push(0xff, 0xda, 0, 2, 0xff, 0xd9);
  return new Uint8Array(parts).buffer;
}

describe('EXIF の撮影日時', () => {
  test('DateTimeOriginal を優先して読む（リトル／ビッグエンディアン）', () => {
    for (const le of [true, false]) {
      const buf = jpegWithExif([{ tag: 0x0132, value: '2020:01:01 00:00:00' }], [{ tag: 0x9003, value: '2026:11:29 10:12:05' }], le);
      expect(readExifDate(buf)).toBe(new Date(2026, 10, 29, 10, 12, 5).getTime());
    }
  });

  test('DateTimeOriginal がなければ DateTime を読む', () => {
    const buf = jpegWithExif([{ tag: 0x0132, value: '2024:02:29 23:59:59' }], []);
    expect(readExifDate(buf)).toBe(new Date(2024, 1, 29, 23, 59, 59).getTime());
  });

  test('JPEG でない・EXIF がない・壊れている → null', () => {
    expect(readExifDate(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toBeNull();
    expect(readExifDate(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]).buffer)).toBeNull();
    const broken = new Uint8Array(jpegWithExif([], [{ tag: 0x9003, value: '2026:11:29 10:12:05' }])).slice(0, 30);
    expect(readExifDate(broken.buffer)).toBeNull();
    expect(readExifDate(new ArrayBuffer(0))).toBeNull();
  });

  test('日時の文字列', () => {
    expect(parseExifDateTime('0000:00:00 00:00:00')).toBeNull();
    expect(parseExifDateTime('abc')).toBeNull();
    expect(parseExifDateTime(null)).toBeNull();
  });
});

describe('写真の許可状態', () => {
  test('OS の返事を変換する', () => {
    expect(toPermissionState({ status: 'granted', accessPrivileges: 'all' })).toBe('granted');
    expect(toPermissionState({ status: 'granted' })).toBe('granted');
    expect(toPermissionState({ status: 'granted', accessPrivileges: 'limited' })).toBe('limited');
    expect(toPermissionState({ status: 'denied', accessPrivileges: 'none' })).toBe('denied');
    expect(toPermissionState({ status: 'undetermined' })).toBe('undetermined');
  });
});

describe('解析の一時停止（バッテリー）', () => {
  test.each([
    [{ level: 0.1, charging: false, lowPowerMode: false }, 'バッテリー'],
    [{ level: 0.1, charging: true, lowPowerMode: false }, null],
    [{ level: 0.8, charging: false, lowPowerMode: true }, '省電力'],
    [{ level: 0.8, charging: false, lowPowerMode: false }, null],
    [{ level: -1, charging: false, lowPowerMode: false }, null],
  ])('%j → %s', (info, expected) => {
    const r = pauseReasonFor(info);
    if (expected === null) expect(r).toBeNull();
    else expect(r).toContain(expected);
  });
});
