# Mouse Server

Mouse Server は、Windows PC を HTTPS + Socket.IO で待ち受けさせ、スマホからマウス・キーボード・動画操作を行うためのローカル LAN 向けリモート操作ツールです。  
構成は大きく 4 層です。

1. `Mouse_Server.py`
   Windows 側の本体。PySide6 GUI、Flask、Socket.IO、Windows API 操作をまとめて担当します。
2. `templates/` + `static/`
   スマホから開く PWA 画面です。トラックパッド、モジュールボタン、テキスト入力を提供します。
3. `modules/*.js`
   下部の操作パネルを構成する外部モジュールです。ボタン配置と押下時の送信イベントを定義します。
4. `tampermonkey/video_remote_bridge.user.js`
   PC 側ブラウザ上の動画サイトと Socket.IO を橋渡しする relay スクリプトです。

## 何ができるか

- スマホをトラックパッドとして使う
- 左クリック、ダブルクリック、右クリック、ドラッグ、スクロールを送る
- テキスト入力を PC に貼り付ける
- 単体キーやショートカットキーを送る
- モジュール UI からブラウザ操作、F キー、動画操作を行う
- Tampermonkey relay 経由で YouTube / bilibili / Lemino の動画操作と状態同期を行う
- Windows の `DisplaySwitch.exe` を使ってモニター構成を切り替える

## 動作前提

- OS は Windows 前提です
- HTTPS 用に `cert.pem` / `key.pem` が必要です
- スマホと PC は同じ LAN にいる前提です
- relay 機能を使う場合は、PC 側ブラウザに Tampermonkey が必要です

Windows 前提になっている理由は以下です。

- `ctypes.windll` でマウスイベントを送っている
- `WMI` でモニター台数を監視している
- `DisplaySwitch.exe` を呼んでいる
- PowerShell で Windows Firewall の登録を行っている

## 全体構成

```text
Phone / Tablet
  └─ PWA UI
      ├─ trackpad 操作
      ├─ text input
      └─ modules/*.js のボタン
             │
             ▼
      HTTPS / WSS
             │
             ▼
Windows PC: Mouse_Server.py
  ├─ Flask routes
  ├─ Socket.IO events
  ├─ PySide6 GUI / tray
  ├─ pyautogui / pyperclip
  ├─ ctypes mouse_event / SendInput
  └─ WMI monitor watcher
             ▲
             │
   Tampermonkey relay
      └─ 動画サイト上の <video> と接続
```

## 主要ファイル一覧

| パス | 役割 |
| --- | --- |
| `Mouse_Server.py` | サーバー本体、GUI、Socket.IO、Windows 制御 |
| `build.py` | PyInstaller ビルド実行スクリプト |
| `MouseServer.spec` | PyInstaller の spec。現状の配布再現は `build.py` が基準 |
| `config.json` | ポート番号とファイアウォール登録フラグ |
| `version.json` | アプリバージョンと EXE メタデータの元 |
| `cert.pem` / `key.pem` | HTTPS 用証明書と秘密鍵 |
| `templates/index.html` | スマホ UI 本体 |
| `templates/sw.js` | PWA 用 Service Worker |
| `static/js/main.js` | トラックパッド、テキスト入力、状態表示 |
| `static/js/modules-engine.js` | モジュール読み込みと長押しリピート制御 |
| `modules/utility.js` | 汎用操作モジュール |
| `modules/video.js` | 動画操作モジュール |
| `modules/f_keys.js` | F キーと矢印キー群 |
| `tampermonkey/video_remote_bridge.user.js` | 動画サイト relay 本体 |
| `tampermonkey/relay_debug_test.user.js` | relay デバッグ用 |
| `mkcert/mkcert.exe` | 開発用証明書生成ツール |

## 起動時の流れ

### 1. アプリ起動

- `Mouse_Server.py` 起動直後に DPI 関連の設定を行います
- `config.json` を読み込みます
- `config.json` がなければデフォルト値で新規作成します
  - `port: 5000`
  - `firewall_registered: false`

### 2. GUI 初期化

PySide6 で GUI を作ります。主なタブは以下です。

