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
2. 自分の手番や防御の場面では、`hand` で手札の名前・効果・属性アイコン・価格・消費MPをまとめて読みます。`pick` でカードを選択し、複数枚を組み合わせるときは最新の手札番号を確認します。奇跡や追加の選択肢は、`actions` と盤面画像で確認します。
3. 相手や味方を指定する行動では、カードを選んだあとに `target` で対象を選び、`targets` と上段の表示を確認します。`confirmation.label` が示す行動を `confirm` で確定します。「許す」「祈る」も同じく `confirm` を1回実行します。`label '許す'` のように名前で指定しても、同じ確定位置を押します。「買う」「買わない」のような選択ダイアログは、表示を確認して `label '買わない'` などで回答します。
4. オンライン対戦では制限時間内に操作します。確定位置が空のときは、演出やほかのプレイヤーの行動が進んでから再観測します。「戦いを終わる」が表示されたら、勝利した預言者またはチームと残りHPを記録してください。`finish` は結果画面から退出したことを確認してから成功を返します。退出を確認できなかった場合はエラーになるため、`observe` で画面を確認します。

| CLIコマンド | 操作 |
| --- | --- |
| `node godfield.mjs observe` | 盤面のテキストとスクリーンショットを取得 |
| `node godfield.mjs hand` | 手札を順にホバーして、各カードの `detail` を取得 |
| `node godfield.mjs card 3` | 手札の3番だけをホバーして、`cardDetail` を取得 |
| `node godfield.mjs rules 属性` | 別のブラウザで公式の教典を開き、指定したタブの説明を取得 |
| `node godfield.mjs pick 3` | `hand` の3番を選択 |
| `node godfield.mjs target '相手の名前'` | 有効な対象を名前で選択。同じ名前がいる場合は `target '#2'` のように表示中の `players` の番号を使用 |
| `node godfield.mjs confirm` | 現在の攻撃・防御などを確定 |
| `node godfield.mjs finish` | 結果を記録したあと、「戦いを終わる」を押す |
| `node godfield.mjs label TEXT` | 試合エリア内の完全一致する表示ラベルの位置をクリック |
| `node godfield.mjs click X Y` | 盤面内の座標をクリック |
| `node godfield.mjs hover X Y` | 盤面内の座標へマウスを移動 |
| `node godfield.mjs stop` | ハーネスのセッションを終了 |

手札の番号は最新の観測を使います。`handScan: "changed"` は取得中に盤面が変わったことを示すので、必要なら手札を取り直します。ゲームが詳細を表示できないカードでは `detail` は `null` です。ブラウザツールだけで操作する場合は、画面をホバーしてから `readBattleScreen` を評価すると `cardDetail` を読めます。観測結果の `phase` が `outside-battle` のときは、Museのブラウザで試合を開きます。

`finish` 後の `outside-battle` も同じキーを返します。`turn`、`actor`、`self`、`board` は `null`、`targets` と `actions` は空配列です。

### ルールを調べる

試合前に `node godfield.mjs rules` を実行すると、教典の属性、災い、取引、奇跡、守護神、超常現象のタブを読みます。`rules 災い` のようにタブを指定すると、そのタブだけを取得します。教典が図鑑のアイコンだけを表示するタブでは `visualCatalog` が返ります。対戦中の個別カードの効果は `hand` または `card N` で確認できます。ブラウザツールだけを使う場合は、試合タブを残したまま別タブで [God Field](https://godfield.net/?lang=ja) を開き、「教典」を選びます。

## CPU戦で試す

従来どおり `start` で新しいブラウザを開いて「修行」を始められます。名前「Muse」で生誕し、2人・終末の時なしの初期設定で開始します。この場合の `stop` はハーネスが起動したブラウザを閉じます。

```sh
npm ci
npx playwright install --only-shell chromium
node godfield.mjs start
```

- ChromiumのOSライブラリが足りない場合、権限があれば `npx playwright install --with-deps --only-shell chromium` を実行します。既存のChromium実行ファイルを使う場合は `GODFIELD_BROWSER_PATH` を設定します。WindowsでEdgeを使う場合は、PowerShellから `$env:GODFIELD_BROWSER_CHANNEL = 'msedge'` を設定できます。
- 既存セッションの通知が出たら `observe` で再開できます。ブラウザが終了済みなら `stop` でセッションを片付けてから始めます。

### プロキシが必要なVMで起動する

設定はハーネスが起動するChromium（`start` と `rules`）に適用します。`attach` では接続先のブラウザの設定を使います。

| 環境変数 | 動作 |
| --- | --- |
| `GODFIELD_PROXY` | ブラウザ用プロキシの上書き。ローカル中継なら `http://127.0.0.1:3128`、明示的な直接接続なら `direct` を指定 |
| `https_proxy` / `HTTPS_PROXY`、`http_proxy` / `HTTP_PROXY`、`all_proxy` / `ALL_PROXY` | `GODFIELD_PROXY` が未設定のときに、この順で最初に設定されたものを使用。HTTPプロキシのユーザー名とパスワードはURLで指定でき、`no_proxy` / `NO_PROXY` は除外先に使う |
| `GODFIELD_IGNORE_HTTPS_ERRORS` | `1` で専用ブラウザの証明書エラーを無視。既定は `0`。信頼できるTLS終端プロキシを使い、そのCAをChromiumに登録できない場合に設定 |
| `GODFIELD_START_TIMEOUT_MS` | ブラウザ起動から「生誕する」の表示と対戦開始までの全体の待ち時間。既定は `180000`（3分） |

VMの認証付きプロキシにChromiumが直接接続できない場合は、VMで用意した中継先を `GODFIELD_PROXY` に指定します。ブラウザのダウンロードにはインストーラー側のプロキシ設定を使います。[Playwrightのプロキシ設定](https://playwright.dev/docs/network#http-proxy)

スクリーンショットとセッション情報は `.godfield/` に保存されます。CLIの操作ポートは `127.0.0.1` のみにバインドされ、15分間操作がなければ終了します。
