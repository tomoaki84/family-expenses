interface LiffSdk {
  init(options: { liffId: string }): Promise<void>;
  getIDToken(): string | null;
}

const LIFF_SDK_URL = 'https://static.line-scdn.net/liff/edge/versions/2.31.1/sdk.js';
let initialization: Promise<LiffSdk> | undefined;

async function initializeLiff(): Promise<LiffSdk> {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  if (!liffId) throw new Error('レシピのLIFF接続設定がありません。');

  const browser = window as Window & { liff?: LiffSdk };
  if (!browser.liff) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = LIFF_SDK_URL;
      const timer = window.setTimeout(fail, 15000);

      function fail() {
        window.clearTimeout(timer);
        script.remove();
        reject(new Error('LIFF SDKを読み込めませんでした。'));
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
  if (!liff) throw new Error('LIFF SDKを初期化できませんでした。');
  try {
    await liff.init({ liffId });
    return liff;
  } catch {
    throw new Error('LINEとの接続に失敗しました。LIFFを開き直してください。');
  }
}

export async function recipeRequest<T>(path = '', method = 'GET', body?: object): Promise<T> {
  initialization ??= initializeLiff().catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });

  const liff = await initialization;
  const token = liff.getIDToken();
  if (!token) throw new Error('LINEアプリのLIFFリンクからレシピを開いてください。');

  const response = await fetch(`/api/recipes${path}`, {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error ?? 'レシピの通信に失敗しました。');
  return result as T;
}
