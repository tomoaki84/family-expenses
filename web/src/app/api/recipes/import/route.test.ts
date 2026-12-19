import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient, rpc } = vi.hoisted(() => ({ createClient: vi.fn(), rpc: vi.fn() }));

vi.mock('server-only', () => ({}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { POST } from './route';

const URL = 'https://example.supabase.co';
const TOKEN = 'test-agent-token';
const SERVICE_ROLE_KEY = 'test-service-role-key';
const RECIPE_ID = 'fca92426-83da-4c0d-a647-76f7b3809b63';

const recipe = {
  idempotency_key: 'meatloaf-001',
  title: '松風焼き風ミートローフ',
  servings_text: '2人分',
  ingredients: [
    { name: '鶏ひき肉', quantity_text: '200 g', amount: 200, unit: 'g' },
    { name: '白ごま', quantity_text: '適量' },
  ],
  steps: [{ body: '鶏ひき肉をこねる。' }, { body: '型に入れ、白ごまを振って焼く。' }],
};

function request(body: string, authorization: string | null = `Bearer ${TOKEN}`): Request {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (authorization !== null) headers.set('Authorization', authorization);
  return new Request('https://example.com/api/recipes/import', { method: 'POST', headers, body });
}

describe('POST /api/recipes/import', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('LOCAL_WEB_MODE', undefined);
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('RECIPE_AGENT_TOKEN', TOKEN);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_ROLE_KEY);
    createClient.mockReturnValue({ rpc });
    rpc.mockResolvedValue({ data: RECIPE_ID, error: null });
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([null, 'Bearer wrong', `Basic ${TOKEN}`])('returns 401 for authorization %s in local mode', async (header) => {
    vi.stubEnv('LOCAL_WEB_MODE', 'true');
    const response = await POST(request('{', header));
    expect(response.status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
  });

  it.each([
    ['malformed JSON', '{'],
    ['non-object JSON', '[]'],
    ['blank title', JSON.stringify({ ...recipe, title: '  ' })],
    ['missing idempotency key', JSON.stringify({ ...recipe, idempotency_key: undefined })],
    ['empty ingredients', JSON.stringify({ ...recipe, ingredients: [] })],
    ['empty steps', JSON.stringify({ ...recipe, steps: [] })],
    ['too many ingredients', JSON.stringify({ ...recipe, ingredients: Array(101).fill(recipe.ingredients[0]) })],
    ['too many steps', JSON.stringify({ ...recipe, steps: Array(101).fill(recipe.steps[0]) })],
    ['invalid ingredient amount', JSON.stringify({ ...recipe, ingredients: [{
      name: '鶏ひき肉', quantity_text: '200 g', amount: '200',
    }] })],
    ['blank step', JSON.stringify({ ...recipe, steps: [{ body: ' ' }] })],
    ['oversized title', JSON.stringify({ ...recipe, title: 'a'.repeat(201) })],
    ['oversized UTF-8 body without Content-Length', JSON.stringify({ ...recipe, padding: 'あ'.repeat(22000) })],
  ])('returns 400 for %s', async (_label, body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('saves a draft with array order and returns the RPC ID on each submission', async () => {
    const body = JSON.stringify({ ...recipe, status: 'published' });
    for (let submission = 0; submission < 2; submission++) {
      const response = await POST(request(body));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ recipe_id: RECIPE_ID });
    }

    expect(createClient).toHaveBeenCalledWith(URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    expect(rpc.mock.calls).toEqual(Array(2).fill(['save_recipe', {
      idempotency_key: recipe.idempotency_key,
      payload: {
        title: recipe.title,
        servings_text: recipe.servings_text,
        source_text: '',
        source_url: null,
        memo: null,
        status: 'draft',
        ingredients: [
          { ...recipe.ingredients[0], sort_order: 1 },
          { ...recipe.ingredients[1], amount: null, unit: null, sort_order: 2 },
        ],
        steps: [{ ...recipe.steps[0], sort_order: 1 }, { ...recipe.steps[1], sort_order: 2 }],
      },
    }]));
  });

  it('returns 503 when the service role key is missing', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    const response = await POST(request(JSON.stringify(recipe)));
    expect(response.status).toBe(503);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('returns a generic 500 when the RPC fails', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Internal database error' } });
    const response = await POST(request(JSON.stringify(recipe)));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Recipe save failed' });
  });
});
