/** OS の許可の返事を、アプリの許可状態に変換する */
import type { PhotoPermissionState } from '../../domain/types';

export function toPermissionState(r: { status: string; accessPrivileges?: 'all' | 'limited' | 'none' }): PhotoPermissionState {
  if (r.status === 'granted') return r.accessPrivileges === 'limited' ? 'limited' : 'granted';
  if (r.status === 'denied') return 'denied';
  return 'undetermined';
}
