import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readBearerToken, verifyLiffIdToken, verifyRecipeAgentToken } from '../../../lib/auth';
import { isLocalWebMode } from '../../../lib/localWebMode';
import { MAX_RECIPE_ITEMS, type RecipeContent, type RecipeDetail, type RecipeIngredient, type RecipeSummary } from '../../../lib/recipeTypes';

export function reply(body: object, status = 200, headers?: Record<string, string>) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function allowsLocalRecipeMutation(request: Request) {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';

  const origin = request.headers.get('origin');
  if (!origin) return true;

  const url = new URL(request.url);
  const protocol = request.headers.get('x-forwarded-proto') ?? url.protocol.slice(0, -1);
  const host = request.headers.get('host') ?? url.host;
  return origin === `${protocol}://${host}`;
}

export async function withRecipeDb(
  request: Request,
  handler: (db: SupabaseClient) => Promise<Response>,
) {
  if (isLocalWebMode()) {
    if (request.method !== 'GET' && !allowsLocalRecipeMutation(request)) {
      return reply({ error: '同じサイトからレシピを操作してください。' }, 403);
    }
    return runWithRecipeDb(handler);
  }

  if (!(await verifyLiffIdToken(readBearerToken(request)))) {
    return reply({ error: 'LINEの認証情報を確認できません。LIFFを開き直してください。' }, 401, {
      'WWW-Authenticate': 'Bearer',
    });
  }

  return runWithRecipeDb(handler);
}

export async function withAgentRecipeDb(
  request: Request,
  handler: (db: SupabaseClient) => Promise<Response>,
) {
  if (!verifyRecipeAgentToken(readBearerToken(request))) {
    return reply({ error: 'Unauthorized' }, 401, { 'WWW-Authenticate': 'Bearer' });
  }
  return runWithRecipeDb(handler);
}

async function runWithRecipeDb(handler: (db: SupabaseClient) => Promise<Response>) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return reply({ error: 'レシピの接続設定がありません。' }, 503);

  try {
    const db = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    return await handler(db);
  } catch {
    return reply({ error: 'レシピの処理に失敗しました。' }, 500);
  }
}

export const validId = (id: string) =>
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, max = 4096): value is string {
  return typeof value === 'string' && value.length <= max && !/[\u0000\uD800-\uDFFF]/u.test(value);
}

function isNullableText(value: unknown): value is string | null {
  return value === null || isText(value);
}

function parseContent(input: Record<string, unknown>): RecipeContent | null {
  const { title, source_text, source_url, servings_text, memo, ingredients, steps } = input;
  if (
    !isText(title, 200) || !isText(source_text) || !isNullableText(source_url) ||
    !isText(servings_text) || !isNullableText(memo) || !Array.isArray(ingredients) ||
    ingredients.length > MAX_RECIPE_ITEMS || !Array.isArray(steps) || steps.length > MAX_RECIPE_ITEMS
  ) return null;

  const parsedIngredients: RecipeIngredient[] = [];
  for (const item of ingredients) {
    if (!isRecord(item)) return null;
    const { name, quantity_text, amount, unit } = item;
    if (
      !isText(name) || !name.trim() || !isText(quantity_text) || !quantity_text.trim() ||
      !isNullableText(unit) || (amount !== null && (typeof amount !== 'number' || !Number.isFinite(amount)))
    ) return null;
    parsedIngredients.push({ name, quantity_text, amount, unit });
  }

  const parsedSteps: RecipeContent['steps'] = [];
  for (const step of steps) {
    if (!isRecord(step) || !isText(step.body) || !step.body.trim()) return null;
    parsedSteps.push({ body: step.body });
  }

  return { title: title.trim(), source_text, source_url, servings_text, memo,
    ingredients: parsedIngredients, steps: parsedSteps };
}

