/**
 * 子どもの年齢・月齢の計算（写真の撮影日に何歳何か月だったか）。
 * 誕生日は「YYYY-MM-DD」の文字列で持つ（タイムゾーンの影響を受けないように）。
 */

export interface Age {
  years: number;
  months: number;
  /** 満月齢（0歳3か月なら 3、1歳2か月なら 14） */
  totalMonths: number;
  /** 生まれてからの日数 */
  days: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** 入力（2024-05-05、2024/5/5、20240505 など）を「YYYY-MM-DD」にする。正しくなければ null */
export function parseBirthday(input: string): string | null {
  const s = input.trim().replace(/[年月/.]/g, '-').replace(/日$/, '');
  const m = s.match(/^(\d{4})-?(\d{1,2})-?(\d{1,2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null; // 2/30 など
  if (y < 1900) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** 誕生日から見た、ある日時の年齢。生まれる前なら null */
export function ageAt(birthday: string, at: number): Age | null {
  const b = parseBirthday(birthday);
  if (!b || !Number.isFinite(at)) return null;
  const [by, bm, bd] = b.split('-').map(Number);
  const d = new Date(at);
  const y = d.getFullYear();
  const mo = d.getMonth() + 1;
  const day = d.getDate();
  const start = new Date(by, bm - 1, bd).getTime();
  const today = new Date(y, mo - 1, day).getTime();
  if (today < start) return null;
  let totalMonths = (y - by) * 12 + (mo - bm);
  if (day < bd) totalMonths--;
  const days = Math.round((today - start) / 86_400_000);
  return { years: Math.floor(totalMonths / 12), months: totalMonths % 12, totalMonths, days };
}

/** 「生後12日」「生後3か月」「1歳3か月」の形にする */
export function formatAge(age: Age | null): string | null {
  if (!age) return null;
  if (age.totalMonths === 0) return `生後${age.days}日`;
  if (age.years === 0) return `生後${age.months}か月`;
  return age.months === 0 ? `${age.years}歳` : `${age.years}歳${age.months}か月`;
}

/** 「2024年5月5日」の形にする */
export function formatBirthday(birthday: string): string {
  const [y, m, d] = birthday.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}
