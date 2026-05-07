# Mouse Server 取扱説明書

本書は、Mouse Server の取扱説明書である。  

---

## 目次

1. [システム概要](#1-システム概要)
2. [日常運用の使い方](#2-日常運用の使い方)
3. [画面と機能の説明](#3-画面と機能の説明)
4. [システム構成と主要ファイル](#4-システム構成と主要ファイル)
5. [通信仕様](#5-通信仕様)
6. [modules 拡張手順](#6-modules-拡張手順)
7. [Tampermonkey relay 拡張手順](#7-tampermonkey-relay-拡張手順)
8. [Server 側機能追加手順](#8-server-側機能追加手順)
9. [証明書運用手順](#9-証明書運用手順)
10. [設定ファイルとバージョン管理](#10-設定ファイルとバージョン管理)
11. [ビルドと配布](#11-ビルドと配布)
12. [変更内容ごとの編集箇所早見表](#12-変更内容ごとの編集箇所早見表)
13. [確認手順](#13-確認手順)
14. [保守上の注意](#14-保守上の注意)

---

## 1. システム概要

### 1.1 何をするシステムか

Mouse Server は、Windows PC 上で HTTPS + Socket.IO サーバーを起動し、スマートフォンやタブレットを次の用途で使うためのローカル LAN 向け操作システムである。

- トラックパッド
- キーボード入力
- 汎用ショートカットパネル
- 動画再生用リモコン
- モニター切替リモコン

現行実装では、動画操作を次の 2 系統で扱う。

- `relay`: Tampermonkey 経由でブラウザ上の `<video>` を遠隔操作する系統
- `monitor`: Windows 上のローカル再生アプリを監視し、再生位置を PWA へ返す系統

### 1.2 基本構造

```text
Smartphone / Tablet
  └─ PWA 画面
      ├─ トラックパッド
      ├─ テキスト入力
      ├─ modules ボタン
      └─ モニター切替ボタン
             │
             ▼
        HTTPS / WSS
             │
             ▼
Windows PC
  └─ Mouse_Server.py
      ├─ Flask
      ├─ Flask-SocketIO
      ├─ PySide6 GUI
      ├─ Windows API 操作
      ├─ WMI モニター監視
      └─ 外部 modules 読み込み
             ▲
             │
Tampermonkey relay
  └─ ブラウザ上のサイト機能を中継
```

補足:

- PWA は controller として常時接続する
- Tampermonkey スクリプトは relay として接続する
- `Mouse_Server.py` はアクティブアプリ名を監視し、monitor 対象アプリならローカル再生位置も配信する

### 1.3 拡張の基本方針

本システムは、将来の変更を次の 3 箇所に分離する方針で構成している。

1. `modules/*.js`
   ボタンパネルを増やす、並べ替える、送信内容を変更する
2. `tampermonkey/video_remote_bridge.user.js`
   ブラウザ上の relay 対応サイトや relay コマンドを増やす
3. `Mouse_Server.py`
   Windows 側の新機能、新しいイベント、新しい API を増やす

このため、説明の重点は「現状の個別ボタン一覧」ではなく「将来どこに何を書けばよいか」に置く。

---

## 2. 日常運用の使い方

### 2.1 起動方法

1. `MouseServer.exe` を起動する  
   または開発時は次を実行する

```powershell
py -3 Mouse_Server.py
```

2. 起動後、サーバーは自動で開始される
3. GUI の Dashboard に URL が表示される
4. スマートフォンでその URL を開く

### 2.2 起動後の常駐動作

- 本アプリは起動後、システムトレイに常駐する
- ウィンドウ右上の閉じる操作は、通常の終了ではなく非表示動作として扱われる
- 完全終了したい場合は、Dashboard の終了ボタンまたはトレイメニューの終了を使う

### 2.3 ダッシュボードを再表示する方法

1. Windows の通知領域にある本アプリのトレイアイコンを探す
2. アイコンを左クリックする
3. 非表示中ならダッシュボードが再表示される
4. 右クリックするとメニューから表示と終了を選べる

### 2.4 スマートフォンからの基本操作

- 上半分: トラックパッド
- 下部モジュール領域: 任意ボタン群
- 最下部入力欄: 文字入力
- 上部ボタン: モニター切替

### 2.5 初回利用時の確認項目

1. PC とスマートフォンが同じ LAN に接続されていること
2. `https://<PC名>.local:<port>` で開けること
3. 証明書エラーが出ないこと
4. PWA が開き、緑の接続状態になること
5. トラックパッドでマウスが動くこと

---

## 3. 画面と機能の説明

### 3.1 Dashboard タブ

Dashboard は日常運用の中心画面である。

#### 主な表示項目

- ポート番号入力欄
- サーバー起動状態
- 接続 URL
- URL コピーボタン
- 接続クライアント数
- モニター数
- 接続中クライアント一覧
- `ログオン時に管理者権限で自動起動` チェックボックス
- アプリ終了ボタン

#### 主な用途

- サーバーの待受ポート確認
- 現在の接続 URL 確認
- スマートフォンへ渡す URL のコピー
- 今つながっている controller / relay の確認
- タスクスケジューラへの自動起動登録と解除
- アプリケーション完全終了ボタン
- tray icon の色変化と接続状態の照合

#### Tips: 自動起動チェックボックスの挙動

- `接続中のデバイス` カードの直下にあり、Windows ログオン時の自動起動タスクを登録または解除する
- 起動時にタスクスケジューラを確認し、既に登録済みならチェック状態を自動復元する
- チェック ON で `schtasks /Create /RL HIGHEST /SC ONLOGON /DELAY 0000:05` 相当の登録を行う
- チェック OFF で `schtasks /Delete` により登録済みタスクを削除する
- 登録や解除に失敗した場合はチェック状態を元に戻し、理由は Log タブへ出力する
- EXE 版以外の開発実行時は使用できず、チェックボックスはグレーアウトされる
- この登録は管理者権限での実行を前提とし、権限が足りない場合は `schtasks` が失敗する
- EXE の配置場所が変わった場合は、起動時に既存タスクの登録先パスを確認し、必要なら自動で再登録する
### 3.2 Log タブ

Log タブは運用ログを確認する画面である。

#### 表示される主な内容

- サーバー起動
- クライアント接続
- クライアント切断
- モニター数変更
- URL コピー
- `[relay]` / `[monitor]` を含む動画連携ログ

#### 用途

- つながらない原因の切り分け
- relay が接続しているかの確認
- サーバー起動有無の確認
- monitor 対象アプリが切り替わった時刻の確認

### 3.3 App タブ

App タブは、現在前面にあるアプリ名と、アプリ切替ログを確認する画面である。

#### 用途

- `smart_key` で参照する EXE 名の確認
- アクティブアプリ分岐設定の確認
- どの EXE 名で判定すべきかの調査
- monitor 対象アプリに入った直後の同期動作の確認

### 3.4 Key Assign タブ

Key Assign タブは、`modules/*.js` を解析して、ボタンと送信内容を一覧表示する画面である。

#### 用途

- モジュール追加後の確認
- 送信内容の目視確認
- 将来の保守時に「このボタンが何を送るか」を把握する

補足:

- `relay` 系の行は `command:` 付きで表示される
- 長押し連打を無効化したボタンはラベルが下線付きで表示される
- `smart_key` はアプリ別の分岐内容が改行付きで展開表示される

### 3.5 PWA 操作仕様

#### トラックパッド

- 1 本指移動: マウス移動
- 1 回タップ: 左クリック
- 2 回タップ: ダブルクリック
- 長押しして離す: 右クリック
- 長押しして動かす: ドラッグ
- 右下スクロールゾーン上下: スクロール

#### テキスト入力欄

- 文字を入れて Enter: 文字列貼り付け
- 空欄で Enter: `Enter`
- 空欄で Backspace: `Backspace`
- 空欄で Backspace を高速 3 回: `Ctrl+A` + `Backspace`

#### モニター切替ボタン

- `PCモード`
  - モニター台数に応じて `extend` または `internal`
- `テレビモード`
  - `DisplaySwitch.exe /external`

#### ビデオダッシュボード表示

- relay または monitor が有効な間は、トラックパッド中央ラベルが `TRACKPAD` から再生時間表示へ切り替わる
- `video_time_update` を受けたあとは、再生中なら 100ms ごとに時刻表示を補間更新する
- 音量変更時は `音量: xx%`、速度変更時は `速度: x.x` を約 1 秒間オーバーレイ表示する
- relay / monitor が外れると、表示は `TRACKPAD` に戻る

制約:

- relay はブラウザ側から時刻、音量、再生速度を返せる
- monitor は常時ポーリングではなく、接続直後と対応キー操作直後にだけ時刻更新を送る
- そのため monitor の時刻表示は、relay よりも更新契機が少ない
- monitor 側の音量表示や再生速度表示は、現行方式では技術的に取得していないため非対応である

#### 接続状態の色

- グレー: 未接続またはオフライン
- 緑: controller のみ接続
- マゼンタ: controller に加えて relay または monitor が有効

tray icon 側では、controller がいない状態でも video 連携だけ有効ならシアン系の状態を使う。

#### 修飾キーのホールド
- `f_keys.js` の 5 段目には `Shift` `Ctrl` `Alt` `Win` がある
- これらは `holdKey` オプション付きで実装されており、1 回タップで押下、もう 1 回で解除する
---

## 4. システム構成と主要ファイル

### 4.1 主要ファイル

#### サーバー・PWA 本体
| パス | 役割 |
| :--- | :--- |
| `Mouse_Server.py` | サーバー本体、GUI、本体ロジック、Windows 操作 |
| `templates/index.html` | PWA 画面本体 |
| `templates/sw.js` | Service Worker |
| `static/js/main.js` | トラックパッド、入力欄、接続表示、relay 表示 |
| `static/js/modules-engine.js` | modules 読み込みとボタン制御エンジン |

#### 拡張 (Modules / Relay)
| パス | 役割 |
| :--- | :--- |
| `modules/*.js` | 外部モジュール定義 |
| `tampermonkey/video_remote_bridge.user.js` | relay 本体 (ブラウザ側中継スクリプト) |

#### 証明書関連
| パス | 役割 |
| :--- | :--- |
| `mkcert/mkcert.exe` | 証明書生成ツール |
| `cert.pem` / `key.pem` | HTTPS 用証明書と秘密鍵 |

#### 設定・ビルド関連
| パス | 役割 |
| :--- | :--- |
| `config.json` | ポート設定、初回 Firewall 登録フラグ |
| `version.json` | バージョン文字列、EXE メタ情報 |
| `build.py` | PyInstaller ビルド実行スクリプト |
| `MouseServer.spec` | PyInstaller 設定ファイル |

### 4.2 フォルダ構成

```text
Mouse_Server/
├─ Mouse_Server.py
├─ build.py
├─ MouseServer.spec
├─ version.json
├─ config.json
├─ cert.pem
├─ key.pem
├─ modules/
├─ static/
│  ├─ icon.png
│  ├─ manifest.json
│  └─ js/
├─ templates/
├─ tampermonkey/
├─ mkcert/
├─ build/
└─ dist/
   └─ Mouse_Server/
```

### 4.3 起動時の基本動作

1. `config.json` 読み込み
2. GUI 初期化
3. EXE 実行時は Windows Firewall ルールを確認し、必要なら現在パスで再登録
4. 自動起動タスクの登録状態を確認し、チェックボックス表示へ反映
5. 既存の自動起動タスクが旧パスを指していれば再登録
6. モニター監視スレッド起動
7. サーバー自動起動
8. `https://<hostname>.local:<port>` で待受開始
9. PWA アクセス受付

### 4.4 現在の動画連携構成

現行コードの動画連携は、次の責務分担で動いている。

- `modules/video.js`
  - PWA 上の動画操作ボタン群
  - `smart_key` を使い、ローカルプレイヤーと relay 向け命令を切り替える
- `tampermonkey/video_remote_bridge.user.js`
  - 対象サイト上の `<video>` を直接操作する
  - 再生位置、再生中フラグ、速度、音量を relay で返す
- `Mouse_Server.py`
  - relay の中継
  - monitor 対象アプリの監視
  - PWA へ `server_status` と `relay` を再配信する

補足:

- relay はブラウザ上の動画要素から都度状態を返せる
- monitor は接続直後とキー操作直後に再生位置を取り直して返す方式で、常時の状態配信はしない
- monitor では現行実装上、音量と再生速度は返していない

### 4.5 monitor 対象判定の考え方

ローカルアプリ監視は、`Mouse_Server.py` 内の `VIDEO_MONITOR_REGISTRY` を基点にしている。

- キー: プロセス名のキーワード
- 値: そのアプリ向けの取得関数

現行では `potplayer` が登録済みである。新しいローカルプレイヤーを増やす場合は、同じ形式で関数を追加し、レジストリへ追記する。

---

## 5. 通信仕様

### 5.1 Flask Routes

| Route | 内容 |
| --- | --- |
| `/` | PWA 本体 |
| `/api/status` | クライアント数、モニター数、バージョン |
| `/api/modules` | `modules` フォルダ内 `.js` 一覧 |
| `/sw.js` | Service Worker |
| `/manifest.json` | Manifest |
| `/static/modules/<path>` | 外部モジュール配信 |
| `/static/<path>` | 静的ファイル配信 |

### 5.2 Socket.IO Events

#### クライアント -> サーバー

| Event | 用途 |
| --- | --- |
| `move` | 相対マウス移動 |
| `mouse_down` | マウスボタン押下 |
| `mouse_up` | マウスボタン離し |
| `click` | クリック、ダブルクリック |
| `scroll` | ホイール操作 |
| `text` | 文字列貼り付け |
| `key` | 単体キーまたはショートカット |
| `key_down` | ホールド系キー押下 |
| `key_up` | ホールド系キー解放 |
| `smart_key` | アクティブアプリ別分岐付き送信 |
| `relay` | relay broadcast 用データ送信 |
| `server_exec` | サーバー側命令実行 |

#### サーバー -> クライアント

| Event | 用途 |
| --- | --- |
| `server_status` | サーバー状態通知 |
| `relay` | relay broadcast |
| `request_video_status` | relay へ状態再送要求 |

### 5.3 `server_status` の主な内容

`server_status` には、単なる接続数以外に現在の UI 状態判定に使う値も含まれる。

| キー | 内容 |
| --- | --- |
| `monitors` | 検出モニター台数 |
| `clients` | 接続クライアント数 |
| `version` | サーバーバージョン |
| `video_relay_connected` | relay:video が接続中か |
| `video_monitor_active` | monitor 対象アプリが有効か |
| `theme` | 状態色定義 |

### 5.4 relay で実際に流している代表データ

現行実装で PWA が受け取る代表的な `relay` payload は次の通り。

- `video_cmd`
  - PWA から relay へ送る動画操作命令
- `video_time_update`
  - relay または monitor から返る再生位置、総時間、再生中フラグ、速度
- `video_volume_update`
  - relay から返る音量表示用データ

---

## 6. modules 拡張手順

### 6.1 役割

`modules/*.js` は、PWA 下部のボタンパネルを外部差し替え可能にするための仕組みである。  
EXE 本体に埋め込まず外に出しているため、機能追加時はここを優先して編集する。

### 6.2 配置ルール

- 配置先: `modules/`
- 拡張子: `.js`
- `/api/modules` で自動列挙される
- PWA 接続時に `/static/modules/<file>` として読み込まれる
- 表示順は `order` が小さいほど前

### 6.3 最小構成

```javascript
(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "sample",
        order: 50,
        height: "220px",
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(60, 1fr)",
            gridTemplateRows: "repeat(4, 45px)",
            gap: "5px",
            padding: "10px"
        },
        render: (api) => {
            const buttons = [];

            buttons.push(api.createButton("F5", () => api.socket.emit('key', {
                key: 'f5'
            }), {
                gridColumn: "1 / span 10",
                gridRow: "1",
                bg: "#333"
            }));

            return buttons;
        }
    });
})();
```

### 6.4 モジュール定義で使う項目

| 項目 | 内容 |
| --- | --- |
| `name` | モジュール名 |
| `order` | 表示順 |
| `height` | 表示高さ |
| `style` | モジュール全体 CSS |
| `render(api)` | ボタン生成処理 |

### 6.5 `api.createButton()` の書式

```javascript
api.createButton("表示名", () => api.socket.emit('key', {
    key: 'enter'
}), {
    gridColumn: "1 / span 10",
    gridRow: "1",
    bg: "#2c3e50",
    disableLongPress: true
});
```

### 6.6 `createButton` で使う主なオプション

| オプション | 用途 |
| --- | --- |
| `gridColumn` | 横配置 |
| `gridRow` | 縦配置 |
| `bg` | 背景色 |
| `fontSize` | 文字サイズ |
| `fontWeight` | 太字 |
| `borderRadius` | 角丸 |
| `disableLongPress` | 長押しリピート無効化 |
| `holdKey` | 修飾キーのトグル押下 |

### 6.7 ボタンから送る基本コマンド

#### 6.7.1 単体キー

```javascript
api.socket.emit('key', { key: 'f11' });
```

#### 6.7.2 ショートカット

```javascript
api.socket.emit('key', { key: 'ctrl+shift+t' });
```

#### 6.7.3 サーバー命令

```javascript
api.socket.emit('server_exec', {
    action: 'display_switch',
    mode: 'external'
});
```

または

```javascript
api.socket.emit('server_exec', {
    action: 'key',
    key: 'f'
});
```

#### 6.7.4 relay 命令

```javascript
api.socket.emit('relay', {
    type: 'video_cmd',
    action: 'play_pause'
});
```

### 6.8 `smart_key` の記述仕様

`smart_key` は、前面アプリごとに送信内容を切り替えたいときに使う。  
モジュール追加時にアクティブアプリ別分岐を入れたい場合は、この書式だけを使えばよい。

```javascript
api.socket.emit('smart_key', {
    "example.exe": { _type: "key", key: "space" },
    "default": { _type: "relay", type: "video_cmd", action: "play_pause" }
});
```

#### ルール

- キーは EXE 名
- 前面アプリ名と一致した設定が使われる
- 一致しなければ `default` が使われる
- `_type: "key"` のときは `key` を送る
- `_type: "relay"` のときは relay payload を送る

### 6.9 `holdKey` の使い方

修飾キーを「押しっぱなし / 解除」型で扱いたい場合は `holdKey` を使う。

```javascript
api.createButton("Ctrl", null, {
    gridColumn: "1 / span 14",
    gridRow: "5",
    bg: "#555",
    holdKey: "ctrl"
});
```

この形式では通常の `onClick` は不要で、エンジン側が `key_down` / `key_up` を切り替えて送信する。


### 6.10 モジュール追加手順

1. `modules/xxx.js` を追加する
2. `window.MODULE_REGISTRY.push({...})` を書く
3. `order` を決める
4. `render(api)` 内に `api.createButton()` を並べる
5. 必要な `socket.emit()` を書く
6. サーバーを起動して PWA を再読み込みする
7. GUI の `Key Assign` タブで送信内容を確認する

### 6.11 モジュール再読み込みとバージョン更新

PWA は Service Worker を持つため、フロント側変更が即時反映されないことがある。  
特に modules の変更後は、`version.json` の `version` を更新しておくと、PWA 側でバージョン不一致が検出され、Service Worker 更新と再読み込みが走る。

その結果、モジュール一覧とキーボード系ボタン群を含むフロント全体が新バージョンとして再読み込みされる。  
モジュール変更時は、原則として `version.json` も更新すること。

---

## 7. Tampermonkey relay 拡張手順

### 7.1 役割

`tampermonkey/video_remote_bridge.user.js` は、ブラウザ上のサイト機能と Mouse Server を中継する。  
現行実装は主に動画操作を対象としているが、構造自体は「サイトごとの条件判定とコマンド中継」の一般形として理解してよい。

### 7.2 Tampermonkey の導入方法

#### Chrome への導入

1. Chrome で Chrome Web Store を開く
2. `Tampermonkey` 拡張機能をインストールする
3. Chrome の拡張機能一覧から Tampermonkey を開く
4. `Create a new script` または `新規スクリプト` を選ぶ
5. `tampermonkey/video_remote_bridge.user.js` の内容を全文コピーして貼り付ける
6. 保存する

#### 既存スクリプトを更新する場合

1. Tampermonkey ダッシュボードを開く
2. 対象スクリプトを開く
3. リポジトリ内の最新版内容で上書きする
4. 保存する

### 7.3 relay 側で固定的に見直す項目

- `@match`
- `@connect`
- `MOUSE_SERVER_URL`
- `FORCE_CONNECTION`
- `GIVE_UP_TIMEOUT`

PC 名、ポート、対象サイトが変わる場合は、ここを修正する。

### 7.4 relay が接続を開始する条件

現行スクリプトは、次の条件を満たしたときだけ relay 接続を作る。

- `window.top` のメインウィンドウである
- 対象ホストに一致する
- `targets` のページ条件を満たす
- `condition()` が真になる
- ページにフォーカスがある、または全画面中である

条件を外れた場合は relay 側から自発的に切断する。

### 7.5 `CATEGORIES` の意味

`CATEGORIES` は「どの条件で、このサイトカテゴリを有効化するか」を定義する領域である。  
現行では動画用途が中心だが、概念としては video 固定ではない。

#### 主な要素

| 項目 | 意味 |
| --- | --- |
| `id` | カテゴリ識別子 |
| `name` | relay 接続時の名前 |
| `targets` | ホストごとの対象ページ条件 |
| `condition` | そのカテゴリを有効化してよい最終条件 |
| `actions.common` | 共通コマンド処理 |
| `actions.overrides` | サイト固有上書き処理 |

### 7.6 `CATEGORIES` の汎用例

```javascript
{
    id: 'sample_module',
    name: 'sample',
    targets: {
        'www.example.com': () => location.pathname.startsWith('/watch')
    },
    condition: () => {
        return document.querySelector('.player-root') !== null;
    },
    actions: {
        common: {
            'sample_action': () => {
                document.querySelector('.sample-button')?.click();
            }
        },
        overrides: {
            'www.example.com': {
                'sample_action': () => {
                    document.querySelector('.sample-button')?.click();
                }
            }
        }
    }
}
```

### 7.7 新しいサイトを追加する手順

1. Tampermonkey の `@match` に対象 URL を追加する
2. `@connect` と `MOUSE_SERVER_URL` を現行環境に合わせる
3. `CATEGORIES` にカテゴリを追加する
4. `targets` にホストごとの対象ページ条件を書く
5. `condition` に「このカテゴリを有効化してよいか」の最終条件を書く
6. `actions.common` または `actions.overrides` にコマンド処理を書く
7. 必要なら `modules/*.js` 側にボタンを追加する

### 7.8 `condition` の考え方

`condition` は「そのカテゴリを起動してよいか」を判定する条件である。  

例:

- 動画カテゴリなら `<video>` があるか
- 独自プレイヤーカテゴリなら `.player-root` があるか
- スライド操作カテゴリなら `.slide-container` があるか

### 7.9 新しい relay コマンドを追加する手順

relay コマンド追加は原則として 2 箇所で行う。

1. `modules/*.js` 側で `socket.emit('relay', ...)` または `smart_key` を追加する
2. `video_remote_bridge.user.js` 側でその `action` を処理する

#### 例: `subtitle_toggle`

modules 側:

```javascript
api.socket.emit('relay', {
    type: 'video_cmd',
    action: 'subtitle_toggle'
});
```

Tampermonkey 側:

```javascript
common: {
    'subtitle_toggle': () => {
        document.querySelector('.subtitle-button')?.click();
    }
}
```

### 7.10 `smart_key` と relay の併用例

ローカルプレイヤーとブラウザ relay を両対応したい場合は `smart_key` を使う。

```javascript
api.socket.emit('smart_key', {
    "PotPlayerMini64.exe": { _type: "key", key: "s" },
    "default": { _type: "relay", type: "video_cmd", action: "subtitle_toggle" }
});
```

### 7.11 relay から返す状態データ

#### 再生位置同期

```javascript
socket.emit('relay', {
    type: 'video_time_update',
    currentTime: v.currentTime,
    duration: v.duration,
    isPlaying: !v.paused,
    playbackRate: v.playbackRate
});
```

#### 音量同期

```javascript
socket.emit('relay', {
    type: 'video_volume_update',
    volume: Math.round(v.volume * 100)
});
```

#### 新しい UI 表示を増やす場合

PWA 側の `socket.on('relay', ...)` に新しい `type` を処理する分岐を追加する。

補足:

- 接続直後は relay 側から 1 回現在時間を送る
- サーバーが `request_video_status` を送った場合も、relay 側は現在時間を再送する
- `<video>` の `play` `pause` `seeked` にもフックしているため、手元操作後も再同期される

---

## 8. Server 側機能追加手順

### 8.1 新しい Socket.IO event を追加する

`Mouse_Server.py` の `setup_socket_events()` に追加する。

```python
@self.socketio.on('my_event')
def handle_my_event(data):
    value = data.get('value')
    # 必要な処理
```

### 8.2 新しい HTTP API を追加する

`setup_routes()` に追加する。

```python
@self.app.route('/api/example')
def example():
    return jsonify({'ok': True})
```

### 8.3 PWA 側から呼ぶ例

```javascript
socket.emit('my_event', { value: 123 });
```

### 8.4 relay 以外の broadcast を送りたい場合

```python
self.socketio.emit('event_name', {'x': 1})
```

### 8.5 `server_exec` に新命令を増やす例

```python
elif action == 'open_app':
    subprocess.Popen(['notepad.exe'])
```

対応する modules 側:

```javascript
api.socket.emit('server_exec', {
    action: 'open_app'
});
```

### 8.6 monitor 対象アプリを増やす場合

ローカルプレイヤー監視を増やす場合は、`Mouse_Server.py` の次の流れで追加する。

1. そのアプリ向けの取得関数を作る
2. `VIDEO_MONITOR_REGISTRY` に `"<キーワード>": 関数名` を追加する
3. 必要なら `modules/video.js` の `smart_key` 分岐へその EXE 名を追加する

現行の連携では、アプリ切替直後やキー操作直後に 0.1 秒刻みで再生情報取得をリトライし、総時間が取れた時点で PWA へ返している。

この monitor 連携は「現在位置と再生中かどうか」を返す用途に絞っており、音量表示や再生速度表示は技術的に対応していない。

---

## 9. 証明書運用手順

### 9.1 基本方針

本システムは HTTPS 前提で動作する。  
そのため `cert.pem` と `key.pem` は必須である。

サーバー起動時の探索順:

1. EXE と同じ階層
2. 開発実行時のリソースパス

#### Tips: `mkcert.exe` の役割

- `mkcert/mkcert.exe` は、ローカル開発用の HTTPS 証明書を作るツールである
- 公開認証局は使わず、PC 内にローカル専用のルート CA を作り、その CA で `cert.pem` を発行する
- `-install` は、ローカル用ルート CA を作成し、現在の PC の信頼ストアへ登録する
- `-cert-file cert.pem -key-file key.pem "<PC名>.local" "localhost"` は、指定したホスト名向けの `cert.pem` と `key.pem` を生成する
- `-CAROOT` は、mkcert がルート CA を保存しているフォルダを表示する
- `cert.pem` / `key.pem` はプロジェクトが直接使うファイルで、`rootCA.pem` / `rootCA-key.pem` は mkcert が内部で使う親証明書と親鍵である

### 9.2 現在の想定ホスト名

現在の運用前提ホスト名は次の通り。

- `<PC名>.local`
- `localhost`

PC 名が変わる場合や IP 直指定で運用する場合は、証明書を再生成すること。

### 9.3 `cert.pem` と `key.pem` の再生成手順

#### 手順 1: 現在の PC 名を確認する

```powershell
hostname
```

#### 手順 2: mkcert のルート CA を PC にインストールする

```powershell
.\mkcert\mkcert.exe -install
```

#### 手順 3: ホスト名用証明書を作る

```powershell
.\mkcert\mkcert.exe -cert-file cert.pem -key-file key.pem "<PC名>.local" "localhost"
```

このコマンドを実行すると、カレントディレクトリに `cert.pem` と `key.pem` が生成される。

#### 手順 4: IP 運用もする場合は IP も SAN に含める

```powershell
.\mkcert\mkcert.exe -cert-file cert.pem -key-file key.pem "<PC名>.local" "localhost" "192.168.1.10"
```

#### 手順 5: 配布用フォルダにも反映する

再ビルドしない場合は、配布物側にも手動反映する。

1. `dist/Mouse_Server/` を開く
2. 既存の `cert.pem` を新しい `cert.pem` に置き換える
3. 既存の `key.pem` を新しい `key.pem` に置き換える
4. relay を使うなら `tampermonkey/video_remote_bridge.user.js` の URL も見直す

### 9.4 証明書更新が必要なタイミング

- 証明書期限切れ
- PC 名変更
- `.local` から IP 運用への変更
- スマートフォン側でホスト名不一致エラーが出る

### 9.5 iPhone で mkcert ルート CA を信頼する手順

mkcert で作成した `cert.pem` を iPhone が信頼するためには、ホスト証明書ではなく mkcert のルート CA を iPhone 側へ入れて信頼する必要がある。

#### 手順 1: PC 上で mkcert の CA 保存場所を調べる

```powershell
.\mkcert\mkcert.exe -CAROOT
```

#### 手順 2: そのフォルダを開く

このフォルダは mkcert がローカル開発用に使うルート CA の保存場所である。
環境によって場所は異なるため、固定パスは書かず、毎回 `.\mkcert\mkcert.exe -CAROOT` の結果を使うこと。

フォルダ内に通常は次のようなファイルがある。

- `rootCA.pem`
- `rootCA-key.pem`

`rootCA.pem` は配布用のルート証明書、`rootCA-key.pem` はその秘密鍵である。
このうち iPhone に渡すのは `rootCA.pem` のみであり、`rootCA-key.pem` は絶対に配布しないこと。

#### 手順 3: `rootCA.pem` を iPhone に渡す

方法例:

- AirDrop
- メール添付
- Files 共有
- iCloud Drive

必要なら拡張子を `.cer` に変更して渡してもよい。

例:

- `rootCA.pem`
- `rootCA.cer`

#### 手順 4: iPhone 側で証明書をインストールする

1. iPhone で受け取った証明書ファイルを開く
2. `プロファイルがダウンロードされました` の案内が出たら設定アプリを開く
3. `設定 > 一般 > VPNとデバイス管理` を開く
4. ダウンロード済みプロファイルを選ぶ
5. `インストール` を実行する

#### 手順 5: 明示的に信頼を有効にする

インストールだけでは信頼状態にならないため、次を行う。

1. `設定 > 一般 > 情報`
2. 一番下の `証明書信頼設定` を開く
3. 追加した mkcert のルート証明書を `オン` にする
4. 確認ダイアログで承認する

#### 手順 6: iPhone から再接続する

1. Safari で `https://<PC名>.local:<port>` を開く
2. 証明書エラーが消えていることを確認する
3. PWA をホーム画面に追加して使う場合はその後に追加する

### 9.6 証明書更新時の付随作業

1. `cert.pem` と `key.pem` を差し替える
2. `dist/Mouse_Server/` 側の証明書も差し替える
3. relay を使う場合は `video_remote_bridge.user.js` の `MOUSE_SERVER_URL` と `@connect` を見直す
4. iPhone 側で古いルート CA を使っていた場合は、必要に応じて再インストールと再信頼設定を行う

---

## 10. 設定ファイルとバージョン管理

### 10.1 `config.json`

アプリケーションの状態を永続化する設定ファイルである。

```json
{
    "port": 5000,
    "firewall_registered": false
}
```

| キー | 意味 |
| --- | --- |
| `port` | 待受ポート |
| `firewall_registered` | 初回 Firewall 登録済みフラグ |

`config.json` は初回起動時に生成される。

`firewall_registered` は、EXE 初回起動時に Windows Firewall への登録処理を一度だけ行うための状態フラグである。
`false` の間は起動時に Firewall 登録処理を試行し、成功したら `true` に更新して次回以降の重複実行を避ける。
この登録が行われていないと、同一 LAN 上のスマートフォンや他端末から待受ポートへ接続できず、Mouse Server へ通信できない場合がある。

#### Tips: Windows Firewall 登録処理の中身

- この処理は EXE 実行時のみ動き、`py -3 Mouse_Server.py` のような開発実行時には動かない
- 登録名は `MouseServer` 固定で、既存の Firewall ルールからその表示名を探す
- 既存ルールが見つかった場合は、そのルールに記録されている `Program` パスを現在の `sys.executable` と比較する
- ルールが存在しない場合、または EXE の配置場所が変わってパス不一致になった場合だけ、登録更新を行う
- パス不一致時は古い `MouseServer` ルールを削除してから、現在の EXE パスで新しい受信許可ルールを作り直す
- 作成するルールは `Inbound` `Allow` `TCP` `Profile Any` で、プログラム指定のルールとして登録される
- これにより、EXE を別フォルダへ移動したあとも古いパスのまま Firewall ルールが残る状態を避けている

#### Tips: Windows 側での確認方法

- GUI で確認する場合は、`Windows Defender Firewall with Advanced Security` を開き、`受信の規則` から `MouseServer` を探す
- 該当ルールの `プログラム` 列やプロパティを開くと、どの EXE パスに対して許可しているか確認できる
- PowerShell で確認する場合は、次のコマンドで `MouseServer` ルールの登録先プログラムを確認できる

```powershell
Get-NetFirewallRule -DisplayName "MouseServer" |
    Get-NetFirewallApplicationFilter |
    Select-Object -ExpandProperty Program
```

### 10.2 `version.json`

`version.json` は次の用途を兼ねる。

- GUI 表示用バージョン
- `/api/status` のバージョン
- Service Worker の更新トリガー
- EXE のバージョンメタ情報

### 10.3 バージョンを上げるべき場面

次の変更時は `version` を上げること。

- PWA 画面の変更
- `static/js/main.js` の変更
- `static/js/modules-engine.js` の変更
- `modules/*.js` の変更
- relay 表示に関係するクライアント処理変更
- Tampermonkey relay の表示や同期仕様変更

これにより、PWA 側がサーバーのバージョン不一致を検出し、Service Worker 更新と再読み込みが走る。

---

## 11. ビルドと配布

### 11.1 開発環境で使う主なパッケージ

| パッケージ | バージョン |
| --- | --- |
| Python | `3.12.10` |
| Flask | `3.1.2` |
| Flask-SocketIO | `5.6.0` |
| PySide6 | `6.10.1` |
| PyAutoGUI | `0.9.54` |
| pyperclip | `1.11.0` |
| WMI | `1.5.1` |
| pywin32 | `311` |
| PyInstaller | `6.19.0` |

### 11.2 依存導入

```powershell
py -3 -m pip install Flask==3.1.2 Flask-SocketIO==5.6.0 PySide6==6.10.1 PyAutoGUI==0.9.54 pyperclip==1.11.0 pywin32==311 WMI==1.5.1 PyInstaller==6.19.0
```

### 11.3 ソース起動

```powershell
py -3 Mouse_Server.py
```

### 11.4 EXE ビルド

```powershell
py -3 build.py
```

### 11.5 `build.py` が行うこと

1. `version.json` を読む
2. `build/version_info.txt` を生成する
3. PyInstaller で `MouseServer.exe` を作る
4. `modules/*.js` を `dist/Mouse_Server/modules/` にコピーする
5. `cert.pem` / `key.pem` を `dist/Mouse_Server/` にコピーする
6. `tampermonkey/video_remote_bridge.user.js` を `dist/Mouse_Server/tampermonkey/` にコピーする

### 11.6 配布物構成

```text
dist/Mouse_Server/
├─ MouseServer.exe
├─ cert.pem
├─ key.pem
├─ modules/
│  └─ *.js
└─ tampermonkey/
   └─ video_remote_bridge.user.js
```

### 11.7 配布物の用途

| ファイル | 用途 |
| --- | --- |
| `MouseServer.exe` | 本体 |
| `cert.pem` / `key.pem` | HTTPS 用 |
| `modules/*.js` | EXE 外で差し替える操作パネル |
| `tampermonkey/video_remote_bridge.user.js` | relay 導入用 |

---

## 12. 変更内容ごとの編集箇所早見表

### 12.1 スマホの操作感を変えたい

- `templates/index.html`
- `static/js/main.js`

### 12.2 ボタンを増やしたい

- `modules/*.js`
- 必要に応じて `Mouse_Server.py`

### 12.3 アクティブアプリ別分岐を増やしたい

- `modules/*.js` の `smart_key`
- 必要に応じて `App` タブで EXE 名確認

### 12.4 relay 対応サイトを増やしたい

- `tampermonkey/video_remote_bridge.user.js`

### 12.5 新しいサーバー命令を増やしたい

- `Mouse_Server.py`
- それを呼ぶ `modules/*.js`

### 12.6 PWA 側の表示を増やしたい

- `templates/index.html`
- `static/js/main.js`
- 必要に応じて relay payload

### 12.7 monitor 対応プレイヤーを増やしたい

- `Mouse_Server.py` の `VIDEO_MONITOR_REGISTRY`
- 対象取得関数
- 必要に応じて `modules/video.js`

---

## 13. 確認手順

### 13.1 modules 変更時

1. `version.json` を更新する
2. サーバーを起動する
3. PWA を再読み込みする
4. 追加ボタンが表示されることを確認する
5. GUI の `Key Assign` タブで送信内容を確認する
6. 実際に押して想定イベントになることを確認する
7. `holdKey` を使った場合は、押下と解除で見た目が切り替わることを確認する

### 13.2 Tampermonkey 変更時

1. Tampermonkey のスクリプトを更新保存する
2. 対象ページを開き直す
3. relay 接続されることを確認する
4. ボタン押下で `relay` が届くことを確認する
5. `video_time_update` と `video_volume_update` が返ることを確認する
6. フォーカスを外したときに relay が切断されることを必要に応じて確認する

### 13.3 Server 変更時

1. GUI が起動すること
2. HTTPS で `/` が開くこと
3. PWA から接続できること
4. 追加 event が送受信できること
5. monitor 追加時は対象アプリを前面にして `server_status` と時間同期が動くことを確認する

---

## 14. 保守上の注意

- modules は EXE 内ではなく外部コピー前提
- relay 拡張は Tampermonkey 側が主系
- modules 変更時は `version.json` 更新を併用する
- 証明書更新時は relay 側 URL も同時に見直す
- iPhone 利用時はルート CA 信頼設定まで行わないと HTTPS エラーが消えない
- ソース実行時は Firewall 自動登録を前提にしない
