import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { verifyRecipeAgentToken } from '../../../../lib/auth';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_ITEMS = 100;
const MAX_TEXT_LENGTH = 4096;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown, maxLength = MAX_TEXT_LENGTH): value is string {
  return typeof value === 'string' && value.length <= maxLength &&
    !/[\u0000\uD800-\uDFFF]/u.test(value);
}

function isRequiredText(value: unknown, maxLength?: number): value is string {
  return isText(value, maxLength) && value.trim().length > 0;
}

function isOptionalText(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || isText(value);
}

function isItemList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0 && value.length <= MAX_ITEMS;
}

async function readJson(request: Request): Promise<unknown> {
  if (!request.body || Number(request.headers.get('content-length')) > MAX_BODY_BYTES) {
    throw new Error('Missing or oversized request body');
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let json = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error('Oversized request body');
      json += decoder.decode(value, { stream: true });
    }
    return JSON.parse(json + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function validateRecipe(input: unknown) {
  if (!isObject(input)) return null;

  const { idempotency_key, title, source_text, source_url, servings_text, memo, ingredients, steps } = input;
  if (
    !isRequiredText(idempotency_key, 128) || !isRequiredText(title, 200) ||
    !isOptionalText(source_text) || !isOptionalText(source_url) ||
    !isOptionalText(servings_text) || !isOptionalText(memo) ||
    !isItemList(ingredients) || !isItemList(steps)
  ) {
    return null;
  }

  const orderedIngredients = [];
  for (const ingredient of ingredients) {
    if (!isObject(ingredient)) return null;
    const { name, quantity_text, amount, unit } = ingredient;
    if (
      !isRequiredText(name) || !isRequiredText(quantity_text) || !isOptionalText(unit) ||
      (amount != null && (typeof amount !== 'number' || !Number.isFinite(amount)))
    ) {
      return null;
    }
    orderedIngredients.push({
      name,
      quantity_text,
      amount: amount ?? null,
      unit: unit ?? null,
      sort_order: orderedIngredients.length + 1,
    });
  }

  const orderedSteps = [];
  for (const step of steps) {
    if (!isObject(step) || !isRequiredText(step.body)) return null;
    orderedSteps.push({ body: step.body, sort_order: orderedSteps.length + 1 });
  }

  return {
    idempotency_key: idempotency_key.trim(),
    payload: {
      title: title.trim(),
      source_text: source_text ?? '',
      source_url: source_url ?? null,
      servings_text: servings_text ?? '',
      memo: memo ?? null,
      status: 'draft',
      ingredients: orderedIngredients,
      steps: orderedSteps,
    },
  };
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');
  const token = authorization?.match(/^Bearer +([^\s,]+)$/i)?.[1];
  if (!verifyRecipeAgentToken(token)) {
    return Response.json({ error: 'Unauthorized' }, {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer' },
    });
  }

  let input: unknown;
  try {
    input = await readJson(request);
  } catch {
    return Response.json({ error: 'Invalid JSON or body exceeds 64 KiB' }, { status: 400 });
  }

  const recipe = validateRecipe(input);
  if (!recipe) {
    return Response.json({ error: 'Invalid recipe payload' }, { status: 400 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return Response.json({ error: 'Supabase is not configured' }, { status: 503 });
  }

  try {
    const supabase = createClient(url, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    // save_recipe inserts new recipes with the draft default defined in recipes_schema.sql.
    const { data, error } = await supabase.rpc('save_recipe', recipe);
    if (!error && typeof data === 'string' && data.length > 0) {
      return Response.json({ recipe_id: data });
    }
  } catch {
    return Response.json({ error: 'Recipe save failed' }, { status: 500 });
  }

  return Response.json({ error: 'Recipe save failed' }, { status: 500 });
}
