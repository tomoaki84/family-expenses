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
import { GET as detail, PATCH } from './[id]/route';
import { POST as publish } from './[id]/publish/route';

const id = 'fca92426-83da-4c0d-a647-76f7b3809b63';
const context = { params: Promise.resolve({ id }) };
const updated_at = '2026-12-18T12:01:00.123456+00:00';

function request(method: string, body?: object) {
  return new Request('https://example.com/api/recipes', {
    method,
    headers: { Authorization: 'Bearer sample-token' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

describe('LIFF recipe API', () => {
  beforeEach(() => {
    vi.resetAllMocks();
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
    ]);
    expect(responses.map((response) => response.status)).toEqual([401, 401, 401, 401]);
    expect(verifyLiffIdToken.mock.calls).toEqual(Array(4).fill(['sample-token']));
    expect(createClient).not.toHaveBeenCalled();
  });

  it('sends the editable fields and exact revision to the atomic draft update', async () => {
    const payload = {
      title: 'ミートローフ', source_text: '', source_url: null, servings_text: '', memo: null,
      ingredients: [{ name: '鶏ひき肉', quantity_text: '200g', amount: 200, unit: 'g' }],
      steps: [{ body: '鶏ひき肉をこねる。' }],
    };
    rpc.mockResolvedValue({ data: { result: 'ok', updated_at }, error: null });
    const response = await PATCH(request('PATCH', { ...payload, status: 'published', updated_at }), context);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('change_recipe_draft', {
      recipe_id: id, expected_updated_at: updated_at, payload,
    });
  });

  it.each([['incomplete', 422], ['conflict', 409]])('maps publish result %s', async (result, status) => {
    rpc.mockResolvedValue({ data: { result }, error: null });
    const response = await publish(request('POST', { updated_at, title: 'クライアントからのタイトル' }), context);
    expect(response.status).toBe(status);
    expect(rpc).toHaveBeenCalledWith('change_recipe_draft', {
      recipe_id: id, expected_updated_at: updated_at, payload: null,
    });
  });
});
