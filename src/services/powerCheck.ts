/**
 * 解析を一時停止すべきかの確認（TECHNICAL_DESIGN 7.3「低バッテリーの場合は一時停止」）。
 * - 充電していなくて、残り 15% 未満
 * - 省電力モード（低電力モード）中
 * 端末の温度は Expo から取得できないため、MVP では見ていない（SPEC_NOTES.md）。
 * ブラウザなど、バッテリーの情報が取れない環境では止めない。
 */
import * as Battery from 'expo-battery';

export const LOW_BATTERY_LEVEL = 0.15;

export function pauseReasonFor(info: { level: number; charging: boolean; lowPowerMode: boolean }): string | null {
  if (info.lowPowerMode) return '省電力モードのため一時停止しています';
  if (!info.charging && info.level >= 0 && info.level < LOW_BATTERY_LEVEL) return 'バッテリー残量が少ないため一時停止しています';
  return null;
}

export async function checkPower(): Promise<string | null> {
  try {
    if (!(await Battery.isAvailableAsync())) return null;
    const [level, state, lowPowerMode] = await Promise.all([
      Battery.getBatteryLevelAsync(),
      Battery.getBatteryStateAsync(),
      Battery.isLowPowerModeEnabledAsync(),
    ]);
    const charging = state === Battery.BatteryState.CHARGING || state === Battery.BatteryState.FULL;
    return pauseReasonFor({ level, charging, lowPowerMode });
  } catch {
    return null;
  }
}
