import {Capacitor} from '@capacitor/core';
import {Haptics, ImpactStyle, NotificationType} from '@capacitor/haptics';

export async function triggerAlertHaptic(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Haptics.notification({type: NotificationType.Warning}).catch(() => undefined);
    return;
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate([120, 80, 120]);
  }
}

export async function triggerImpactHaptic(
  style: 'light' | 'medium' | 'heavy' = 'medium'
): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const mapped =
      style === 'heavy'
        ? ImpactStyle.Heavy
        : style === 'light'
          ? ImpactStyle.Light
          : ImpactStyle.Medium;
    await Haptics.impact({style: mapped}).catch(() => undefined);
    return;
  }
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    navigator.vibrate(style === 'heavy' ? 40 : 18);
  }
}

export async function triggerSuccessHaptic(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Haptics.notification({type: NotificationType.Success}).catch(() => undefined);
  }
}
