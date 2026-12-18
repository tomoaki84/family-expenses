import { describe, expect, it } from 'vitest';
import { readNavigation } from './tabs';

describe('LIFF navigation', () => {
  it.each([
    ['tab=recipes', '', 'recipes', null],
    ['liff.state=%2F%3Ftab%3Drecipes', '', 'recipes', null],
    ['liff.state=%252F%253Ftab%253Drecipes', '', 'recipes', null],
    ['liff.state=%2Frecipes', '', 'recipes', null],
    ['liff.state=%2F%3Ftab%3Dlist%26edit%3Dexpense-1', '', 'list', 'expense-1'],
    ['tab=settings&edit=expense-2&liff.state=%3Ftab%3Drecipes%26edit%3Dexpense-1', '', 'settings', 'expense-2'],
    ['edit=expense-1', '#analytics', 'analytics', 'expense-1'],
  ])('reads %s and hash %s', (query, hash, tab, editId) => {
    expect(readNavigation(new URLSearchParams(query), hash)).toEqual({ tab, editId });
  });
});
