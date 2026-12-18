export const TAB_IDS = ['dashboard', 'list', 'analytics', 'settings', 'recipes'] as const;
export type TabId = (typeof TAB_IDS)[number];

function isTab(value: string | null): value is TabId {
  return TAB_IDS.some((id) => id === value);
}

export function readNavigation(params: Pick<URLSearchParams, 'get'>, hash: string) {
  let tab = params.get('tab');
  let editId = params.get('edit');
  const liffState = params.get('liff.state');
  if (liffState) {
    try {
      const state = /[?=]/.test(liffState) ? liffState : decodeURIComponent(liffState);
      const queryStart = state.indexOf('?');
      const query = queryStart >= 0 ? state.slice(queryStart + 1) : state.replace(/^\//, '');
      const stateParams = new URLSearchParams(query.split('#', 1)[0]);
      tab ||= stateParams.get('tab');
      editId ||= stateParams.get('edit');

      const path = state.replace(/^[/#?]+/, '');
      if (!tab && isTab(path)) tab = path;
    } catch {
      // LIFF のパラメータが壊れていても、直接指定された値は使う。
    }
  }

  tab ||= hash.replace(/^#/, '');
  return { tab: isTab(tab) ? tab : null, editId };
}
