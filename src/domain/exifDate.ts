/**
 * JPEG の EXIF から撮影日時（DateTimeOriginal）を読む。ブラウザ版で、選んだファイルの撮影日を知るために使う。
 * （スマホアプリ版は OS が撮影日時を教えてくれるので使わない）
 *
 * EXIF の日時にはタイムゾーンがないため、端末のタイムゾーンの時刻として扱う。
 * 読めないとき（PNG・EXIF なし・壊れている）は null を返す。
 */

const TAG_EXIF_IFD = 0x8769;
const TAG_DATETIME = 0x0132;
const TAG_DATETIME_ORIGINAL = 0x9003;

export function readExifDate(buffer: ArrayBuffer): number | null {
  try {
    const view = new DataView(buffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null; // JPEG ではない
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      const size = view.getUint16(offset + 2);
      if ((marker & 0xff00) !== 0xff00 || size < 2) return null;
      if (marker === 0xffe1 && isExifHeader(view, offset + 4)) {
        return readTiff(view, offset + 10, Math.min(view.byteLength, offset + 2 + size));
      }
      if (marker === 0xffda) return null; // 画像データが始まった
      offset += 2 + size;
    }
    return null;
  } catch {
    return null;
  }
}

function isExifHeader(view: DataView, at: number): boolean {
  return at + 6 <= view.byteLength && view.getUint32(at) === 0x45786966 && view.getUint16(at + 4) === 0; // "Exif\0\0"
}

function readTiff(view: DataView, tiff: number, end: number): number | null {
  const order = view.getUint16(tiff);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const le = order === 0x4949;
  const u16 = (o: number) => view.getUint16(o, le);
  const u32 = (o: number) => view.getUint32(o, le);

  const readIfd = (ifd: number): Map<number, number> => {
    const tags = new Map<number, number>();
    if (ifd + 2 > end) return tags;
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const e = ifd + 2 + i * 12;
      if (e + 12 > end) break;
      tags.set(u16(e), e);
    }
    return tags;
  };
  const readAscii = (entry: number): string | null => {
    const len = u32(entry + 4);
    const at = len > 4 ? tiff + u32(entry + 8) : entry + 8;
    if (at + len > end) return null;
    let s = '';
    for (let i = 0; i < len; i++) {
      const c = view.getUint8(at + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };

  const ifd0 = readIfd(tiff + u32(tiff + 4));
  const exifPtr = ifd0.get(TAG_EXIF_IFD);
  if (exifPtr != null) {
    const exif = readIfd(tiff + u32(exifPtr + 8));
    const original = exif.get(TAG_DATETIME_ORIGINAL);
    if (original != null) {
      const t = parseExifDateTime(readAscii(original));
      if (t != null) return t;
    }
  }
  const dt = ifd0.get(TAG_DATETIME);
  return dt != null ? parseExifDateTime(readAscii(dt)) : null;
}

/** "2026:11:30 14:05:09" → ミリ秒（端末のタイムゾーン） */
export function parseExifDateTime(s: string | null): number | null {
  const m = s?.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [y, mo, d, h, mi, se] = m.slice(1).map(Number);
  if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const t = new Date(y, mo - 1, d, h, mi, se).getTime();
  return Number.isFinite(t) ? t : null;
}
