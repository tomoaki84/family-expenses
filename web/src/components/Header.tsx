'use client';

import React from 'react';
import { LayoutDashboard, ReceiptText, BarChart3, Settings, Plus, Utensils } from 'lucide-react';

import { TAB_IDS, type TabId } from '../lib/tabs';

interface HeaderProps {
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  onAddNewExpense?: () => void;
  onRegisterRecipe: () => void;
}

const tabs = {
  dashboard: { label: 'ホーム', icon: LayoutDashboard },
  list: { label: '支出一覧・登録', icon: ReceiptText },
  analytics: { label: 'グラフ分析', icon: BarChart3 },
  settings: { label: '設定', icon: Settings },
  recipes: { label: 'レシピ', icon: Utensils },
};

export const Header: React.FC<HeaderProps> = ({
  activeTab, setActiveTab, onAddNewExpense, onRegisterRecipe,
}) => {
  const isRecipes = activeTab === 'recipes';
  const onRegister = isRecipes ? onRegisterRecipe : onAddNewExpense;

  return (
    <>
      {/* 上部ヘッダー */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 md:px-6 lg:px-8 py-3 shadow-xs">
        <div className="max-w-md md:max-w-none mx-auto flex items-center justify-between gap-4 md:flex-wrap md:gap-2 lg:flex-nowrap lg:gap-4">
          <div className="flex items-center space-x-2.5 md:whitespace-nowrap">
            <span className="text-xl md:text-2xl">💳</span>
            <div>
              <h1 className="text-base md:text-lg font-bold text-slate-900 leading-tight">支出調整</h1>
            </div>
          </div>

          {/* タブレット・PC用 水平タブナビゲーション */}
          <nav aria-label="メインナビゲーション" className="hidden md:flex md:order-last md:w-full lg:order-0 lg:w-auto items-center gap-1 bg-slate-100 p-1 rounded-xl">
            {TAB_IDS.map((id) => {
              const { label, icon: Icon } = tabs[id];
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  onClick={() => setActiveTab(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex min-h-11 flex-1 lg:flex-none items-center justify-center space-x-1.5 whitespace-nowrap px-2.5 py-1.5 lg:px-4 rounded-lg text-xs lg:text-sm font-semibold transition-all ${
                    isActive
                      ? 'bg-white text-sky-700 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center space-x-2.5">
            {onRegister && (
              <button
                onClick={onRegister}
                className={`${isRecipes ? 'inline-flex' : 'hidden md:inline-flex'} items-center space-x-1 md:min-h-11 md:whitespace-nowrap bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg shadow-2xs transition-colors cursor-pointer`}
              >
                <Plus className="w-4 h-4" />
                <span>{isRecipes ? 'レシピ登録' : '新規登録'}</span>
              </button>
            )}
            <span className="inline-flex items-center md:whitespace-nowrap px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
              LINE連携中
            </span>
          </div>
        </div>
      </header>

      {/* 下部固定ナビゲーションバー（モバイル専用） */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 shadow-lg">
        <div className="max-w-md mx-auto grid grid-cols-5 h-16">
          {TAB_IDS.map((id) => {
            const { label, icon: Icon } = tabs[id];
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center space-y-1 transition-colors ${
                  isActive
                    ? 'text-sky-600 font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.5]' : 'stroke-2'}`} />
                <span className="text-[11px]">{id === 'list' ? '支出一覧' : label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
};
