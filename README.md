# GitHub Review Requests（Orca プラグイン）

Orca の右サイドバーに、自分にレビュー依頼されている open な PR と、自分がレビューした open な PR を一覧するパネルを出す（Draft と、自分が作った PR を除く）。自分が作った PR は、別の「My PRs」に出す。レビューの PR を押すと、その PR の head から worktree を作り、エージェントを起動して、そのワークスペースに移る。

![見本のデータを表示したパネル](images/screenshot.png)

見本のデータを表示したパネル。画像では「Reviews」と「My PRs」を横に並べているが、実際のパネルでは縦に並ぶ。

スタックになった PR（base のブランチが、Draft ではない別の open な PR の head になっているもの）は、リポジトリの中に「Stacked PR - <チケット ID>」の小見出しを立て（チケット ID は一番下の PR のタイトルから取り、なければ「#<番号>」）、下の PR から順に番号を付けて並べる。スタックの一番下の PR が一覧にない PR の上に乗っているときは、「#<番号> の次」のバッジを付ける。Draft の PR は feature ブランチの PR とみなし、その上の PR はスタックにしない。

## パネル

パネルは「Reviews」と「My PRs」の 2 つに分かれ、どちらも中をリポジトリごとにまとめる。Reviews にはレビューする PR を、My PRs には自分が作った open な PR（Draft も含む）を出す。

Reviews の PR のカードには作者、最後に更新した時刻、エージェントの状態を出す。カードの左端の色とバッジで、エージェントの状態がわかる。

- 橙の `blocked`: エージェントが許可を待っている
- 青の `unread`: エージェントが終わり、まだ見ていない結果がある
- 灰色の `running`: エージェントが作業中

自分がレビューした PR には、最新の判定が Approve なら緑の「Approve 済み」、そうでなければ灰色の「レビュー済み」のバッジを付ける。

エージェントが worktree にコメント（`orca worktree set --comment`）を書いていれば、カードの下にその一言を出す。たとえば「最初のプロンプト」で、レビューが終わったら指摘の件数を書くよう頼んでおくと、カードで件数がわかる。コメントがなければ何も出さない。

カードを押すと、その PR の worktree を開く。worktree がなければ、作ってから開く。`#<番号>` を押すと、PR をブラウザで開く。カードの右上の「⋯」のメニューでは次のことができる。

- ブラウザで開く: PR をいつものブラウザで開く
- ワークツリー内のブラウザで開く: PR の worktree を開き、その中の Orca のブラウザのタブで PR を開く。worktree がなければ先に作る
- ワークツリーを消す: このプラグインが作った worktree を消す。誤って押さないように、もう一度押したときに消す。自動で消すときと同じく、`--force` は付けない。未 commit の変更がある worktree と、エージェントが作業中の worktree は消えない

My PRs のカードには次のバッジを出す。カードを押すと、PR をブラウザで開く。worktree は作らず、自動起動と自動削除の対象にもしない。

- レビューの判定: 緑の「Approve 済み」、橙の「修正依頼」、灰色の「レビュー待ち」（Draft では出さない）
- 灰色のコメントの数: PR の会話とレビューのスレッドのコメントを合わせた数。自分と bot のコメントも数える。0 なら出さない
- 橙の「CI 失敗」、灰色の「CI 実行中」: 最後のコミットの CI。成功したときは出さない
- 橙の「コンフリクト」: base とコンフリクトしている
- 灰色の「Draft」: Draft の PR

修正依頼、CI の失敗、コンフリクトのどれかがあるカードは、左端を橙にして上に並べる。どれもなく Approve 済みなら、左端を緑にする。

## 前提

- `gh` にログインしている（`gh api graphql` の検索で `review-requested:@me` と `reviewed-by:@me` の PR を取る。`-author:@me` で自分が作った PR を除く）
- PR のリポジトリが Orca にプロジェクトとして登録されている（このマシンのもの）

## 設定（Orca の Settings → Plugins → GitHub Review Requests）

