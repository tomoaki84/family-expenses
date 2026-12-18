import { changeDraft, getRecipe, withRecipeDb } from '../_server';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return withRecipeDb(request, async (db) => getRecipe(db, (await params).id));
}

export async function PATCH(request: Request, { params }: Context) {
  return changeDraft(request, (await params).id, false);
}
