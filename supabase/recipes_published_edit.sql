BEGIN;

-- 本文保存と公開は同じ親行をロックし、競合する操作を直列化する。
CREATE OR REPLACE FUNCTION public.change_recipe(
  recipe_id uuid,
  expected_updated_at timestamptz,
  payload jsonb,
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
BEGIN
  SELECT r.* INTO current_recipe
  FROM public.recipes AS r
  WHERE r.id = change_recipe.recipe_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('result', 'missing');
  END IF;

  -- 公開操作（payload が NULL）は必ず下書きに限定する。
  IF ((draft_only IS DISTINCT FROM false OR payload IS NULL) AND current_recipe.status <> 'draft') OR
      current_recipe.updated_at IS DISTINCT FROM expected_updated_at THEN
    RETURN jsonb_build_object('result', 'conflict');
  END IF;

  IF payload IS NULL THEN
    IF current_recipe.title !~ '[^[:space:]　]' OR NOT EXISTS (
      SELECT 1 FROM public.recipe_ingredients AS i
      WHERE i.recipe_id = current_recipe.id AND i.name ~ '[^[:space:]　]'
    ) OR NOT EXISTS (
      SELECT 1 FROM public.recipe_steps AS s
      WHERE s.recipe_id = current_recipe.id AND s.body ~ '[^[:space:]　]'
    ) THEN
      RETURN jsonb_build_object('result', 'incomplete');
    END IF;

    UPDATE public.recipes AS r
    SET status = 'published', updated_at = greatest(clock_timestamp(), current_recipe.updated_at + interval '1 microsecond')
    WHERE r.id = current_recipe.id
    RETURNING r.updated_at INTO current_recipe.updated_at;
  ELSE
    UPDATE public.recipes AS r
    SET title = payload ->> 'title',
        source_text = payload ->> 'source_text',
        source_url = payload ->> 'source_url',
        servings_text = payload ->> 'servings_text',
        memo = payload ->> 'memo',
        updated_at = greatest(clock_timestamp(), current_recipe.updated_at + interval '1 microsecond')
    WHERE r.id = current_recipe.id
    RETURNING r.updated_at INTO current_recipe.updated_at;

    DELETE FROM public.recipe_ingredients AS i WHERE i.recipe_id = current_recipe.id;
    INSERT INTO public.recipe_ingredients (recipe_id, name, quantity_text, amount, unit, sort_order)
    SELECT current_recipe.id, item ->> 'name', item ->> 'quantity_text',
           (item ->> 'amount')::numeric, item ->> 'unit', position::integer
    FROM jsonb_array_elements(payload -> 'ingredients') WITH ORDINALITY AS i(item, position);

    DELETE FROM public.recipe_steps AS s WHERE s.recipe_id = current_recipe.id;
    INSERT INTO public.recipe_steps (recipe_id, body, sort_order)
    SELECT current_recipe.id, item ->> 'body', position::integer
    FROM jsonb_array_elements(payload -> 'steps') WITH ORDINALITY AS s(item, position);
  END IF;

  RETURN jsonb_build_object('result', 'ok', 'updated_at', current_recipe.updated_at);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.change_recipe(uuid, timestamptz, jsonb, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_recipe(uuid, timestamptz, jsonb, boolean) TO service_role;

-- 旧バージョンのWebアプリも同じ下書き制限で動作するようにする。
CREATE OR REPLACE FUNCTION public.change_recipe_draft(
  recipe_id uuid,
  expected_updated_at timestamptz,
  payload jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT public.change_recipe(recipe_id, expected_updated_at, payload, true);
$$;

REVOKE EXECUTE ON FUNCTION public.change_recipe_draft(uuid, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.change_recipe_draft(uuid, timestamptz, jsonb) TO service_role;

COMMIT;
