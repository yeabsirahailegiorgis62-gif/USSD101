/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_NAME?: string;
  readonly VITE_APP_MODE?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_API_PROXY_TARGET?: string;
  readonly VITE_USSD_CODE?: string;
  readonly VITE_USSD_SESSION_TIMEOUT_MS?: string;
  readonly VITE_USSD_LOADING_DURATION_MS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