async function readMutation(request: Request) {
  // 取り込み済みの分量・単位をすべて明示して再保存できるよう余裕を持たせる。
  const limit = 256 * 1024;
  if (!request.body || Number(request.headers.get('content-length')) > limit) return null;

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('Body size');
      json += decoder.decode(value, { stream: true });
    }
    const input: unknown = JSON.parse(json + decoder.decode());
    return isRecord(input) ? input : null;
  } catch {
    void reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function listRecipes(db: SupabaseClient, search = '', draftOnly = false) {
  const recipes: RecipeSummary[] = [];
  const batchSize = 100;
  for (let offset = 0; ; offset += batchSize) {
    const query = db.from('recipes')
      .select('id,title,status,photo_url,ingredients:recipe_ingredients(name)')
      .order('created_at', { ascending: false })
      .order('id');
    if (draftOnly) query.eq('status', 'draft');

    const { data, error } = await query.range(offset, offset + batchSize - 1)
      .returns<RecipeSummary[]>();
    if (error) throw error;
    for (const recipe of data) {
      if (!search || recipe.title.toLowerCase().includes(search) ||
        recipe.ingredients.some(({ name }) => name.toLowerCase().includes(search))) {
        recipes.push(recipe);
      }
    }
    if (data.length < batchSize) return reply({ recipes });
  }
}

async function readRecipe(db: SupabaseClient, id: string) {
  const { data, error } = await db.from('recipes')
    .select('id,title,source_text,source_url,servings_text,status,memo,updated_at,photo_url,ingredients:recipe_ingredients(name,quantity_text,amount,unit),steps:recipe_steps(body)')
    .eq('id', id)
    .order('sort_order', { referencedTable: 'ingredients' })
    .order('sort_order', { referencedTable: 'steps' })
    .maybeSingle()
    .overrideTypes<RecipeDetail, { merge: false }>();
  if (error) throw error;
  return data;
}

export const recipeNotFound = () => reply({ error: 'レシピが見つかりません。' }, 404);

export async function getRecipe(db: SupabaseClient, id: string) {
  if (!validId(id)) return recipeNotFound();
  const recipe = await readRecipe(db, id);
  return recipe ? reply({ recipe }) : recipeNotFound();
}

export function validVersion(version: unknown): version is string {
  return typeof version === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(version) &&
    Number.isFinite(Date.parse(version));
}

const invalidMutation = () => reply({ error: 'リクエストの形式またはサイズが無効です。' }, 400);
const invalidContent = () => reply({ error: '材料名・分量・手順の入力と件数を確認してください。' }, 400);
export const draftConflict = () => reply({ error: 'レシピは更新されています。一覧から開き直してください。' }, 409);

export async function changeRecipe(request: Request, id: string, publish: boolean) {
  return withRecipeDb(request, async (db) => {
    if (!validId(id)) return recipeNotFound();
    const input = await readMutation(request);
    if (!input || !validVersion(input.updated_at)) return invalidMutation();

    const payload = publish ? null : parseContent(input);
    if (!publish && !payload) return invalidContent();

    return saveRecipeChange(db, id, input.updated_at, payload, publish);
  });
}

const editableFields = new Set([
  'title', 'source_text', 'source_url', 'servings_text', 'memo', 'ingredients', 'steps',
]);

export async function updateAgentDraft(db: SupabaseClient, request: Request, id: string) {
  if (!validId(id)) return recipeNotFound();
  const input = await readMutation(request);
  if (!input || !validVersion(input.updated_at)) return invalidMutation();

  const { updated_at, ...changes } = input;
  const fields = Object.keys(changes);
  if (!fields.length || fields.some((field) => !editableFields.has(field))) return invalidMutation();

  const current = await readRecipe(db, id);
  if (!current) return recipeNotFound();
  if (current.status !== 'draft') {
    return reply({ error: '公開済みのレシピは修正できません。' }, 409);
  }

  if (current.updated_at !== updated_at) return draftConflict();

  const payload = parseContent({ ...current, ...changes });
  if (!payload) return invalidContent();

  // RPC が行ロック下で更新日時と下書き状態を確認する。
  return saveRecipeChange(db, id, updated_at, payload, true);
}

async function saveRecipeChange(
  db: SupabaseClient, id: string, version: string, payload: RecipeContent | null, draftOnly: boolean,
) {
  const { data, error } = await db.rpc('change_recipe', {
    recipe_id: id,
    expected_updated_at: version,
    payload,
    draft_only: draftOnly,
  });
  if (error) throw error;

  switch (data?.result) {
    case 'ok':
      return reply({ updated_at: data.updated_at });
    case 'missing':
      return recipeNotFound();
    case 'conflict':
      return draftConflict();
    case 'incomplete':
      return reply({ error: '公開にはタイトル・材料1件以上・手順1件以上が必要です。' }, 422);
    default:
      throw new Error('Unexpected recipe result');
  }
}