- Dashboard
  - ポート設定
  - サーバー URL 表示とコピー
  - クライアント数
  - モニター数
  - 接続クライアント一覧
- Log
  - サーバーログ表示
- App
  - 現在前面にある EXE 名表示
  - アプリ切替ログ表示
- Key Assign
  - `modules/*.js` を解析して、各ボタンが何を送るかを自動表示

### 3. Firewall 登録

- `config.json` の `firewall_registered` が `false` のときだけ登録を試みます
- ただし `register_self_to_firewall()` は frozen EXE のときしか動きません
- つまり、`py -3 Mouse_Server.py` のようなソース実行では自動登録されません

### 4. モニター監視開始

- WMI の `WmiMonitorDescriptorMethods()` を使ってモニター台数を数えます
- イベント監視に失敗した場合は 5 秒ポーリングにフォールバックします
- モニター監視は「ウィンドウ表示中」または「クライアント接続中」のときに重点的に動く設計です

### 5. サーバー自動起動

- `QTimer.singleShot(100, self.toggle_server)` により、起動後ほぼ自動でサーバーを立ち上げます
- GUI を開いただけではなく、アプリ起動と同時に待受開始される前提です

## サーバー仕様

### Flask Routes

| Route | 内容 |
| --- | --- |
| `/` | スマホ UI を返す |
| `/api/status` | クライアント数、モニター数、バージョンを返す |
| `/api/modules` | `modules/*.js` の一覧を返す |
| `/sw.js` | Service Worker を返す |
| `/manifest.json` | PWA Manifest を返す |
| `/static/modules/<path>` | 外部モジュール JS を返す |
| `/static/<path>` | そのほか静的ファイルを返す |

### Socket.IO Events

#### クライアント -> サーバー

| Event | 送信元 | 内容 |
| --- | --- | --- |
| `move` | PWA | 相対マウス移動 |
| `mouse_down` | PWA | ドラッグ開始 |
| `mouse_up` | PWA | ドラッグ終了 |
| `click` | PWA | クリック / ダブルクリック / 右クリック |
| `scroll` | PWA | 縦スクロール |
| `text` | PWA | 文字列貼り付け |
| `key` | PWA / relay | 単体キーまたはショートカット |
| `relay` | relay | relay データ中継 |
| `smart_key` | PWA | アクティブアプリに応じたキーまたは relay コマンド |
| `server_exec` | PWA / relay | `display_switch` またはサーバー側キー実行 |

#### サーバー -> クライアント

| Event | 宛先 | 内容 |
| --- | --- | --- |
| `server_status` | PWA / relay | モニター数、接続数、バージョン、video relay 接続有無 |
| `relay` | 全体 broadcast | relay コマンドや動画状態同期 |
| `request_video_status` | relay | PWA 接続時に動画の現在状態を要求 |

## PWA 画面の操作方法

### トラックパッド

- 1 本指移動: マウスカーソル移動
- 1 回タップ: 左クリック
- 素早い 2 回タップ: ダブルクリック
- 長押しして離す: 右クリック
- 長押ししたまま移動: ドラッグ
- 右下のスクロールゾーンで上下: スクロール
- 2 本指目を右下ゾーンに置いて上下: 補助スクロール

内部調整値は `templates/index.html` の `CONFIG` にあります。

| 項目 | 値 |
| --- | --- |
| `mouseBase` | `1.0` |
| `mouseAccel` | `0.12` |
| `mouseMax` | `3.5` |
| `scrollBase` | `1.0` |
| `scrollAccel` | `0.1` |
| `scrollMax` | `5.0` |
| `inertiaFriction` | `0.94` |
| `inertiaThreshold` | `0.5` |
| `visualScrollScale` | `0.6` |
| `rightClickThreshold` | `500ms` |

サーバー側ではスクロール値を `SCROLL_CLAMP_MAX = 60` でクランプし、さらに `SCROLL_MULTIPLIER = 3` を掛けています。

### テキスト入力欄

- 文字列を入れて Enter: その文字列をクリップボード経由で PC に貼り付け
- 空欄で Enter: `Enter` キー送信
- 空欄で Backspace: `Backspace` キー送信
- 空欄で Backspace を高速 3 回: `Ctrl+A` -> `Backspace` を送って一括削除