- 新しいレビュー依頼で自動起動する: オンにすると、まだセッションを作っていない PR について、worktree とエージェントを自動で起動する。対象はレビュー依頼されている PR だけで、レビュー済みで一覧に残っている PR は起動しない。画面は切り替えず、通知で知らせる。1 回に 5 件まで。既定はオフ
- マージされた PR の worktree を自動で消す: このプラグインが作った（または開いた）review の worktree を、PR がマージされたときに `orca worktree rm` で消す。Approve しただけでは消さない。`--force` は付けないので、未 commit の変更がある worktree は消えない。エージェントが作業中の worktree も飛ばす。ブランチは残る。既定はオン。マージされた PR の worktree を消せなかったときは、その worktree のセッションにメッセージを送り、エージェントがチャットで知らせる。知らせるのは PR ごとに 1 回
- 確認する間隔（分）: 既定は 5 分。ステータスバーの件数もこの間隔で更新する

- 最初のプロンプト: `{url}` `{number}` `{title}` `{repo}` `{author}` `{branch}` を PR の値に置き換える。空なら送らない
- worktree を置く bot: 作った worktree をこの bot のホームの下に移す。bot の名前か id を入れる。id は `orca bot list` を実行すると `id address: bot:` のあとに出る。id なら、bot の名前を変えても移せる。空なら移さず、worktree はプロジェクトの下に残る。既定は空
- 見本のデータを表示する: オンにすると、本物の PR の代わりに見本の PR（`src/sample.ts`）をパネルに出す。パネルの見た目を確かめるためのもので、見本の PR では自動起動も worktree の自動削除もしない。既定はオフ

## 動き

1. PR のリポジトリと `origin` の URL が一致する Orca のプロジェクトを探す。URL は HTTPS でも SSH（`git@github.com:owner/repo.git` や `ssh://git@ssh.github.com:443/owner/repo.git`）でもよい。`~/.ssh/config` の Host の別名（`git@github-work:owner/repo.git` など）は、`ssh -G` で引いたホスト名が `github.com` か `ssh.github.com` なら GitHub のものとみなす
2. この PR のためにプラグインが作った worktree か、同じプロジェクトの `review-<番号>` の worktree がすでにあれば、新しく作らずにそれを開く（自動起動では何もしない）
3. `git fetch origin +refs/pull/<番号>/head:refs/remotes/origin/pr/<番号>` で PR の head を取る（fork の PR でも取れる）
4. `origin/pr/<番号>` を base に worktree を作り、エージェントを起動して開く。名前は PR のタイトルの先頭のチケット ID（`[SMAL-2618] …` や `SMAL-2806 …`）とリポジトリ名を使って `<リポジトリ名>_SMAL-2618` にし、チケット ID がなければ `<リポジトリ名>_<番号>` にする。同じプロジェクトに同じ名前の worktree がもうあれば（同じチケットの別の PR のものなど）、`<リポジトリ名>_SMAL-2618-<番号>` にする。設定の「worktree を置く bot」に bot を入れてあれば、プロジェクトの一覧が埋もれないように、作った worktree をその bot のホームの下に移す。`orca bot list` で bot を引いてからホームを探す。bot が見つからないときや移せなかったときは、そのままにしてログに残す。設定が空なら移さない
5. worktree と一緒に Orca が開くターミナルのタブを閉じる。最初のシェル（Terminal 1）はすぐに閉じる。セットアップのタブは、終わってもシェルが残り、終わったことを知る手段がないので、出力が 2 分止まったら、次の確認のときに閉じる。作ってから 30 分たったら閉じるのをやめる

一度セッションを作った PR は記録し、自動起動では二度と起動しない。再レビューを依頼されても起動しない。

## 開発

```sh
orca plugin dev watch . --check --json   # 読み込んで、保存ごとに再読み込み
orca plugin test . --json
orca plugin validate . --json
```

パネルは Orca の components ではなく、自前の HTML（`panel/index.html` と `panel/panel.css`）で描く。色は Orca のテーマの変数から取るので、テーマとライト・ダークの切り替えに合わせて変わる。コードは 3 つに分けてある。

- `src/ui/view.ts`: 状態から HTML の文字列を作る
- `src/ui/state.ts`: クリックで状態がどう変わり、どの処理を呼ぶかを決める
- `src/ui/main.ts`: DOM と Orca につなぐ

`view.ts` と `state.ts` は純粋な関数なので、ブラウザなしでテストできる（`src/ui/*.test.ts`）。

Orca の画面で確かめるときは、設定の「見本のデータを表示する」をオンにする。見本にはエージェントの状態ごとの PR、スタック、レビュー済みの PR が入っている。パネルの PNG は次のコマンドで撮れる。HTML のパネルでは、`--scenario` と `--act` は使えない。

```sh
orca plugin shot local.review-requests --panel review-requests --out /tmp/panel.png --json
```
