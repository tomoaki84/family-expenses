import { listRecipes, withRecipeDb } from './_server';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withRecipeDb(request, (db) => listRecipes(db));
}
