# リモート連携テスト指示書 (`REMOTE_TASK.md`)

## 目的
Antigravity Remote（☁️ `noriyukihoshina/shift-schedule-app`）との連携・作業ブランチへのコミット＆プッシュ動作を確認するテストです。

## 厳守事項
- 既存のアプリコード（`app.js`, `solver.js`, `style.css`, `*.html` 等）および現場データ（`Hospital_Clean_Package/data/` 等）は**一切変更しないこと**。
- **`main` ブランチへは直接コミット・プッシュしないこと**。必ず新しい作業ブランチを作成すること。
- デプロイ処理は不要です。

## テスト手順
1. `main` ブランチから最新の状態を取得し、新しい作業ブランチを作成する（例：`test/remote-sync-check`）。
2. リポジトリ直下に `REMOTE_TEST_OK.txt` を新規作成し、以下の内容を書き込む：
   - 1行目：`リモート実行テスト成功`
   - 2行目：現在日時（例：`2026-12-19 14:15:00 JST`）
3. `REMOTE_TEST_OK.txt` のみをステージングし、作成した作業ブランチへコミット＆プッシュする。
4. 完了後、作成したブランチ名・コミットハッシュ・`REMOTE_TEST_OK.txt` の内容を報告する。
