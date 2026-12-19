'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { MAX_RECIPE_PHOTO_UPLOAD_BYTES, RECIPE_PHOTO_MIME_TYPES } from '../lib/recipePhoto';
import { recipeRequest } from '../lib/recipeClient';
import { MAX_RECIPE_ITEMS, type RecipeContent, type RecipeDetail, type RecipeSummary } from '../lib/recipeTypes';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs';
const field = 'block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base';
const button = 'rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold md:min-h-11 disabled:opacity-50';
const primary = 'rounded-lg bg-sky-700 px-3 py-2 text-sm font-semibold text-white md:min-h-11 disabled:opacity-50';
const numberFormat = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 12 });
const searchable = (text: string) => text.normalize('NFKC').toLowerCase();

const textFields = [
  { key: 'title', label: 'タイトル', max: 200 },
  { key: 'servings_text', label: '何人分・出来上がり量', max: 4096 },
  { key: 'source_text', label: '出典', max: 4096 },
  { key: 'source_url', label: '出典URL', max: 4096 },
  { key: 'memo', label: '確認メモ', max: 4096 },
] as const;

const ingredientFields = [
  { key: 'name', label: '材料名' },
  { key: 'quantity_text', label: '分量の原文' },
  { key: 'amount', label: '換算用の数値（任意）' },
  { key: 'unit', label: '単位（任意）' },
] as const;

function RecipeEditor({ recipe, busy, onCancel, onSave }: {
  recipe: RecipeDetail;
  busy: boolean;
  onCancel: () => void;
  onSave: (content: RecipeContent) => void;
}) {
  const [content, setContent] = useState(recipe);
  const [ingredients, setIngredients] = useState(recipe.ingredients.map((item) => ({
    ...item, amount: item.amount?.toString() ?? '',
  })));

  function submit(event: FormEvent) {
    event.preventDefault();
    onSave({
      title: content.title,
      source_text: content.source_text,
      servings_text: content.servings_text,
      steps: content.steps,
      source_url: content.source_url || null,
      memo: content.memo || null,
      ingredients: ingredients.map((item) => ({
        ...item,
        amount: item.amount === '' ? null : Number(item.amount),
        unit: item.unit || null,
      })),
    });
  }

  return (
    <form onSubmit={submit} className={card}>
      <fieldset disabled={busy} className="space-y-4 disabled:opacity-70">
        {textFields.map(({ key, label, max }) => (
          <label key={key} className="block space-y-1 text-sm font-medium">
            <span>{label}</span>
            {key === 'memo' ? (
              <textarea className={field} rows={3} maxLength={max} value={content.memo ?? ''}
                onChange={(e) => setContent({ ...content, memo: e.target.value })} />
            ) : (
              <input className={field} maxLength={max} value={content[key] ?? ''}
                onChange={(e) => setContent({ ...content, [key]: e.target.value })} />
            )}
          </label>
        ))}

        <section className="space-y-3">
          <h3 className="text-sm font-bold">材料</h3>
          {ingredients.map((item, index) => (
            <fieldset key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
              <legend className="px-1 text-sm">材料 {index + 1}</legend>
              {ingredientFields.map(({ key, label }) => (
                <label key={key} className="min-w-0 space-y-1 text-sm">
                  <span>{label}</span>
                  <input className={field} value={item[key] ?? ''} maxLength={4096}
                    required={key === 'name' || key === 'quantity_text'}
                    type={key === 'amount' ? 'number' : 'text'} step={key === 'amount' ? 'any' : undefined}
                    onChange={(e) => {
                      const value = e.target.value;
                      setIngredients(ingredients.map((row, i) => i === index ? { ...row, [key]: value } : row));
                    }} />
                </label>
              ))}
              <button type="button" className={button} aria-label={`材料 ${index + 1} を削除`}
                onClick={() => setIngredients(ingredients.filter((_, i) => i !== index))}>削除</button>
            </fieldset>
          ))}
          <button type="button" className={button} disabled={ingredients.length >= MAX_RECIPE_ITEMS}
            onClick={() => setIngredients([...ingredients, { name: '', quantity_text: '', amount: '', unit: '' }])}>
            材料を追加
          </button>
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-bold">手順</h3>
          {content.steps.map((step, index) => (
            <div key={index} className="space-y-2">
              <label className="block space-y-1 text-sm">
                <span>手順 {index + 1}</span>
                <textarea className={field} required maxLength={4096} rows={3} value={step.body}
                  onChange={(e) => {
                    const body = e.target.value;
                    setContent({ ...content, steps: content.steps.map((row, i) => i === index ? { body } : row) });
                  }} />
              </label>
              <button type="button" className={button} aria-label={`手順 ${index + 1} を削除`}
                onClick={() => setContent({ ...content, steps: content.steps.filter((_, i) => i !== index) })}>削除</button>
            </div>
          ))}
          <button type="button" className={button} disabled={content.steps.length >= MAX_RECIPE_ITEMS}
            onClick={() => setContent({ ...content, steps: [...content.steps, { body: '' }] })}>
            手順を追加
          </button>
        </section>

        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primary}>
            {busy ? '保存中…' : recipe.status === 'draft' ? '下書きを保存' : '変更を保存'}
          </button>
          <button type="button" className={button} onClick={onCancel}>キャンセル</button>
        </div>
      </fieldset>
    </form>
  );
}