貼り付けは `pyperclip.copy()` の後に `pyautogui.hotkey('ctrl', 'v')` で行っています。

### 上部の 2 ボタン

PWA 上部にはモニター切替用ボタンがあります。

- `PCモード`
  - モニター数が 3 台なら `DisplaySwitch.exe /extend`
  - モニター数が 2 台なら `DisplaySwitch.exe /internal`
- `テレビモード`
  - 常に `DisplaySwitch.exe /external`

モニター数が 2 台または 3 台以外のときはボタンが無効化されます。

## モジュール仕様

モジュールは `modules/*.js` にあり、`/api/modules` で一覧取得されます。  
表示順は `order` で決まります。

- `utility.js`: `order = 1`
- `video.js`: `order = 2`
- `f_keys.js`: `order = 10`

`modules-engine.js` の既定動作として、モジュールボタンは長押し 400ms 後から 30ms 間隔でリピートします。  
ただし `disableLongPress: true` のボタンは単発送信です。

### utility.js

| ボタン | 送信内容 | 長押しリピート |
| --- | --- | --- |
| `ESC` | `key: esc` | なし |
| `Win+Tab` | `key: win+tab` | あり |
| `Tab` | `key: tab` | あり |
| `Win` | `key: win` | なし |
| `◀ 戻る` | `key: alt+left` | あり |
| `進む ▶` | `key: alt+right` | あり |
| `開く` | `key: ctrl+t` | なし |
| `閉じる` | `key: ctrl+w` | なし |
| `SPACE` | `key: space` | あり |
| `復元` | `key: ctrl+shift+t` | なし |
| `更新` | `key: f5` | あり |
| `BS` | `key: backspace` | あり |
| `Del` | `key: delete` | あり |
| `ENTER` | `key: enter` | なし |

### video.js

`video.js` は `smart_key` を使います。  
前面アプリが `PotPlayerMini64.exe` のときはローカルキー入力、そうでないときは relay コマンドを優先する構造です。

| ボタン | PotPlayer 前面時 | relay 側 | 長押しリピート |
| --- | --- | --- | --- |
| `◀ 1F` | `,` | `frame_backward` | あり |
| `Vol -` | `Down` | `vol_down` | あり |
| `消音` | `m` | `mute` | あり |
| `Vol +` | `Up` | `vol_up` | あり |
| `1F ▶` | `.` | `frame_forward` | あり |
| `✖` | `Alt+F4` | `Ctrl+W` | なし |
| `➕` | `F3` | `Ctrl+T` | なし |
| `全画面` | `Enter` | `fullscreen` | なし |
| `◀ 1s` | `Ctrl+Left` | `seek_backward 1` | あり |
| `◀ 5s` | `Left` | `seek_backward 5` | あり |
| `◀ 30s` | `Ctrl+Alt+Left` | `seek_backward 30` | あり |
| `PLAY / PAUSE` | `Space` | `play_pause` | なし |
| `1s ▶` | `Ctrl+Right` | `seek_forward 1` | あり |
| `5s ▶` | `Right` | `seek_forward 5` | あり |
| `30s ▶` | `Ctrl+Alt+Right` | `seek_forward 30` | あり |

### f_keys.js

| ボタン | 送信内容 |
| --- | --- |
| `F1` - `F12` | 各 Function Key |
| `Home` | `key: home` |
| `End` | `key: end` |
| `←` | `key: left` |
| `↑` | `key: up` |
| `↓` | `key: down` |
| `→` | `key: right` |
| `PgUp` | `key: pageup` |
| `PgDn` | `key: pagedown` |

## relay の仕組み

### 対応サイト

`tampermonkey/video_remote_bridge.user.js` が対応しているのは以下です。

- `youtube.com`
- `bilibili.com`
- `lemino.docomo.ne.jp`

### relay の役割

relay は以下を担当します。

- 動画サイト上の `<video>` を見つける
- Mouse Server に `type=relay&name=video` で接続する
- サーバーから来た `relay` コマンドを動画操作へ変換する
- 動画の再生位置、長さ、再生中か、再生速度、音量をサーバーへ返す

