# Googleなしの参加申請（公開前の設定）

友だちは「Googleなしで参加申請」からニックネームを送信。同じ端末・ブラウザで再度開くと状況を確認できます。ブラウザの保存データを消したり別の端末を使ったりすると、同じゲストとして入れません。現在のGoogleログインとお試し画面は残しています。

## 本番に反映する順番
1. Firebaseプロジェクト `mabaku-hub` の Authentication → Sign-in method で「匿名」を有効化。Identity Platform の匿名アカウント自動削除は、承認済みゲストが消えないよう有効にしない。
2. 既存のFirestoreルールを保存してから、`join-rules.fragment.txt` を `match /databases/{database}/documents` の中に**追加**。既存ルールを丸ごと置き換えない。Firestoreでは複数の `allow` はORで評価されるため、既存の広い一致条件が `roomAdmins`、`joinRequests`、または `members` への余計なアクセスを認めていないこと、および未承認ゲストがプロフィール・部室の投稿を読めないことを確認する。
3. Firebase Consoleから、管理者本人の既存のGoogleログインUIDを確認。Firestoreで `roomAdmins/{そのUID}` にブール値 `active: true` を設定する。既存の `members/{そのUID}` も `active: true` が必要。UIDや個人情報はリポジトリにコミットしない。
4. 限定テスト：未認証・未承認・既存の一般メンバーのいずれも一覧を読めないこと、ゲストが自身で承認できないこと、管理者だけが承認できること、承認後にそのゲストで部室に入れること、既存メンバーが変わらず入れることを確認する。そのあとにGitHub Pagesへ反映する。

## ローカルテスト
Node.jsとJavaを用意し、一時ディレクトリで `npm install firebase-tools firebase @firebase/rules-unit-testing jsdom` を実行。プロジェクトIDは本番ではなく `demo-mabaku` を使い、Firestore Emulatorを起動してから `node join.test.mjs` を実行する。テストは例の既存ルールと追加ルールを組み合わせるもので、本番ルールとの統合テストの代わりにはならない。
