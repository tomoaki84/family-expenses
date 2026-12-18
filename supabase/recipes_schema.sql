BEGIN;

CREATE TABLE IF NOT EXISTS public.recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  source_text text NOT NULL,
  source_url text,
  servings_text text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  memo text,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recipes_idempotency_key_key UNIQUE (idempotency_key)
);

CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES public.recipes (id) ON DELETE CASCADE,
  name text NOT NULL,
  quantity_text text NOT NULL,
  amount numeric,
  unit text,
  sort_order integer NOT NULL,
  UNIQUE (recipe_id, sort_order)
);

CREATE TABLE IF NOT EXISTS public.recipe_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES public.recipes (id) ON DELETE CASCADE,
  body text NOT NULL,
  sort_order integer NOT NULL,
  UNIQUE (recipe_id, sort_order)
);

ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_steps ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.recipes, public.recipe_ingredients, public.recipe_steps
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.recipes, public.recipe_ingredients, public.recipe_steps TO service_role;

-- payload は recipes の本文フィールドと ingredients / steps 配列を持つ。
-- 配列内の各要素には表示順を表す sort_order を指定する。
CREATE OR REPLACE FUNCTION public.save_recipe(payload jsonb, idempotency_key text)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  saved_recipe_id uuid;
BEGIN
  IF idempotency_key IS NULL OR btrim(idempotency_key) = '' THEN
    RAISE EXCEPTION 'idempotency_key is required' USING ERRCODE = '22023';
  END IF;

  SELECT r.id INTO saved_recipe_id
  FROM public.recipes AS r
  WHERE r.idempotency_key = save_recipe.idempotency_key;

  IF FOUND THEN
    RETURN saved_recipe_id;
  END IF;

  IF jsonb_typeof(payload -> 'ingredients') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload -> 'steps') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'ingredients and steps must be arrays' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.recipes (
    title, source_text, source_url, servings_text, memo, idempotency_key
  ) VALUES (
    payload ->> 'title', payload ->> 'source_text', payload ->> 'source_url',
    payload ->> 'servings_text', payload ->> 'memo', save_recipe.idempotency_key
  )
  ON CONFLICT ON CONSTRAINT recipes_idempotency_key_key DO NOTHING
  RETURNING id INTO saved_recipe_id;

  IF NOT FOUND THEN
    -- READ COMMITTED では別の文で、競合したトランザクションの確定行を取得する。
    SELECT r.id INTO STRICT saved_recipe_id
    FROM public.recipes AS r
    WHERE r.idempotency_key = save_recipe.idempotency_key;

    RETURN saved_recipe_id;
  END IF;

  INSERT INTO public.recipe_ingredients (recipe_id, name, quantity_text, amount, unit, sort_order)
  SELECT saved_recipe_id, i.name, i.quantity_text, i.amount, i.unit, i.sort_order
  FROM jsonb_to_recordset(payload -> 'ingredients') AS i(
    name text, quantity_text text, amount numeric, unit text, sort_order integer
  );

  INSERT INTO public.recipe_steps (recipe_id, body, sort_order)
  SELECT saved_recipe_id, s.body, s.sort_order
  FROM jsonb_to_recordset(payload -> 'steps') AS s(body text, sort_order integer);

  RETURN saved_recipe_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.save_recipe(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_recipe(jsonb, text) TO service_role;

COMMIT;