### relay 側の重要な固定値

`video_remote_bridge.user.js` には次の固定値があります。

- `MOUSE_SERVER_URL = 'https://YOUR-PC.local:5000'`
- `@connect      YOUR-PC.local`
- `FORCE_CONNECTION = true`
- `GIVE_UP_TIMEOUT = 5000`

ここは環境依存です。以下のケースでは必ず修正が必要です。

- PC 名が変わった
- ポートを 5000 以外に変えた
- `.local` ではなく IP アドレスや別名でつなぎたい

### relay の接続条件

- 対象サイトであること
- 対象ページ条件を満たすこと
  - YouTube は `/watch`
  - bilibili は `/video`
  - Lemino は `crid=` を含む
- ページに `<video>` が存在すること
- ページがフォーカス中、またはフルスクリーン中であること

### relay が返す主なデータ

| type | 内容 |
| --- | --- |
| `video_time_update` | `currentTime`, `duration`, `isPlaying`, `playbackRate` |
| `video_volume_update` | `volume` |
| `video_cmd` | サーバーから relay へ送られる操作命令 |

## GUI と運用上の癖

### システムトレイ

- 閉じる操作では完全終了せず、基本的にウィンドウを隠します
- 終了するには Dashboard の終了ボタン、またはトレイメニューの終了を使います

### トレイアイコン色

| 状態 | 色 |
| --- | --- |
| 接続なし | グレー |
| controller のみ | 青 |
| relay のみ | 緑 |
| controller + relay | オレンジ |

### URL 表示

GUI 上には `https://<hostname>.local:<port>` 形式の URL が表示されます。  
実際のコードでもサーバー起動ログはこの形式を前提にしています。

## HTTPS 証明書

### 現在置かれている証明書

`cert.pem` を `certutil -dump cert.pem` で確認した結果は以下です。

- 発行者: `mkcert PC-200405\鈴木恭平@PC-200405`
- SAN: `YOUR-PC.local`, `localhost`
- 有効開始: `2026-02-16 00:13`
- 有効期限: `2028-05-16 00:13`

つまり、今の証明書は `YOUR-PC.local` 用として作られており、少なくとも 2028-05-16 までは有効です。

### 自己署名証明書の再作成方法

このリポジトリには `mkcert/mkcert.exe` が同梱されています。  
再生成するときは、リポジトリのルートで以下を実行します。

```powershell
hostname
.\mkcert\mkcert.exe -install
.\mkcert\mkcert.exe -cert-file cert.pem -key-file key.pem "<PC名>.local" "localhost"
```

例:

```powershell
.\mkcert\mkcert.exe -cert-file cert.pem -key-file key.pem "YOUR-PC.local" "localhost"
```

### IP 接続も使いたい場合

`.local` 解決が怪しい端末では IP 接続したくなることがあります。  
その場合、証明書の SAN に IP を含めないとホスト名不一致になります。

```powershell
.\mkcert\mkcert.exe -cert-file cert.pem -key-file key.pem "YOUR-PC.local" "localhost" "192.168.1.10"
```

そのうえで以下もそろえて更新します。

- PWA にアクセスする URL
- `video_remote_bridge.user.js` の `MOUSE_SERVER_URL`
- `video_remote_bridge.user.js` の `@connect`

### 有効期限切れや更新時の対処

症状:

- ブラウザが HTTPS 警告を出す
- 以前はつながっていたのに証明書エラーになる
- PC 名や IP を変えたあとに接続できない

対処:

1. `certutil -dump cert.pem` で期限と SAN を確認する
2. 必要なら `mkcert.exe` で `cert.pem` / `key.pem` を再生成する
3. 配布済みの `dist/...` 内にも古い `cert.pem` / `key.pem` がある場合は差し替える
4. relay を使う場合は `video_remote_bridge.user.js` の URL と `@connect` も合わせて直す
5. 別端末側で mkcert のルート CA を信頼していないなら、その端末でも信頼設定を行う

注意:

