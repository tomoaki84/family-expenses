interface LiffSdk {
  init(options: { liffId: string }): Promise<void>;
  getIDToken(): string | null;
  isInClient?(): boolean;
}

const LIFF_SDK_URL = 'https://static.line-scdn.net/liff/edge/versions/2.31.1/sdk.js';
let initialization: Promise<LiffSdk> | undefined;

async function initializeLiff(): Promise<LiffSdk> {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  if (!liffId) throw new Error('レシピのLIFF接続設定がありません。（NEXT_PUBLIC_LIFF_ID: 未設定）');

  const idFormat = /^\d+-[A-Za-z0-9]+$/.test(liffId) ? '数字-英数字' : '数字-英数字の形式と不一致';
  const browser = window as Window & { liff?: LiffSdk };
  if (!browser.liff) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = LIFF_SDK_URL;
      const timer = window.setTimeout(fail, 15000);

      function fail() {
        window.clearTimeout(timer);
        script.remove();
        reject(new Error(`LIFF SDKを読み込めませんでした。（NEXT_PUBLIC_LIFF_ID: ${idFormat}、window.liff: なし）`));
      }

      script.onload = () => {
        window.clearTimeout(timer);
        resolve();
      };
      script.onerror = fail;
      document.head.append(script);
    });
  }

  const liff = browser.liff;
  if (!liff) {
    throw new Error(`LIFF SDKを初期化できませんでした。（NEXT_PUBLIC_LIFF_ID: ${idFormat}、window.liff: なし）`);
  }

  let inClient = '取得不可';
  try {
    if (typeof liff.isInClient === 'function') inClient = String(liff.isInClient());
  } catch {
    // 診断情報を取得できなくても、初期化は続ける。
  }

  try {
    await liff.init({ liffId });
    return liff;
  } catch (error: unknown) {
    const details = typeof error === 'object' && error !== null
      ? error as { code?: unknown; message?: unknown }
      : undefined;
    const code = typeof details?.code === 'string' || typeof details?.code === 'number'
      ? details.code
      : '取得不可';
    const message = typeof details?.message === 'string' ? details.message : error;
    throw new Error(
      'LINEとの接続に失敗しました。LIFFを開き直してください。' +
      `（code: ${code}、message: ${typeof message === 'string' && message ? message : '取得不可'}、` +
      `NEXT_PUBLIC_LIFF_ID: ${idFormat}、window.liff: あり、liff.isInClient(): ${inClient}）`,
    );
  }
}

let webMode: Promise<boolean> | undefined;

function getLocalWebMode() {
  webMode ??= fetch('/api/web-mode', { cache: 'no-store' })
    .then(async (response) => {
      if (!response.ok) throw new Error('Web mode unavailable');
      const config = await response.json();
      return config.localWebMode === true;
    })
    .catch(() => {
      webMode = undefined;
      return false;
    });
  return webMode;
}

async function getRecipeToken() {
  initialization ??= initializeLiff().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });

  const liff = await initialization;
  const token = liff.getIDToken();
  if (!token) throw new Error('LINEアプリのLIFFリンクからレシピを開いてください。');

  return token;
}

export async function recipeRequest<T>(path = '', method = 'GET', body?: object, headers?: Record<string, string>): Promise<T> {
  const token = await getLocalWebMode() ? null : await getRecipeToken();
  const isPhoto = body instanceof File;
  const response = await fetch(`/api/recipes${path}`, {
    method,
    cache: 'no-store',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': isPhoto ? body.type : 'application/json' } : {}),
      ...headers,
    },
    body: isPhoto ? body : body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'レシピの通信に失敗しました。');
  return result as T;
}
