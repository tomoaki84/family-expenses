import { getRecipe, updateAgentDraft, withAgentRecipeDb } from '../../_server';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return withAgentRecipeDb(request, async (db) => getRecipe(db, (await params).id));
}

export async function PATCH(request: Request, { params }: Context) {
  return withAgentRecipeDb(request, async (db) => updateAgentDraft(db, request, (await params).id));
}
