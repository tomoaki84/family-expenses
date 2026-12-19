import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/?tab=recipes',
    name: 'レシピ',
    short_name: 'レシピ',
    lang: 'ja',
    start_url: '/?tab=recipes',
    scope: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#f8fafc',
    icons: [
      { src: '/recipe-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/recipe-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/recipe-icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
