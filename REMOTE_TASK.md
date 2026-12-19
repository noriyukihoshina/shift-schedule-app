# リモート Google ドライブ連携テスト指示書 (`REMOTE_TASK.md`)

## 目的
Antigravity Remote（☁️ `noriyukihoshina/shift-schedule-app`）の環境から Google ドライブ（`gdrive` プラグイン / CLI）に接続し、納品先フォルダへアクセスできるか確認するテストです。

## 厳守事項
- 既存のアプリコード・現場データは**一切変更しないこと**。
- Google ドライブへファイルをアップロード・削除・変更する操作は**行わないこと**（読み取り確認のみ）。
- ブランチ作成・コミット・プッシュ・デプロイはすべて不要です。

## テスト手順
1. `list_plugin_accounts` ツール（利用可能な場合）またはシェルコマンドで `gdrive` CLI が使えるか・サインイン済みかを確認する。
2. `gdrive` が使える場合は、以下の納品先親フォルダの中身を読み取り専用で一覧取得できるか試す：
   - 対象フォルダ ID：`1TdlDxNvZUSVM_6KQp-Jy37MfTSTej1hg`
   - 例：`gdrive ls 1TdlDxNvZUSVM_6KQp-Jy37MfTSTej1hg`（または `gdrive` スキルの `SKILL.md` に記載された正規コマンド）
3. 以下の結果を日本語で簡潔に報告する：
   - `gdrive` コマンド／プラグインの有無（使える / 使えない）
   - 認証（サインイン）状態（サインイン済み / 未サインイン / エラー内容）
   - 納品先フォルダ（`1TdlDxNvZUSVM_6KQp-Jy37MfTSTej1hg`）の一覧取得結果（最新の `56_病院共有フォルダ最新一式_systemのみ.zip` 等が見えたか）
