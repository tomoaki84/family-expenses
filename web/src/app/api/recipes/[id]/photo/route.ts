import { putRecipePhoto } from '../../_photo';
import { withRecipeDb } from '../../_server';

export const runtime = 'nodejs';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withRecipeDb(request, async (db) => putRecipePhoto(db, request, (await params).id, false));
}
