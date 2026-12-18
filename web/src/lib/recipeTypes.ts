export interface RecipeIngredient {
  name: string;
  quantity_text: string;
  amount: number | null;
  unit: string | null;
}

export interface RecipeContent {
  title: string;
  source_text: string;
  source_url: string | null;
  servings_text: string;
  memo: string | null;
  ingredients: RecipeIngredient[];
  steps: { body: string }[];
}

export interface RecipeSummary {
  id: string;
  title: string;
  status: 'draft' | 'published';
  photo_url: string | null;
  ingredients: { name: string }[];
}

export type RecipeDetail = RecipeContent & Omit<RecipeSummary, 'title' | 'ingredients'> & {
  updated_at: string;
};

export const MAX_RECIPE_ITEMS = 100;
