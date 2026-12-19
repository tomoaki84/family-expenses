import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_RECIPE_PHOTO_UPLOAD_BYTES } from '../../../lib/recipePhoto';

const { createClient, verifyLiffIdToken } = vi.hoisted(() => ({
  createClient: vi.fn(), verifyLiffIdToken: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@supabase/supabase-js', () => ({ createClient }));
vi.mock('../../../lib/auth', async (original) => ({
  ...await original<typeof import('../../../lib/auth')>(), verifyLiffIdToken,
}));

import { PUT as putLiff } from './[id]/photo/route';
import { PUT as putAgent } from './agent/[id]/photo/route';

const id = 'fca92426-83da-4c0d-a647-76f7b3809b63';
const context = { params: Promise.resolve({ id }) };
const version = '2026-12-18T12:01:00.123456+00:00';
const nextVersion = '2026-12-18T12:01:00.123457+00:00';
const storageUrl = 'https://example.supabase.co/storage/v1/object/public/recipe-photos/';
const previousPath = `${id}/12345678-1234-1234-1234-123456789abc.webp`;
const agentToken = 'agent-test-token';
const lineToken = 'line-test-token';

const upload = vi.fn();
const remove = vi.fn();
const rpc = vi.fn();
const maybeSingle = vi.fn();
let photo: ArrayBuffer;

function request(token: string | null, body: BodyInit = photo, overrides: Record<string, string> = {}) {
  const headers = {
    ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
    'Content-Type': 'image/jpeg',
    'X-Recipe-Updated-At': version, ...overrides,
  };
  return new Request('https://example.com/photo', { method: 'PUT', headers, body,
    ...(body instanceof ReadableStream ? { duplex: 'half' } : {}) });
}

describe('recipe photo API', () => {
  beforeAll(async () => {
    const jpeg = await sharp({
      create: { width: 1800, height: 900, channels: 3, background: '#73bf52' },
    }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    photo = Uint8Array.from(jpeg).buffer;
  });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('LOCAL_WEB_MODE', undefined);
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('RECIPE_AGENT_TOKEN', agentToken);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-key');
    verifyLiffIdToken.mockImplementation(async (token) => token === lineToken ? 'line-user' : null);
    maybeSingle.mockResolvedValue({ data: { status: 'draft', updated_at: version }, error: null });
    upload.mockResolvedValue({ error: null });
    remove.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: { result: 'ok', updated_at: nextVersion, previous_photo_url: null }, error: null });
    createClient.mockReturnValue({
      from: vi.fn().mockReturnValue({ select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ maybeSingle }),
      }) }),
      storage: { from: vi.fn().mockReturnValue({
        upload, remove, getPublicUrl: (path: string) => ({ data: { publicUrl: storageUrl + path } }),
      }) },
      rpc,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('rejects a token intended for the other endpoint before database access', async () => {
    expect((await putAgent(request(lineToken), context)).status).toBe(401);
    expect((await putLiff(request(agentToken), context)).status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('allows local photo replacement and still requires an agent token on the agent route', async () => {
    vi.stubEnv('LOCAL_WEB_MODE', 'true');
    expect((await putAgent(request(null), context)).status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
    expect((await putLiff(request(null), context)).status).toBe(200);
    expect(verifyLiffIdToken).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('change_recipe_photo', expect.objectContaining({ draft_only: false }));
  });

  it('lets the agent attach a compressed, rotated WebP with stripped EXIF to a draft', async () => {
    const response = await putAgent(request(agentToken), context);
    expect(response.status).toBe(200);
    const [path, bytes, options] = upload.mock.calls[0];
    expect(path).toMatch(new RegExp(`^${id}/[0-9a-f-]+\\.webp$`));
    expect(bytes.length).toBeLessThanOrEqual(250 * 1024);
    expect(options).toEqual({ contentType: 'image/webp', cacheControl: '86400', upsert: false });
    const metadata = await sharp(bytes).metadata();
    expect(metadata).toMatchObject({ format: 'webp', width: 640, height: 1280 });
    expect(metadata.exif).toBeUndefined();
    expect(rpc).toHaveBeenCalledWith('change_recipe_photo', {
      recipe_id: id, expected_updated_at: version, new_photo_url: storageUrl + path, draft_only: true,
    });
    expect(await response.json()).toEqual({ photo_url: storageUrl + path, updated_at: nextVersion });
    expect(remove).not.toHaveBeenCalled();
  });

  it('allows LIFF to replace the photo of a published recipe and removes the superseded object', async () => {
    maybeSingle.mockResolvedValue({ data: { status: 'published', updated_at: version }, error: null });
    rpc.mockResolvedValue({ data: {
      result: 'ok', updated_at: nextVersion, previous_photo_url: storageUrl + previousPath,
    }, error: null });

    expect((await putAgent(request(agentToken), context)).status).toBe(409);
    expect(upload).not.toHaveBeenCalled();
    expect((await putLiff(request(lineToken), context)).status).toBe(200);
    expect(rpc).toHaveBeenCalledWith('change_recipe_photo', expect.objectContaining({ draft_only: false }));
    expect(remove).toHaveBeenCalledWith([previousPath]);
    expect(remove.mock.invocationCallOrder[0]).toBeGreaterThan(rpc.mock.invocationCallOrder[0]);
  });

  it('rejects stale revisions and missing recipes before upload', async () => {
    expect((await putAgent(request(agentToken, photo, { 'X-Recipe-Updated-At': nextVersion }), context)).status).toBe(409);
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect((await putAgent(request(agentToken), context)).status).toBe(404);
    expect(upload).not.toHaveBeenCalled();
  });

  it('rejects incorrect MIME, corrupt images, and oversized bodies including streams', async () => {
    const corruptJpeg = new Uint8Array([0xff, 0xd8, 0xff]);
    const oversized = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_RECIPE_PHOTO_UPLOAD_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const requests = [
      request(agentToken, photo, { 'Content-Type': 'image/png' }),
      request(agentToken, corruptJpeg),
      request(agentToken, photo, { 'Content-Length': String(MAX_RECIPE_PHOTO_UPLOAD_BYTES + 1) }),
      request(agentToken, oversized),
    ];
    for (const [index, input] of requests.entries()) {
      expect((await putAgent(input, context)).status).toBe([415, 422, 413, 413][index]);
    }
    expect(upload).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(['png', 'webp'] as const)('accepts a static %s and produces a WebP', async (format) => {
    const bytes = await sharp({
      create: { width: 64, height: 32, channels: 4, background: '#73bf5280' },
    }).toFormat(format).toBuffer();
    const response = await putLiff(request(lineToken, Uint8Array.from(bytes).buffer, {
      'Content-Type': `image/${format}`,
    }), context);
    expect(response.status).toBe(200);
    expect(await sharp(upload.mock.calls[0][1]).metadata()).toMatchObject({
      format: 'webp', width: 64, height: 32, hasAlpha: false,
    });
  });

  it('rejects a highly compressed image above the input pixel limit', async () => {
    const bytes = await sharp({
      create: { width: 5001, height: 5000, channels: 3, background: '#ffffff' },
    }).png().toBuffer();
    expect(bytes.length).toBeLessThan(MAX_RECIPE_PHOTO_UPLOAD_BYTES);
    const response = await putAgent(request(agentToken, Uint8Array.from(bytes).buffer, {
      'Content-Type': 'image/png',
    }), context);
    expect(response.status).toBe(422);
    expect(upload).not.toHaveBeenCalled();
  });

  it('leaves the database alone if Storage rejects the upload', async () => {
    upload.mockResolvedValue({ error: new Error('Storage unavailable') });
    expect((await putAgent(request(agentToken), context)).status).toBe(500);
    expect(rpc).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each([['conflict', 409], ['missing', 404]])('removes only the new upload on a concurrent %s', async (result, status) => {
    rpc.mockResolvedValue({ data: { result }, error: null });
    expect((await putAgent(request(agentToken), context)).status).toBe(status);
    expect(remove.mock.calls).toEqual([[[upload.mock.calls[0][0]]]]);
  });

  it('preserves the upload when the database result is uncertain', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    rpc.mockResolvedValue({ error: new Error('Connection lost') });
    expect((await putAgent(request(agentToken), context)).status).toBe(500);
    expect(remove).not.toHaveBeenCalled();
  });
});
