/** アプリ内のアイコン（線の太さ・角の丸さをそろえた、オリジナルの線画） */
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { colors } from '../theme';

export type IconName = 'home' | 'photos' | 'album' | 'sparkle' | 'settings' | 'search' | 'back';

export function Icon({ name, size = 24, color = colors.text, filled = false }: { name: IconName; size?: number; color?: string; filled?: boolean }) {
  const fill = filled ? color : 'none';
  const common = { stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'home' && (
        <>
          <Path d="M3.5 11 12 4l8.5 7" {...common} fill="none" />
          <Path d="M5.5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5" {...common} fill={filled ? colors.primarySoft : 'none'} />
          <Path d="M10 20.5v-5h4v5" {...common} fill="none" />
        </>
      )}
      {name === 'photos' && (
        <>
          <Rect x="3" y="4.5" width="18" height="15" rx="3" {...common} fill={filled ? colors.primarySoft : 'none'} />
          <Circle cx="8.5" cy="9.5" r="1.8" {...common} fill={fill} />
          <Path d="m4 17.5 5-5 3.5 3.5 2.5-2.5 5 4.5" {...common} fill="none" />
        </>
      )}
      {name === 'album' && (
        <>
          <Rect x="4.5" y="3" width="15" height="18" rx="2.5" {...common} fill={filled ? colors.primarySoft : 'none'} />
          <Path d="M8.5 3v18" {...common} />
          <Path d="M14 9.2c.9-1.4 3-.9 3 .7 0 1.4-1.8 2.5-3 3.4-1.2-.9-3-2-3-3.4 0-1.6 2.1-2.1 3-.7Z" {...common} strokeWidth={1.6} fill={fill} />
        </>
      )}
      {name === 'sparkle' && (
        <>
          <Path d="M11 3.5c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6Z" {...common} fill={filled ? colors.star : 'none'} />
          <Path d="M18.5 15c.3 1.6 1 2.3 2.5 2.5-1.5.3-2.2 1-2.5 2.5-.3-1.5-1-2.2-2.5-2.5 1.5-.2 2.2-.9 2.5-2.5Z" {...common} strokeWidth={1.6} fill={filled ? colors.star : 'none'} />
        </>
      )}
      {name === 'settings' && (
        <>
          <Path
            d="M12 3.5l1.6 1.9 2.4-.6.6 2.4 2.4.9-.6 2.4 1.6 1.5-1.6 1.5.6 2.4-2.4.9-.6 2.4-2.4-.6L12 20.5l-1.6-1.9-2.4.6-.6-2.4-2.4-.9.6-2.4L4 12l1.6-1.5-.6-2.4 2.4-.9.6-2.4 2.4.6Z"
            {...common}
            fill={filled ? colors.primarySoft : 'none'}
          />
          <Circle cx="12" cy="12" r="3" {...common} fill="none" />
        </>
      )}
      {name === 'search' && (
        <>
          <Circle cx="10.5" cy="10.5" r="6" {...common} fill="none" />
          <Path d="m15 15 5 5" {...common} />
        </>
      )}
      {name === 'back' && <Path d="M15 5 8 12l7 7" {...common} strokeWidth={2.6} fill="none" />}
    </Svg>
  );
}