- mkcert の `-install` は PC 自身の信頼設定であり、スマホが自動で信頼するわけではありません
- スマホ側から HTTPS 警告なしで使いたいなら、その端末でも同じルート CA を信頼させる必要があります

## ソースからの実行方法

### 開発環境で確認できたバージョン

2026-04-28 時点でローカル環境から確認できたバージョンは以下です。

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

### インストール例

`python` コマンドが通らない環境でも `py -3` は使える前提で書いています。

```powershell
py -3 -m pip install Flask==3.1.2 Flask-SocketIO==5.6.0 PySide6==6.10.1 PyAutoGUI==0.9.54 pyperclip==1.11.0 pywin32==311 WMI==1.5.1 PyInstaller==6.19.0
```

### 起動

```powershell
py -3 Mouse_Server.py
```

起動条件:

- `cert.pem` と `key.pem` がルートにあること
- ポートが他プロセスと競合していないこと

ソース実行時の注意:

- Firewall 自動登録は frozen EXE 前提なので、ソース実行では効きません
- 必要に応じて Windows Firewall を手動で開ける必要があります

## ビルド方法

ビルド入口は `build.py` です。

```powershell
py -3 build.py
```

`build.py` が行うこと:

1. `version.json` を読む
2. `build/version_info.txt` を生成する
3. PyInstaller onefile / noconsole / uac-admin で EXE を作る
4. `modules/*.js` を外部フォルダとして `dist` にコピーする
5. `cert.pem` / `key.pem` を `dist` にコピーする
6. `tampermonkey/video_remote_bridge.user.js` を `dist` にコピーする

### PyInstaller の埋め込み対象

`build.py` と `MouseServer.spec` から読み取れる、EXE に埋め込まれる主なものは以下です。

- `templates/`
- `static/js/`
- `static/manifest.json`
- `static/icon.png`
- `version.json`

一方で、以下は EXE 外にコピーする運用です。

- `modules/*.js`
- `cert.pem`
- `key.pem`
- `tampermonkey/video_remote_bridge.user.js`

これは、モジュールや証明書を EXE を作り直さず差し替えやすくするためです。

### build.py と dist 既存内容のズレ

現行の `build.py` は `--distpath=dist/Mouse_Server` を使います。  
つまり「今この HEAD で新しくビルドした場合」の出力先は基本的に `dist/Mouse_Server/` です。

ただし、リポジトリ内には以下のような過去ビルドのアーカイブも残っています。

- `dist/0.9.1/`
- `dist/0.11.15/`
- `dist/0.11.24/`
- `dist/0.12.2/`
- `dist/0.13.7/`
- `dist/0.17.5/`
- `dist/0.17.10/`

つまり、`dist/` の中身には「現行スクリプトの出力先」と「過去の成果物保管」が混在しています。  
README を読むときは、以下のように解釈すると混乱しにくいです。

- `build.py` が定義する現在の出力ルール: `dist/Mouse_Server/`
- 既に置かれている履歴フォルダ: 過去リリースの保管物

## フォルダ構成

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
│  ├─ utility.js
│  ├─ video.js
│  └─ f_keys.js
├─ static/
│  ├─ icon.png
│  ├─ manifest.json
│  └─ js/
│     ├─ main.js
│     └─ modules-engine.js
├─ templates/
│  ├─ index.html
│  └─ sw.js
├─ tampermonkey/
│  ├─ video_remote_bridge.user.js
│  └─ relay_debug_test.user.js
├─ mkcert/
│  ├─ mkcert.exe
│  └─ mkcert - ショートカット.lnk
├─ build/
│  ├─ version_info.txt
│  └─ MouseServer/...
└─ dist/
   ├─ Mouse_Server/            <- 現行 build.py が出力する想定先
   └─ 0.xx.xx/Mouse_Server/... <- 過去ビルド保管
