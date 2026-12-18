BEGIN;

ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS photo_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('recipe-photos', 'recipe-photos', true, 256000, ARRAY['image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 公開URLでの取得はRLSの対象外。既存の汎用ポリシーがあっても、
-- anon/authenticated はこのバケットを一覧・変更できない。
DROP POLICY IF EXISTS recipe_photos_server_only ON storage.objects;
CREATE POLICY recipe_photos_server_only ON storage.objects
  AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (bucket_id <> 'recipe-photos')
  WITH CHECK (bucket_id <> 'recipe-photos');

CREATE OR REPLACE FUNCTION public.change_recipe_photo(
  recipe_id uuid,
  expected_updated_at timestamptz,
  new_photo_url text,
  draft_only boolean
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  current_recipe public.recipes%ROWTYPE;
  new_updated_at timestamptz;
BEGIN
  SELECT r.* INTO current_recipe
  FROM public.recipes AS r
  WHERE r.id = change_recipe_photo.recipe_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'missing');
  END IF;

  IF (draft_only AND current_recipe.status <> 'draft') OR
      current_recipe.updated_at IS DISTINCT FROM expected_updated_at THEN
    RETURN jsonb_build_object('result', 'conflict');
  END IF;

  UPDATE public.recipes AS r
  SET photo_url = new_photo_url,
      updated_at = greatest(clock_timestamp(), current_recipe.updated_at + interval '1 microsecond')
  WHERE r.id = current_recipe.id
  RETURNING r.updated_at INTO new_updated_at;

  RETURN jsonb_build_object('result', 'ok', 'updated_at', new_updated_at,
    'previous_photo_url', current_recipe.photo_url);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.change_recipe_photo(uuid, timestamptz, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_recipe_photo(uuid, timestamptz, text, boolean)
  TO service_role;

COMMIT;
