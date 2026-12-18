import { reply, withRecipeDb } from './_server';
import type { RecipeSummary } from '../../../lib/recipeTypes';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withRecipeDb(request, async (db) => {
    const recipes: RecipeSummary[] = [];
    const batchSize = 100;
    for (;;) {
      const { data, error } = await db.from('recipes')
        .select('id,title,status,ingredients:recipe_ingredients(name)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(recipes.length, recipes.length + batchSize - 1)
        .returns<RecipeSummary[]>();
      if (error) throw error;
      recipes.push(...data);
      if (data.length < batchSize) return reply({ recipes });
    }
  });
}
