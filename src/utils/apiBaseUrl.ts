type WindowWithCapacitor = Window & {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
  };
};

function isNativeCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const cap = (window as WindowWithCapacitor).Capacitor;
  if (!cap) {
    return false;
  }
  if (typeof cap.isNativePlatform === 'function') {
    return cap.isNativePlatform();
  }
  if (typeof cap.getPlatform === 'function') {
    return cap.getPlatform() !== 'web';
  }
  return false;
}

export function resolveApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL || '/api').trim();
  const normalized = configured.replace(/\/$/, '') || '/api';

  if (isNativeCapacitorRuntime()) {
    const nativeOverride = (
      import.meta.env.VITE_NATIVE_API_BASE_URL || ''
    ).trim();
    if (nativeOverride) {
      return nativeOverride.replace(/\/$/, '');
    }
    if (/^https?:\/\//i.test(normalized)) {
      return normalized;
    }
    return 'http://10.0.2.2:3001/api';
  }

  return normalized;
}

