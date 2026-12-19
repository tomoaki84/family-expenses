import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient, from, rpc } = vi.hoisted(() => ({
  createClient: vi.fn(), from: vi.fn(), rpc: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

import { GET as list } from './route';
import * as agentDetailRoute from './[id]/route';
import { POST as publish } from '../[id]/publish/route';
import type { RecipeContent, RecipeDetail, RecipeSummary } from '../../../../lib/recipeTypes';

const { GET: detail, PATCH: update } = agentDetailRoute;
const token = 'sample-agent-token';
const id = 'fca92426-83da-4c0d-a647-76f7b3809b63';
const context = { params: Promise.resolve({ id }) };
const updated_at = '2026-12-18T12:01:00.123456+00:00';
const content: RecipeContent = {
  title: 'ミートローフ', source_text: '原文', source_url: 'https://example.com/recipe',
  servings_text: '2人分', memo: null,
  ingredients: [{ name: '鶏ひき肉', quantity_text: '200g', amount: 200, unit: 'g' }],
  steps: [{ body: '鶏ひき肉をこねる。' }, { body: 'オーブンで焼く。' }],
};
const draft: RecipeDetail = { id, status: 'draft', photo_url: null, updated_at, ...content };

function request(path = '', method = 'GET', body?: object, authorization: string | null = `Bearer ${token}`) {
  const headers = new Headers();
  if (authorization !== null) headers.set('Authorization', authorization);
  return new Request(`https://example.com/api/recipes/agent${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });
}

function mockQuery(recipe: RecipeDetail | null = draft, pages: RecipeSummary[][] = []) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    returns: vi.fn(),
    maybeSingle: vi.fn().mockReturnThis(),
    overrideTypes: vi.fn().mockResolvedValue({ data: recipe, error: null }),
  };
  for (const data of pages) query.returns.mockResolvedValueOnce({ data, error: null });
  from.mockReturnValue(query);
  return query;
}

describe('recipe agent API', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('LOCAL_WEB_MODE', undefined);
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('RECIPE_AGENT_TOKEN', token);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sample-service-role-key');
    createClient.mockReturnValue({ from, rpc });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('does not expose a DELETE handler', () => {
    expect(agentDetailRoute).not.toHaveProperty('DELETE');
  });

  it.each([null, 'Bearer line-id-token', `Basic ${token}`])('rejects invalid authorization %s in local mode', async (header) => {
    vi.stubEnv('LOCAL_WEB_MODE', 'true');
    const responses = await Promise.all([
      list(request('', 'GET', undefined, header)),
      detail(request(`/${id}`, 'GET', undefined, header), context),
      update(request(`/${id}`, 'PATCH', { updated_at, title: '修正' }, header), context),
    ]);
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get('WWW-Authenticate')).toBe('Bearer');
    }
    expect(createClient).not.toHaveBeenCalled();
  });

  it('requires the agent token to be configured', async () => {
    vi.stubEnv('RECIPE_AGENT_TOKEN', undefined);
    expect((await list(request())).status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('requires LIFF authentication on the publish endpoint', async () => {
    vi.stubEnv('LINE_CHANNEL_ID', 'line-channel');
    vi.stubEnv('ALLOWED_LINE_USER_IDS', 'line-user');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 400 })));
    const response = await publish(request(`/${id}/publish`, 'POST', { updated_at }), context);
    expect(response.status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('lists both statuses by default', async () => {
    const recipes: RecipeSummary[] = [
      { id, title: draft.title, status: 'draft', photo_url: null, ingredients: [{ name: '鶏ひき肉' }] },
      { id: 'published', title: 'オムレツ', status: 'published', photo_url: 'https://example.com/photo.webp', ingredients: [{ name: '卵' }] },
    ];
    const query = mockQuery(null, [recipes]);
    const response = await list(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ recipes });
    expect(query.eq).not.toHaveBeenCalled();
    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('photo_url'));
  });

  it('finds literal title or ingredient matches across batches with the draft filter', async () => {
    const other: RecipeSummary = { id, title: '卵焼き', status: 'draft', photo_url: null, ingredients: [{ name: '卵' }] };
    const titleMatch = { ...other, title: 'Spicy %_Sauce' };
    const ingredientMatch = { ...other, ingredients: [{ name: 'ABC%_粉' }] };
    const query = mockQuery(null, [Array(100).fill(other), [titleMatch, ingredientMatch, other]]);
    const response = await list(request('?q=%20%25_%20&draft_only=true'));
    expect(await response.json()).toEqual({ recipes: [titleMatch, ingredientMatch] });
    expect(query.eq.mock.calls).toEqual(Array(2).fill(['status', 'draft']));
    expect(query.range.mock.calls).toEqual([[0, 99], [100, 199]]);
  });

  it('matches the title without regard to letter case and rejects invalid filters', async () => {
    const recipe: RecipeSummary = { id, title: 'Spicy Sauce', status: 'draft', photo_url: null, ingredients: [] };
    mockQuery(null, [[recipe]]);
    expect(await (await list(request('?q=spicy&draft_only=false'))).json()).toEqual({ recipes: [recipe] });
    expect((await list(request('?draft_only=yes'))).status).toBe(400);
  });

  it('returns published details with ingredients and steps in stored order', async () => {
    const recipe: RecipeDetail = { ...draft, status: 'published', photo_url: 'https://example.com/photo.webp' };
    const query = mockQuery(recipe);
    const response = await detail(request(`/${id}`), context);
    expect(await response.json()).toEqual({ recipe });
    expect(query.eq).toHaveBeenCalledWith('id', id);
    expect(query.select).toHaveBeenCalledWith(expect.stringContaining('photo_url'));
    expect(query.order.mock.calls).toEqual([
      ['sort_order', { referencedTable: 'ingredients' }],
      ['sort_order', { referencedTable: 'steps' }],
    ]);
  });

  it('returns 404 for missing and malformed IDs', async () => {
    mockQuery(null);
    expect((await detail(request(`/${id}`), context)).status).toBe(404);
    expect((await update(request(`/${id}`, 'PATCH', { updated_at, title: '修正' }), context)).status).toBe(404);
    from.mockClear();
    expect((await detail(request('/invalid'), { params: Promise.resolve({ id: 'invalid' }) })).status).toBe(404);
    expect(from).not.toHaveBeenCalled();
  });

  it('merges editable fields and updates the draft through the revision-checked RPC', async () => {
    mockQuery();
    const changes = {
      title: ' 修正版 ',
      ingredients: [{ name: '豚ひき肉', quantity_text: '250g', amount: 250, unit: 'g' }],
      steps: [{ body: '材料を混ぜて焼く。' }],
    };
    const newVersion = '2026-12-18T12:01:00.123457+00:00';
    rpc.mockResolvedValue({ data: { result: 'ok', updated_at: newVersion }, error: null });
    const response = await update(request(`/${id}`, 'PATCH', { updated_at, ...changes }), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ updated_at: newVersion });
    expect(rpc).toHaveBeenCalledWith('change_recipe', {
      recipe_id: id, expected_updated_at: updated_at,
      payload: { ...content, ...changes, title: '修正版' },
      draft_only: true,
    });
  });

  it.each([
    { title: '修正' },
    { updated_at },
    { updated_at, status: 'published' },
    { updated_at, ingredients: [{ name: '', quantity_text: '1個', amount: null, unit: null }] },
    { updated_at, steps: [{ body: ' ' }] },
  ])('rejects invalid updates without writing: %j', async (body) => {
    mockQuery();
    expect((await update(request(`/${id}`, 'PATCH', body), context)).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects edits to published recipes before writing', async () => {
    mockQuery({ ...draft, status: 'published' });
    const response = await update(request(`/${id}`, 'PATCH', { updated_at, title: '修正' }), context);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: '公開済みのレシピは修正できません。' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects a stale revision before merging changes', async () => {
    mockQuery({ ...draft, updated_at: '2026-12-18T12:01:00.123457+00:00' });
    const response = await update(request(`/${id}`, 'PATCH', { updated_at, title: '修正' }), context);
    expect(response.status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns 409 if the revision or status changes before the RPC acquires its lock', async () => {
    mockQuery();
    rpc.mockResolvedValue({ data: { result: 'conflict' }, error: null });
    const response = await update(request(`/${id}`, 'PATCH', { updated_at, title: '修正' }), context);
    expect(response.status).toBe(409);
    expect(rpc).toHaveBeenCalledOnce();
  });
});
