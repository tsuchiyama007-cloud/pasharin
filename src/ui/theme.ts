/** 色・大きさの決まり。画面ごとに色を直接書かず、ここから使う */
export const colors = {
  background: '#FFF7F2',
  surface: '#FFFFFF',
  surfaceAlt: '#FFE6DC',
  primary: '#E8695C',
  primaryDark: '#C9503F',
  primarySoft: '#FBD9D2',
  accent: '#3E9C8F',
  accentSoft: '#D6EFEA',
  star: '#F2B33D',
  text: '#3B302C',
  textSub: '#7A6A63',
  border: '#F1DED5',
  warning: '#B7791F',
  warningSoft: '#FFF1D6',
  danger: '#C2413A',
  dangerSoft: '#FCE3E1',
  placeholder: '#F6E8E1',
  overlay: 'rgba(43, 30, 25, 0.45)',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 14, lg: 20, pill: 999 } as const;
export const font = { xs: 12, sm: 13, md: 15, lg: 17, xl: 20, xxl: 26 } as const;

/** 押せる部分の最小の大きさ（アクセシビリティ） */
export const MIN_TOUCH = 44;

export const shadow = {
  shadowColor: '#7A4A35',
  shadowOpacity: 0.08,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 3 },
  elevation: 2,
} as const;
