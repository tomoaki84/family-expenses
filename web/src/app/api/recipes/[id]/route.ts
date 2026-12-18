import { changeDraft, reply, validId, withRecipeDb } from '../_server';
import type { RecipeDetail } from '../../../../lib/recipeTypes';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return withRecipeDb(request, async (db) => {
    const { id } = await params;
    if (!validId(id)) return reply({ error: 'レシピが見つかりません。' }, 404);

    const { data, error } = await db.from('recipes')
      .select('id,title,source_text,source_url,servings_text,status,memo,updated_at,ingredients:recipe_ingredients(name,quantity_text,amount,unit),steps:recipe_steps(body)')
      .eq('id', id)
      .order('sort_order', { referencedTable: 'ingredients' })
      .order('sort_order', { referencedTable: 'steps' })
      .maybeSingle()
      .overrideTypes<RecipeDetail, { merge: false }>();
    if (error) throw error;
    if (!data) return reply({ error: 'レシピが見つかりません。' }, 404);
    return reply({ recipe: data });
  });
}

export async function PATCH(request: Request, { params }: Context) {
  return changeDraft(request, (await params).id, false);
}
