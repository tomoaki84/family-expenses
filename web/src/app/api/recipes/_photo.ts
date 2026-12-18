import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { MAX_RECIPE_PHOTO_UPLOAD_BYTES, RECIPE_PHOTO_BUCKET, RECIPE_PHOTO_MIME_TYPES } from '../../../lib/recipePhoto';
import { draftConflict, recipeNotFound, reply, validId, validVersion } from './_server';

const MAX_OUTPUT_BYTES = 250 * 1024;
const MAX_INPUT_PIXELS = 25_000_000;

async function readPhoto(body: ReadableStream<Uint8Array>): Promise<Buffer | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > MAX_RECIPE_PHOTO_UPLOAD_BYTES) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function detectMimeType(input: Buffer) {
  if (input.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (input.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function isAnimatedPng(input: Buffer) {
  // APNG のアニメーション制御チャンクは最初の IDAT より前にある。
  for (let offset = 8; offset + 12 <= input.length;) {
    const type = input.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT') break;
    offset += 12 + input.readUInt32BE(offset);
  }
  return false;
}

async function compressPhoto(input: Buffer, mimeType: string) {
  if (mimeType === 'image/png' && isAnimatedPng(input)) throw new Error('Multiple frames');
  const image = sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'warning' });
  const metadata = await image.metadata();
  if ((metadata.pages ?? 1) > 1) throw new Error('Multiple frames');

  for (const { edge, quality } of [
    { edge: 1280, quality: 78 }, { edge: 1024, quality: 68 },
    { edge: 768, quality: 58 }, { edge: 512, quality: 50 },
  ]) {
    const output = await image.clone().autoOrient()
      .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .webp({ quality }).toBuffer();
    if (output.length <= MAX_OUTPUT_BYTES) return output;
  }
  throw new Error('Output exceeds photo limit');
}

export async function putRecipePhoto(db: SupabaseClient, request: Request, id: string, draftOnly: boolean) {
  if (!validId(id)) return recipeNotFound();
  const version = request.headers.get('X-Recipe-Updated-At');
  if (!validVersion(version)) return reply({ error: 'レシピの更新日時を指定してください。' }, 400);

  const mimeType = request.headers.get('content-type')?.trim().toLowerCase();
  if (!mimeType || !RECIPE_PHOTO_MIME_TYPES.includes(mimeType)) {
    return reply({ error: 'JPEG・PNG・WebPの画像を指定してください。' }, 415);
  }
  if (!request.body) return reply({ error: '写真を指定してください。' }, 400);

  const tooLarge = () => reply({ error: '写真のサイズは4 MiB以下にしてください。' }, 413);
  if (Number(request.headers.get('content-length')) > MAX_RECIPE_PHOTO_UPLOAD_BYTES) return tooLarge();

  const { data: current, error: readError } = await db.from('recipes')
    .select('status,updated_at').eq('id', id).maybeSingle();
  if (readError) throw readError;
  if (!current) return recipeNotFound();
  if (draftOnly && current.status !== 'draft') {
    return reply({ error: '公開済みのレシピは修正できません。' }, 409);
  }
  if (current.updated_at !== version) return draftConflict();

  let input: Buffer | null;
  try {
    input = await readPhoto(request.body);
  } catch {
    return reply({ error: '写真を読み込めませんでした。' }, 400);
  }
  if (!input) return tooLarge();
  if (detectMimeType(input) !== mimeType) return reply({ error: '写真の形式が一致しません。' }, 415);

  let output: Buffer;
  try {
    output = await compressPhoto(input, mimeType);
  } catch {
    return reply({ error: '2,500万画素以下の有効な静止画を指定してください。' }, 422);
  }

  const bucket = db.storage.from(RECIPE_PHOTO_BUCKET);
  const folder = id.toLowerCase();
  const path = `${folder}/${randomUUID()}.webp`;
  const { data: { publicUrl } } = bucket.getPublicUrl(path);
  const { error: uploadError } = await bucket.upload(path, output, {
    contentType: 'image/webp', cacheControl: '86400', upsert: false,
  });
  if (uploadError) throw uploadError;

  async function removePhoto(path: string) {
    try {
      const { error } = await bucket.remove([path]);
      if (error) throw error;
    } catch {
      console.error('Recipe photo cleanup failed', path);
    }
  }

  const { data, error } = await db.rpc('change_recipe_photo', {
    recipe_id: id, expected_updated_at: version, new_photo_url: publicUrl, draft_only: draftOnly,
  });
  if (error) {
    // 通信障害でコミット結果が不明なときは、現行写真を消さないよう保持する。
    console.error('Recipe photo update outcome unknown', path);
    throw error;
  }
  if (data?.result === 'missing' || data?.result === 'conflict') {
    await removePhoto(path);
    return data.result === 'missing' ? recipeNotFound() : draftConflict();
  }
  if (data?.result !== 'ok') throw new Error('Unexpected recipe photo result');

  const prefix = bucket.getPublicUrl(`${folder}/`).data.publicUrl;
  const previous = data.previous_photo_url;
  if (typeof previous === 'string' && previous !== publicUrl && previous.startsWith(prefix)) {
    const filename = previous.slice(prefix.length);
    if (filename.endsWith('.webp') && validId(filename.slice(0, -5))) {
      await removePhoto(`${folder}/${filename}`);
    }
  }
  return reply({ photo_url: publicUrl, updated_at: data.updated_at });
}
