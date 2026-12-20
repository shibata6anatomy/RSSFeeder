# RSS フィーダー

ニュース・ブログの新着を読む、自分用の Web アプリ。

- **集める**：GitHub Actions が2時間ごとに `feeds.txt` のサイトから RSS を読み、見出し・日付・リンクを `data/articles.json` にまとめる（`collector/`）。本文は置かない。
- **読む**：`public/` の画面（Firebase Hosting）。既読は Firestore に置き、端末どうしでそろえる。

## サイトを足す
`feeds.txt` に1行足す（URL のあとに名前。サイトのページの URL でもよい）。保存すると、すぐに集め直す。

## 手元で
- テスト：`npm test`
- 集める：`npm run collect`
- 見る：`python3 -m http.server 8080` → http://localhost:8080/public/ （既読はこの端末だけに保存）
