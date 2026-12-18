import { listRecipes, reply, withAgentRecipeDb } from '../_server';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  return withAgentRecipeDb(request, async (db) => {
    const { searchParams } = new URL(request.url);
    const draftOnly = searchParams.get('draft_only');
    if (draftOnly !== null && draftOnly !== 'true' && draftOnly !== 'false') {
      return reply({ error: 'draft_only には true または false を指定してください。' }, 400);
    }
    return listRecipes(db, searchParams.get('q')?.trim().toLowerCase(), draftOnly === 'true');
  });
}
