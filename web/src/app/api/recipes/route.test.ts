import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient, rpc, verifyLiffIdToken } = vi.hoisted(() => ({
  createClient: vi.fn(),
  rpc: vi.fn(),
  verifyLiffIdToken: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));
vi.mock('../../../lib/auth', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../lib/auth')>(),
  verifyLiffIdToken,
}));

import { GET as list } from './route';
import { DELETE, GET as detail, PATCH } from './[id]/route';
import { POST as publish } from './[id]/publish/route';
import { PUT as photo } from './[id]/photo/route';
import { GET as webMode } from '../web-mode/route';

const id = 'fca92426-83da-4c0d-a647-76f7b3809b63';
const context = { params: Promise.resolve({ id }) };
const updated_at = '2026-12-18T12:01:00.123456+00:00';
const newVersion = '2026-12-18T12:01:00.123457+00:00';
const payload = {
  title: 'ミートローフ',
  source_text: '料理ノート',
  source_url: 'https://example.com/recipe',
  servings_text: '4人分',
  memo: '冷ましてから切る。',
  ingredients: [{ name: '鶏ひき肉', quantity_text: '約200g', amount: 200, unit: 'g' }],
  steps: [{ body: '鶏ひき肉をこねる。' }],
};

function request(method: string, body?: object, headers: Record<string, string> = { Authorization: 'Bearer sample-token' }) {
  return new Request('https://example.com/api/recipes', {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

function mockDeletion() {
  const eq = vi.fn().mockResolvedValue({ error: null });
  const deleteRows = vi.fn().mockReturnValue({ eq });
  const from = vi.fn().mockReturnValue({ delete: deleteRows });
  const listFiles = vi.fn().mockResolvedValue({ data: [], error: null });
  const remove = vi.fn().mockResolvedValue({ error: null });
  const storageFrom = vi.fn().mockReturnValue({ list: listFiles, remove });
  createClient.mockReturnValue({ from, storage: { from: storageFrom } });
  return { eq, deleteRows, from, listFiles, remove, storageFrom };
}

describe('browser recipe API', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('LOCAL_WEB_MODE', undefined);
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sample-service-role-key');
    verifyLiffIdToken.mockResolvedValue('allowed-line-user');
    createClient.mockReturnValue({ rpc });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('verifies LIFF credentials before opening the database for every endpoint', async () => {
    verifyLiffIdToken.mockResolvedValue(null);
    const responses = await Promise.all([
      list(request('GET')),
      detail(request('GET'), context),
      PATCH(request('PATCH', { updated_at }), context),
      publish(request('POST', { updated_at }), context),
      DELETE(request('DELETE'), context),
    ]);
    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401, 401]);
    expect(verifyLiffIdToken.mock.calls).toEqual(Array(5).fill(['sample-token']));
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, undefined],
    ['false', undefined],
    ['true', '1'],
  ])('requires LIFF with LOCAL_WEB_MODE=%s and VERCEL=%s', async (mode, vercel) => {
    vi.stubEnv('LOCAL_WEB_MODE', mode);
    vi.stubEnv('VERCEL', vercel);
    verifyLiffIdToken.mockResolvedValue(null);
    const responses = await Promise.all([
      list(request('GET', undefined, {})),
      detail(request('GET', undefined, {}), context),
      PATCH(request('PATCH', { ...payload, updated_at }, {}), context),
      publish(request('POST', { updated_at }, {}), context),
      DELETE(request('DELETE', undefined, {}), context),
      photo(request('PUT', undefined, {}), context),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
    }
    expect(createClient).not.toHaveBeenCalled();
    expect(await webMode().json()).toEqual({ localWebMode: false });
  });

  it('allows listing, reading, editing, publishing, and deleting without credentials in local mode', async () => {
    vi.stubEnv('LOCAL_WEB_MODE', 'true');
    const config = webMode();
    expect(config.headers.get('Cache-Control')).toBe('no-store');
    expect(await config.json()).toEqual({ localWebMode: true });

    const recipe = { id, status: 'draft', photo_url: null, updated_at, ...payload };
    const query = {
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockReturnThis(),
      returns: vi.fn().mockResolvedValue({ data: [recipe], error: null }),
      overrideTypes: vi.fn().mockResolvedValue({ data: recipe, error: null }),
    };
    createClient.mockReturnValue({ from: () => query, rpc });
    expect(await (await list(request('GET', undefined, {}))).json()).toEqual({ recipes: [recipe] });
    expect(await (await detail(request('GET', undefined, {}), context)).json()).toEqual({ recipe });

    rpc.mockResolvedValue({ data: { result: 'ok', updated_at: newVersion }, error: null });
    const headers = { 'Sec-Fetch-Site': 'same-origin' };
    expect((await PATCH(request('PATCH', { ...payload, updated_at }, headers), context)).status).toBe(200);
    expect((await publish(request('POST', { updated_at }, headers), context)).status).toBe(200);
    mockDeletion();
    expect((await DELETE(request('DELETE', undefined, headers), context)).status).toBe(200);
    expect(verifyLiffIdToken).not.toHaveBeenCalled();
  });

  it.each([
    { 'Sec-Fetch-Site': 'cross-site' },
    { Origin: 'https://other.example.com' },
  ] as Record<string, string>[])('rejects cross-origin local writes with %j', async (headers) => {
    vi.stubEnv('LOCAL_WEB_MODE', 'true');
    expect((await publish(request('POST', { updated_at }, headers), context)).status).toBe(403);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('deletes by recipe ID without filtering by status and removes photos in its folder', async () => {
    const { eq, deleteRows, from, listFiles, remove, storageFrom } = mockDeletion();
    const photo = 'fca92426-83da-4c0d-a647-76f7b3809b64.webp';
    const olderPhoto = 'fca92426-83da-4c0d-a647-76f7b3809b65.webp';
    listFiles.mockResolvedValue({ data: [{ name: photo }, { name: olderPhoto }], error: null });

    const response = await DELETE(request('DELETE'), { params: Promise.resolve({ id: id.toUpperCase() }) });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true });
    expect(from).toHaveBeenCalledExactlyOnceWith('recipes');
    expect(deleteRows).toHaveBeenCalledOnce();
    expect(eq).toHaveBeenCalledExactlyOnceWith('id', id.toUpperCase());
    expect(storageFrom).toHaveBeenCalledExactlyOnceWith('recipe-photos');
    expect(listFiles).toHaveBeenCalledExactlyOnceWith(id, { limit: 100 });
    expect(remove).toHaveBeenCalledExactlyOnceWith([`${id}/${photo}`, `${id}/${olderPhoto}`]);
  });

  it('accepts deletion when the folder is empty, including repeated requests', async () => {
    const { remove } = mockDeletion();

    expect((await DELETE(request('DELETE'), context)).status).toBe(200);
    expect((await DELETE(request('DELETE'), context)).status).toBe(200);
    expect(remove).not.toHaveBeenCalled();
  });

  it('removes remaining photos after deleting a full page', async () => {
    const { listFiles, remove } = mockDeletion();
    const files = Array.from({ length: 101 }, (_, index) => ({
      name: `fca92426-83da-4c0d-a647-${String(index).padStart(12, '0')}.webp`,
    }));
    listFiles
      .mockResolvedValueOnce({ data: files.slice(0, 100), error: null })
      .mockResolvedValueOnce({ data: files.slice(100), error: null });

    expect((await DELETE(request('DELETE'), context)).status).toBe(200);
    expect(listFiles.mock.calls).toEqual([[id, { limit: 100 }], [id, { limit: 100 }]]);
    expect(remove.mock.calls.flat(2)).toEqual(files.map(({ name }) => `${id}/${name}`));
  });

  it('rejects invalid IDs without deleting either rows or files', async () => {
    const { from, storageFrom } = mockDeletion();
    const response = await DELETE(request('DELETE'), { params: Promise.resolve({ id: 'invalid-id' }) });
    expect(response.status).toBe(404);
    expect(from).not.toHaveBeenCalled();
    expect(storageFrom).not.toHaveBeenCalled();
  });

  it('leaves photos intact when database deletion fails', async () => {
    const { eq, storageFrom } = mockDeletion();
    eq.mockResolvedValue({ error: new Error('database unavailable') });

    expect((await DELETE(request('DELETE'), context)).status).toBe(500);
    expect(storageFrom).not.toHaveBeenCalled();
  });

  it('reports a Storage failure and retries cleanup using the same recipe ID', async () => {
    const { eq, listFiles, remove } = mockDeletion();
    const photo = 'fca92426-83da-4c0d-a647-76f7b3809b64.webp';
    listFiles.mockResolvedValue({ data: [{ name: photo }], error: null });
    remove.mockResolvedValueOnce({ error: new Error('storage unavailable') });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await DELETE(request('DELETE'), context);
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: '写真の削除に失敗しました。もう一度「削除」を押してください。' });
      expect((await DELETE(request('DELETE'), context)).status).toBe(200);
      expect(eq.mock.calls).toEqual([['id', id], ['id', id]]);
      expect(remove.mock.calls).toEqual([[[`${id}/${photo}`]], [[`${id}/${photo}`]]]);
    } finally {
      log.mockRestore();
    }
  });

  it.each(['draft', 'published'])('allows LIFF edits without applying a requested status of %s', async (status) => {
    rpc.mockResolvedValue({ data: { result: 'ok', updated_at: newVersion }, error: null });
    const response = await PATCH(request('PATCH', { ...payload, status, draft_only: true, updated_at }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated_at: newVersion });
    expect(rpc).toHaveBeenCalledWith('change_recipe', {
      recipe_id: id, expected_updated_at: updated_at, payload, draft_only: false,
    });
  });

  it('returns 409 when the edit revision is stale', async () => {
    rpc.mockResolvedValue({ data: { result: 'conflict' }, error: null });
    const response = await PATCH(request('PATCH', { ...payload, updated_at }), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'レシピは更新されています。一覧から開き直してください。' });
    expect(rpc).toHaveBeenCalledWith('change_recipe', {
      recipe_id: id, expected_updated_at: updated_at, payload, draft_only: false,
    });
  });

  it.each([['ok', 200], ['incomplete', 422], ['conflict', 409]])('maps publish result %s', async (result, status) => {
    rpc.mockResolvedValue({ data: { result, updated_at: newVersion }, error: null });
    const response = await publish(request('POST', { updated_at, title: 'クライアントからのタイトル' }), context);
    expect(response.status).toBe(status);
    expect(rpc).toHaveBeenCalledWith('change_recipe', {
      recipe_id: id, expected_updated_at: updated_at, payload: null, draft_only: true,
    });
  });
});