```

## build/ と dist/ の成果物説明

### build/

`build/` は PyInstaller の中間生成物です。

| パス | 内容 |
| --- | --- |
| `build/version_info.txt` | `version.json` から作る Windows EXE バージョン情報 |
| `build/MouseServer/Analysis-00.toc` など | PyInstaller の解析途中ファイル |
| `build/MouseServer/warn-MouseServer.txt` | hidden import などの警告メモ |
| `build/MouseServer/xref-MouseServer.html` | 依存関係の HTML レポート |

通常、配布対象として意識するのは `dist/` の方です。

### dist/

現行 `build.py` に従うと、最終的に以下のような構成を想定します。

```text
dist/Mouse_Server/
├─ MouseServer.exe
├─ cert.pem
├─ key.pem
├─ modules/
│  ├─ utility.js
│  ├─ video.js
│  └─ f_keys.js
└─ tampermonkey/
   └─ video_remote_bridge.user.js
```

補足:

- `config.json` は `build.py` がコピーしているわけではありません
- 既存の `dist/0.17.10/Mouse_Server/config.json` のようなものは、その配布物を一度起動した結果として作られた可能性が高いです

各成果物の意味:

| ファイル | 用途 |
| --- | --- |
| `MouseServer.exe` | 本体 EXE |
| `cert.pem` / `key.pem` | HTTPS 待受用 |
| `modules/*.js` | 外部差し替え可能な操作モジュール |
| `tampermonkey/video_remote_bridge.user.js` | relay 導入用 userscript |

## バージョン管理の意味

`version.json` には以下があります。

- `version`
- `company`
- `copyright`
- `description`

この値は以下に使われます。

- GUI や PWA 上のバージョン表示
- `/api/status` の `version`
- Service Worker のキャッシュ名
- PyInstaller で埋め込む EXE バージョン情報

そのため、フロント更新時に `version.json` を上げると、PWA 側の古いキャッシュ更新トリガーにもなります。

## つまずきやすいポイント

### 1. 証明書があるのにスマホで開けない

ありがちな原因:

- スマホ側で mkcert のルート CA を信頼していない
- `YOUR-PC.local` が名前解決できていない
- IP でアクセスしているのに証明書 SAN に IP が入っていない

### 2. relay が効かない

確認ポイント:

- PC ブラウザに Tampermonkey が入っているか
- `video_remote_bridge.user.js` の `MOUSE_SERVER_URL` が現在の URL と一致しているか
- `@connect` が現在のホスト名と一致しているか
- 対応サイト、対応ページ、`<video>` 存在条件を満たしているか
- ページがフォーカスされているか、またはフルスクリーンか

### 3. PWA はつながるが動画ボタンが動かない

`video.js` は `smart_key` なので、実際には以下のどちらかが動きます。

- PotPlayer が前面ならローカルキー入力
- relay がつながっていればブラウザ動画コマンド

どちらも満たさないと見た目上ボタンを押しても期待した動画操作になりません。

### 4. EXE を配ったのに設定ファイルがない

仕様です。  
`config.json` はアプリ初回起動時に作られます。

### 5. モジュールを変えたのに画面が古い

PWA は Service Worker によるキャッシュを使います。  
更新時は以下を確認します。

- `version.json` を上げたか
- ブラウザの再読み込みをしたか
- Service Worker 更新が走ったか

## 今後メンテするときの見る順番

何か変えたいときは、だいたい以下の順で追うと早いです。

### スマホ操作の感度を変えたい

1. `templates/index.html` の `CONFIG`
2. `static/js/main.js`
3. 必要なら `SCROLL_MULTIPLIER` / `SCROLL_CLAMP_MAX`

### ボタンを増やしたい

1. `modules/*.js`
2. `static/js/modules-engine.js`
3. GUI の Key Assign タブで自動反映確認

### 動画サイト対応を増やしたい

1. `tampermonkey/video_remote_bridge.user.js`
2. `CATEGORIES` の `targets` と `actions`
3. 必要なら `modules/video.js`

### 配布物を見直したい

1. `build.py`
2. `MouseServer.spec`
3. `dist/` の現物

## ひとことで言うと

このプロジェクトは「Windows PC 上で HTTPS の Socket.IO サーバーを立て、スマホをタッチパッド兼キーボード兼動画リモコンとして使うツール」です。  
本体は `Mouse_Server.py`、UI は PWA、動画連携は Tampermonkey relay、配布は PyInstaller という理解で押さえておけば、たいていの変更点にたどり着けます。
