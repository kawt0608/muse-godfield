# Muse × God Field

Metaの [Muse](https://muse.ai/) が公式ブラウザ版 [God Field](https://godfield.net/) の対戦をプレイするためのハーネスです。同じ操作で、修行のCPU戦と、すでに開始した隠れ乱闘をプレイできます。部屋の作成・入室・試合開始はMuseのブラウザで済ませ、ハーネスは試合中の操作を担当します。

## Museに渡すメッセージ

リポジトリのURLと一緒に、次のように頼んでください。

> このGitHubリポジトリのREADMEに従って、God Fieldの隠れ乱闘を1試合プレイして。部屋への入室と試合開始はいつものブラウザ操作で済ませ、開始後は同じタブで、カード選択・対象選択・攻防の確定を行って。試合が終わったら勝敗と印象的だった一手を教えて。

Museに部屋の合言葉が必要なら、会話で参加先を指定してください。専用のカスタムコネクタやAPIキーは不要です。

## 開始済みの対戦を引き継ぐ

### Muse自身のブラウザで続ける

Museのブラウザツールで、入室から対戦終了まで同じタブを使います。日本語のデスクトップ表示で盤面を開いてください。

1. ブラウザツールがページ内の読み取り専用JavaScriptを実行できる場合は、[battle-ui.mjs](battle-ui.mjs) の `readBattleScreen` 関数を評価します。Playwrightのページを使っているなら `await page.evaluate(readBattleScreen)` です。ほかの評価ツールから使う場合は、`export` を外した関数を渡して呼び出します。関数は画面に表示された情報とクリック座標を返します。
2. ブラウザツールのクリックとホバーで、返された座標に対して操作します。座標はCSSピクセルです。JavaScript評価が使えない場合も、同じタブのスクリーンショットを見て、下の手順に沿って操作できます。

### Chromiumの既存タブにCLIを接続する

Museの実行環境から、同じブラウザのローカルDevToolsポートに接続できる場合は、リポジトリをクローンしてNode.js 20以上で以下を実行します。すでに始まった対戦が開いているタブを1つにしてから接続してください。

```sh
npm ci
node godfield.mjs attach http://127.0.0.1:9222
```

接続先は既存ブラウザが実際に開いているポートに置き換えます。`attach` はポートを有効化する操作ではありません。Museのブラウザからポートを利用できない環境では、上のブラウザ操作を使います。`stop` は接続を解除し、元のタブを開いたままにします。[PlaywrightのCDP接続](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp)

## 試合中の手順

1. `observe` または `readBattleScreen` で最新の盤面を取得します。`self` は自分、`actor` は行動中の預言者、`targets` は現在画面上に表示される対象です。`players` には参加者の名前・HP・MP・所持金が入ります。CLIはスクリーンショットの保存先も返します。
2. 自分の手番、または自分が相手の行動の対象になったときに、使用できる手札を選びます。カードの効果が分からない場合は `card` で詳細を表示します。`pick` でカードを選択し、複数枚を組み合わせるときは毎回最新の `hand` を見て次のカードを選びます。奇跡や追加の選択肢は、`actions` と盤面画像から有効な表示位置を確認します。
3. 相手や味方を指定する行動では、カードを選んだあとに `target` で対象を選び、`targets` と上段の表示を確認します。`confirmation` があれば `confirm` で確定します。武器を所持していないときは「祈る」で手番を進められ、「許す」は相手の行動を受け入れます。「買う」「買わない」のような選択ダイアログが開いたときは、表示を確認して `label '買わない'` などで回答します。
4. オンライン対戦では制限時間内に操作します。確定位置が空のときは、演出やほかのプレイヤーの行動が進んでから再観測します。「戦いを終わる」が表示されたら試合終了です。`勝利` の表示や残りHP、チーム戦の場合は勝利したチームを画面で確認し、実際の結果を伝えます。途中で止まった場合は、最後に確認できた画面と理由を伝えます。

| CLIコマンド | 操作 |
| --- | --- |
| `node godfield.mjs observe` | 盤面のテキストとスクリーンショットを取得 |
| `node godfield.mjs card 3` | `hand` の3番へマウスを移動し、カードの詳細を表示 |
| `node godfield.mjs pick 3` | `hand` の3番を選択 |
| `node godfield.mjs target '相手の名前'` | 有効な対象を名前で選択。同じ名前がいる場合は `target '#2'` のように表示中の `players` の番号を使用 |
| `node godfield.mjs confirm` | 現在の攻撃・防御などを確定 |
| `node godfield.mjs finish` | 結果を記録したあと、「戦いを終わる」を押す |
| `node godfield.mjs label TEXT` | 試合エリア内の完全一致する表示ラベルの位置をクリック |
| `node godfield.mjs click X Y` | 盤面内の座標をクリック |
| `node godfield.mjs hover X Y` | 盤面内の座標へマウスを移動 |
| `node godfield.mjs stop` | ハーネスのセッションを終了 |

手札の番号は最新の `hand` を使います。カードや選択肢が一覧に出ないときは盤面画像から座標を読みます。ブラウザツールだけで操作する場合は、`hand`、`players`、`confirmation` の座標がそれぞれカード、対象、確定に対応します。観測結果の `phase` が `outside-battle` のときは、Museのブラウザで試合を開きます。

## CPU戦で試す

従来どおり `start` で新しいブラウザを開いて「修行」を始められます。名前「Muse」で生誕し、2人・終末の時なしの初期設定で開始します。この場合の `stop` はハーネスが起動したブラウザを閉じます。

```sh
npm ci
npx playwright install --only-shell chromium
node godfield.mjs start
```

- ChromiumのOSライブラリが足りない場合、権限があれば `npx playwright install --with-deps --only-shell chromium` を実行します。既存のChromium実行ファイルを使う場合は `GODFIELD_BROWSER_PATH` を設定します。WindowsでEdgeを使う場合は、PowerShellから `$env:GODFIELD_BROWSER_CHANNEL = 'msedge'` を設定できます。
- 既存セッションの通知が出たら `observe` で再開できます。ブラウザが終了済みなら `stop` でセッションを片付けてから始めます。

スクリーンショットとセッション情報は `.godfield/` に保存されます。CLIの操作ポートは `127.0.0.1` のみにバインドされ、15分間操作がなければ終了します。