function RecipeView({ recipe }: { recipe: RecipeDetail }) {
  const [scale, setScale] = useState(1);
  const hasAmounts = recipe.ingredients.some((item) => item.amount !== null);

  return (
    <article className={`${card} space-y-4 break-words md:p-6`}>
      <div>
        <p className="text-xs font-semibold text-slate-600">{recipe.status === 'draft' ? '下書き' : '公開済み'}</p>
        <h2 className="text-xl font-bold">{recipe.title || '無題のレシピ'}</h2>
      </div>

      <div className={`space-y-4 ${recipe.photo_url ? 'lg:grid lg:grid-cols-5 lg:items-start lg:gap-8 lg:space-y-0' : ''}`}>
        <div className="min-w-0 space-y-4 lg:col-span-2">
          {recipe.photo_url && (
            <img src={recipe.photo_url} alt={`${recipe.title || 'レシピ'}の写真`}
              className="max-h-96 w-full rounded-xl object-contain" decoding="async" />
          )}

          <dl className="space-y-2 text-sm md:text-base">
            {textFields.slice(1).map(({ key, label }) => recipe[key] && (
              <div key={key}>
                <dt className="font-semibold text-slate-600">{label}</dt>
                <dd className="whitespace-pre-wrap">{recipe[key]}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="min-w-0 space-y-4 lg:col-span-3">
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold">材料</h3>
              {hasAmounts && (
                <label className="flex items-center gap-2 text-sm">
                  分量
                  <select className={button} value={scale} onChange={(e) => setScale(Number(e.target.value))}>
                    <option value={1}>原文</option>
                    <option value={0.5}>0.5倍</option>
                    <option value={1.5}>1.5倍</option>
                    <option value={2}>2倍</option>
                    <option value={3}>3倍</option>
                  </select>
                </label>
              )}
            </div>
            <ul className="divide-y divide-slate-100 text-sm md:text-base">
              {recipe.ingredients.map((item, index) => {
                const scaled = (item.amount ?? 0) * scale;
                const amount = scale !== 1 && item.amount !== null && Number.isFinite(scaled)
                  ? `${numberFormat.format(scaled)}${item.unit ?? ''}` : item.quantity_text;
                return (
                  <li key={index} className="flex justify-between gap-4 py-2">
                    <span className="min-w-0">{item.name}</span>
                    <span className="min-w-0 text-right">{amount}</span>
                  </li>
                );
              })}
            </ul>
            {recipe.ingredients.length === 0 && <p className="text-sm text-slate-500">材料は未入力です。</p>}
          </section>

          <section className="space-y-2">
            <h3 className="font-bold">手順</h3>
            <ol className="list-decimal space-y-2 pl-5 text-sm md:text-base md:leading-relaxed">
              {recipe.steps.map((step, index) => (
                <li key={index} className="whitespace-pre-wrap">{step.body}</li>
              ))}
            </ol>
            {recipe.steps.length === 0 && <p className="text-sm text-slate-500">手順は未入力です。</p>}
          </section>
        </div>
      </div>
    </article>
  );
}

export function RecipeTab({ registration }: { registration: boolean }) {
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [selected, setSelected] = useState<RecipeDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState('');
  const [draftsOnly, setDraftsOnly] = useState(registration);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'レシピの処理に失敗しました。');
    } finally {
      setBusy(false);
    }
  }

  async function loadList() {
    const result = await recipeRequest<{ recipes: RecipeSummary[] }>();
    setRecipes(result.recipes);
  }

  useEffect(() => {
    void perform(loadList);
  }, []);

  function openRecipe(id: string) {
    void perform(async () => {
      const result = await recipeRequest<{ recipe: RecipeDetail }>(`/${id}`);
      setSelected(result.recipe);
    });
  }

  function saveRecipe(recipe: RecipeDetail, content?: RecipeContent) {
    void perform(async () => {
      const result = await recipeRequest<{ updated_at: string }>(
        content ? `/${recipe.id}` : `/${recipe.id}/publish`,
        content ? 'PATCH' : 'POST',
        { ...content, updated_at: recipe.updated_at },
      );
      const updated: RecipeDetail = {
        ...recipe, ...content,
        title: (content?.title ?? recipe.title).trim(),
        updated_at: result.updated_at,
        status: content ? recipe.status : 'published',
      };
      setSelected(updated);
      setRecipes((previous) => previous.map((row) => row.id === updated.id ? updated : row));
      setEditing(false);
      setNotice(content
        ? (recipe.status === 'draft' ? '下書きを保存しました。' : '変更を保存しました。')
        : 'レシピを公開しました。');
    });
  }

  function deleteRecipe(recipe: RecipeDetail) {
    if (!window.confirm(`「${recipe.title || '無題のレシピ'}」を削除しますか？\n削除したレシピは元に戻せません。`)) return;

    void perform(async () => {
      await recipeRequest<{ deleted: true }>(`/${recipe.id}`, 'DELETE');
      setRecipes((previous) => previous.filter((row) => row.id !== recipe.id));
      setSelected(null);
      setNotice('レシピを削除しました。');
      await loadList();
    });
  }

  function savePhoto(recipe: RecipeDetail, photo: File) {
    void perform(async () => {
      if (!RECIPE_PHOTO_MIME_TYPES.includes(photo.type)) {
        throw new Error('JPEG・PNG・WebPの画像を選択してください。');
      }
      if (photo.size > MAX_RECIPE_PHOTO_UPLOAD_BYTES) {
        throw new Error('写真のサイズは4 MiB以下にしてください。');
      }
      const result = await recipeRequest<Pick<RecipeDetail, 'photo_url' | 'updated_at'>>(
        `/${recipe.id}/photo`, 'PUT', photo, { 'X-Recipe-Updated-At': recipe.updated_at },
      );
      setSelected({ ...recipe, ...result });
      setRecipes((previous) => previous.map((row) => row.id === recipe.id ? { ...row, ...result } : row));
      setNotice('写真を保存しました。');
    });
  }

  const term = searchable(search.trim());
  const matches = recipes.filter((recipe) =>
    (!draftsOnly || recipe.status === 'draft') &&
    (searchable(recipe.title).includes(term) || recipe.ingredients.some((item) => searchable(item.name).includes(term))),
  );

  return (
    <div className={`mx-auto max-w-3xl space-y-4 pb-20 text-slate-900 md:pb-8 ${
      !selected || (!editing && selected.photo_url) ? 'lg:max-w-none' : ''
    }`} aria-busy={busy}>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {selected ? (
        <>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => {
              setSelected(null);
              setEditing(false);
              void perform(loadList);
            }}>一覧に戻る</button>
            {!editing && (
              <button type="button" className={button} disabled={busy} onClick={() => setEditing(true)}>
                {selected.status === 'draft' ? '下書きを修正' : '修正'}
              </button>
            )}
            {selected.status === 'draft' && !editing && (
              <button type="button" className={primary} disabled={busy} onClick={() => saveRecipe(selected)}>公開する</button>
            )}
            {!editing && (
              <button type="button" className={`${button} text-rose-700`} disabled={busy}
                onClick={() => deleteRecipe(selected)}>削除</button>
            )}
          </div>
          {editing ? (
            <RecipeEditor recipe={selected} busy={busy} onCancel={() => setEditing(false)}
              onSave={(content) => saveRecipe(selected, content)} />
          ) : (
            <>
              <RecipeView key={selected.id} recipe={selected} />
              <label className={`${card} block space-y-2 text-sm`}>
                <span className="block font-semibold">{selected.photo_url ? '写真を差し替え' : '写真を追加'}</span>
                <span className="block text-slate-600">JPEG・PNG・WebP、4 MiBまで。選択すると保存します。</span>
                <input type="file" accept={RECIPE_PHOTO_MIME_TYPES.join(',')} disabled={busy}
                  className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:px-3 file:py-2"
                  onChange={(event) => {
                    const photo = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (photo) savePhoto(selected, photo);
                  }} />
              </label>
            </>
          )}
        </>
      ) : (
        <>
          <div className={`${card} space-y-3`}>
            <h2 className="text-lg font-bold">{registration ? 'レシピ登録' : 'レシピ一覧'}</h2>
            {registration && <p className="text-sm text-slate-600">AIが取り込んだ下書きを確認し、修正・公開できます。</p>}
            <input type="search" className={field} aria-label="タイトル・材料名で検索"
              placeholder="タイトル・材料名で検索" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm md:min-h-11">
                <input type="checkbox" checked={draftsOnly} onChange={(e) => setDraftsOnly(e.target.checked)} />
                下書きのみ
              </label>
              <button type="button" className={button} disabled={busy} onClick={() => void perform(loadList)}>再読み込み</button>
            </div>
          </div>
          {busy && <p role="status" className="text-sm text-slate-500">読み込み中…</p>}
          {!busy && !error && matches.length === 0 && <p className="text-sm text-slate-500">該当するレシピがありません。</p>}
          <ul className="space-y-2 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 lg:grid-cols-3">
            {matches.map((recipe) => (
              <li key={recipe.id}>
                <button type="button" disabled={busy} onClick={() => openRecipe(recipe.id)}
                  className={`${card} flex w-full items-center justify-between gap-3 text-left hover:border-sky-500 md:h-full md:min-h-24`}>
                  {recipe.photo_url && (
                    <img src={recipe.photo_url} alt="" width={56} height={56} loading="lazy" decoding="async"
                      className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                  )}
                  <span className={`min-w-0 break-words font-semibold ${recipe.photo_url ? 'flex-1' : ''}`}>
                    {recipe.title || '無題のレシピ'}
                  </span>
                  <span className="shrink-0 text-xs text-slate-600">{recipe.status === 'draft' ? '下書き' : '公開済み'}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
