import { RECIPE_PHOTO_BUCKET } from '../../../../lib/recipePhoto';
import { changeLiffRecipe, getRecipe, recipeNotFound, reply, validId, withRecipeDb } from '../_server';

export const runtime = 'nodejs';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  return withRecipeDb(request, async (db) => getRecipe(db, (await params).id));
}

export async function PATCH(request: Request, { params }: Context) {
  return changeLiffRecipe(request, (await params).id, false);
}

export async function DELETE(request: Request, { params }: Context) {
  return withRecipeDb(request, async (db) => {
    const { id } = await params;
    if (!validId(id)) return recipeNotFound();

    // 外部キーの ON DELETE CASCADE で材料と手順も同じトランザクションで削除する。
    const { error } = await db.from('recipes').delete().eq('id', id);
    if (error) throw error;

    // DB 行が削除済みでも、同じ ID で残った写真の削除を再試行できる。
    const folder = id.toLowerCase();
    const bucket = db.storage.from(RECIPE_PHOTO_BUCKET);
    const limit = 100;
    try {
      // 削除するたびに先頭から取得すると、後続のファイルを飛ばさずに処理できる。
      for (;;) {
        const { data: files, error: listError } = await bucket.list(folder, { limit });
        if (listError) throw listError;
        const paths = files
          .filter(({ name }) => name.endsWith('.webp') && validId(name.slice(0, -5)))
          .map(({ name }) => `${folder}/${name}`);
        if (!paths.length) break;

        const { error: removeError } = await bucket.remove(paths);
        if (removeError) throw removeError;
        if (files.length < limit) break;
      }
    } catch (error) {
      console.error('Recipe photo deletion failed', folder, error);
      return reply({ error: '写真の削除に失敗しました。もう一度「削除」を押してください。' }, 502);
    }
    return reply({ deleted: true });
  });
}
