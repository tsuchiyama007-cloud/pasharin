/** マスコット（レンズが顔になったカメラ）と、飾りの部品 */
import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { colors } from '../theme';

const MASCOT = require('../../../assets/mascot.png');

export function Mascot({ size = 96, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width: size, height: size }, style]} accessible={false}>
      <Image source={MASCOT} style={StyleSheet.absoluteFill} contentFit="contain" />
    </View>
  );
}

/** やわらかい波と水玉（ホームの上の飾り） */
export function SoftWave({ height = 28, color = colors.background }: { height?: number; color?: string }) {
  return (
    <Svg width="100%" height={height} viewBox="0 0 400 28" preserveAspectRatio="none" style={{ marginTop: -1 }}>
      <Path d="M0 0h400v10c-50 14-100 16-150 8S120 2 70 10 15 22 0 18Z" fill={colors.surfaceAlt} />
      <Path d="M0 18c15 4 40-2 70-8s100 0 180 8 100 6 150-8v18H0Z" fill={color} />
    </Svg>
  );
}

/** 小さな飾りのきらきら */
export function Sparkle({ size = 14, color = colors.star }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d="M12 1c.8 5.6 3.4 8.2 9 9-5.6.8-8.2 3.4-9 9-.8-5.6-3.4-8.2-9-9 5.6-.8 8.2-3.4 9-9Z" fill={color} />
    </Svg>
  );
}

export function Dots() {
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
      {[
        [8, 22, 5],
        [22, 70, 3],
        [46, 18, 3],
        [62, 78, 4],
        [88, 30, 6],
        [94, 82, 3],
      ].map(([x, y, r], i) => (
        <Circle key={i} cx={`${x}%`} cy={`${y}%`} r={r} fill="#FFFFFF" opacity={0.7} />
      ))}
    </Svg>
  );
}
