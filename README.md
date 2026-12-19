# 夫婦間支出調整システム

LINE Bot（Gemini 2.5 Flash API）による日常の自然言語入力と、LIFF（Next.js Webアプリ）による閲覧・インライン編集・削除・グラフ分析・精算管理を組み合わせた、完全無料枠で運用可能な支出調整システムです。

---

## 📁 ディレクトリ構成

- **`supabase/`**: データベース定義およびシードデータ
  - `schema.sql`: テーブル定義（`expenses`, `app_settings`, `settlement_history`）、インデックス、RLS
  - `seed.sql`: `支出調整.xlsx` から移行した初期データ（105件、未精算18件）
- **`scripts/`**: データ移行・メンテナンススクリプト
  - `migrate_xlsx.py`: `支出調整.xlsx` (Sheet1) をパースし `seed.sql` を生成するPythonスクリプト（標準ライブラリのみで動作）
- **`gas/`**: LINE Bot サーバー（Google Apps Script）
  - `Code.gs`: LINE Webhook、Gemini 2.5 Flash Structured Outputs、Supabase REST API連携、取消・照会コマンド
  - `README.md`: GASデプロイとスクリプトプロパティ設定手順
- **`web/`**: LIFF Webビューワ（Next.js 15, Tailwind CSS, Recharts）
  - 4つのタブ: ホーム（要精算額 & 一括精算）、支出一覧（検索・フィルタ・編集・削除）、グラフ分析、設定（デフォルト割合変更）
- **`docs/`**: セットアップ・運用ドキュメント
  - `setup_guide.md`: Supabase、GAS、Vercel、LINE Developers、リッチメニューの完全設定ガイド
  - `richmenu.json`: LINE公式アカウント リッチメニュー設定データ

---

## 🚀 クイックスタート

詳細な手順は **[docs/setup_guide.md](docs/setup_guide.md)** をご覧ください。

1. **Supabase**:
   - `supabase/schema.sql` ➔ `supabase/seed.sql` の順に SQL Editor で実行。
2. **LINE Bot (GAS)**:
   - `gas/Code.gs` を Google Apps Script に貼り付けてウェブアプリとしてデプロイ。
3. **LIFF Webアプリ**:
   - `web/` を GitHub 経由で Vercel にデプロイ。
4. **LINE Developers**:
   - Messaging API の Webhook URL に GAS のURLを設定。
   - LIFFアプリのエンドポイントに Vercel のURLを設定。

## NiPoGiでレシピと支出調整をセルフホストする

`web/.env.example` をリポジトリルートの `.env` にコピーして値を設定し、ルートで
`docker compose up -d --build` を実行します。

| 環境変数 | 用途 |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | 必須。レシピと支出調整が使うSupabaseプロジェクトURL。ビルド引数と実行時の両方に渡す |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 必須。支出調整の一覧・グラフ・登録・編集・削除・割合変更で使う公開キー。同名のビルド引数で渡す |
| `SUPABASE_SERVICE_ROLE_KEY` | 必須。レシピAPIの実行時に使うサーバー専用キー |
| `LOCAL_WEB_MODE` | Composeが実行時に `true` を設定。レシピをLIFF初期化・ログインなしで利用する |
| `HOST_PORT` | 任意。ホスト側の公開ポート。既定値は `3001` |
| `RECIPE_AGENT_TOKEN` | 任意。エージェントAPI・取り込みAPIを使う場合のサーバー専用Bearerトークン |
| `NEXT_PUBLIC_LIFF_ID` | NiPoGiでは省略可。LIFFを利用する構成で同名のビルド引数として渡す |
| `LINE_CHANNEL_ID` / `ALLOWED_LINE_USER_IDS` | NiPoGiでは省略可。LIFF認証用のログインチャネルIDと、カンマ区切りの許可ユーザーID |
| `CRON_SECRET` | 任意。既存のkeepaliveを認証付きで使う場合の実行時設定 |

Composeは `NEXT_PUBLIC_*` の3変数を同名のDocker build argsとして渡します。
ブラウザ向けのコードに埋め込まれるため、変更した場合は再ビルドしてください。
直接 `docker build` する場合は `--build-arg` で渡します。サーバー専用のキーやトークンは実行時に渡します。

コンテナの `3000` はホストの `127.0.0.1:3001` に公開されます。NiPoGi上の
Tailscale ServeでループバックへHTTPSプロキシを設定し、tailnet内で利用します。
`HOST_PORT` を変更した場合はプロキシ先も変更してください。Funnelは無効のままにします。
ループバック公開にはDocker Engine 28.0.0以降を使ってください。
[Dockerのポート公開](https://docs.docker.com/engine/network/port-publishing/)・[Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve)

```sh
tailscale serve --bg http://127.0.0.1:3001
tailscale serve status
```

Serveが表示するHTTPS URLのトップから支出調整とレシピを切り替えられます。
Safariの共有メニューから「ホーム画面に追加」すると、既存のアイコンからレシピタブを開けます。

`LOCAL_WEB_MODE` が未設定または `false` の場合、レシピAPIには従来どおりLIFF認証が必要です。
Vercelのシステム環境変数 `VERCEL=1` があるビルド・実行環境では、従来のNext.js出力とLIFF認証を維持します。
Vercelでは `LOCAL_WEB_MODE` を未設定にしてください。エージェントAPIと取り込みAPIは、どの環境でもBearerトークンが必要です。
