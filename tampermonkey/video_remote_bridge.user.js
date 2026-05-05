// ==UserScript==
// @name         Mouse Server [Browser Bridge]
// @namespace    http://tampermonkey.net/
// @version      0.18.12
// @description  Mouse ServerのリモコンからブラウザをJS操作で制御する汎用ブリッジスクリプト
// @author       Mouse Server
// @match        *://*.youtube.com/*
// @require      https://cdn.socket.io/4.7.2/socket.io.min.js
// @connect      YOUR-PC.local
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // メインウィンドウ以外（iframe内など）では実行しない
    if (window.self !== window.top) return;

    // ==========================================
    // 基本設定: Mouse ServerのURLを環境に合わせて変更してください
    // ==========================================
    const MOUSE_SERVER_URL = 'https://YOUR-PC.local:5000';
    const FORCE_CONNECTION = true; // trueにすると、iPhoneが繋がっていなくても常時接続します
    const GIVE_UP_TIMEOUT = 5000; // サーバー不在時に自動接続を諦めるまでの時間（ミリ秒）。0にすると永遠に再試行します

    // ==========================================
    // カテゴリ定義 (Single Source of Truth)
    // ここにモジュールごとの動作条件とコマンドをまとめます
    // ==========================================
    const CATEGORIES = [
        {
            id: 'video_module',
            name: 'video',
            // 【ドメイン : そのサイト独自の判定条件】のペアで記述
            targets: {
                'www.youtube.com': () => location.pathname.startsWith('/watch'),
                'm.youtube.com': () => location.pathname.startsWith('/watch'),
            },
            // 動作条件（ビデオ要素が存在するかどうかだけを見る）
            condition: () => !!document.querySelector('video'),

            actions: {
                // 1. 全サイトで共通して使える標準的な操作
                common: {
                    'play_pause': (v) => { v.paused ? v.play().catch(e => console.error(e)) : v.pause(); },
                    'seek_forward': (v, data) => { v.currentTime += (data.seconds || 10); },
                    'seek_backward': (v, data) => { v.currentTime -= (data.seconds || 10); },
                    'vol_up': (v) => { v.volume = Math.min(1, v.volume + 0.1); },
                    'vol_down': (v) => { v.volume = Math.max(0, v.volume - 0.1); },
                    'mute': (v) => { v.muted = !v.muted; },
                    'fullscreen': (v) => { socket?.emit('server_exec', { action: 'key', key: 'f' }); },
                    'frame_forward': (v) => { v.currentTime += 0.033; },
                    'frame_backward': (v) => { v.currentTime -= 0.033; }
                },
                // 2. サイトごとの「独自機能」や「上書き」
                overrides: {
                    'www.youtube.com': {
                        'frame_forward': () => { socket?.emit('server_exec', { action: 'key', key: '.' }); },
                        'frame_backward': () => { socket?.emit('server_exec', { action: 'key', key: ',' }); }
                    },
                }
            }
        }
        // 将来的に 'nav_module'（ページ操作）などをここに追加できます
    ];

    // ==========================================
    // 1. ドメイン判定 (Early Exit ガード)
    // ==========================================
    const currentHost = location.hostname;
    // 現在のドメインが、いずれかのカテゴリの対象ターゲットに含まれているか確認
    const activeCategories = CATEGORIES.filter(cat => currentHost in cat.targets);

    if (activeCategories.length === 0) {
        // リストにないサイトなら、余計な処理をせず0.001秒で即座に終了する
        return;
    }

    console.log(`[🔵 Mouse Server Bridge] 対象サイト確認: ${currentHost}`);

    // ==========================================
    // 接続・監視ロジック
    // ==========================================
    let socket = null;
    let hasGivenUp = false; // 諦めフラグ

    // サーバーへの接続管理（条件を満たしている時のみ接続）
    function manageConnection() {
        if (hasGivenUp) return; // 既に諦めている場合は何もしない

        const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
        const shouldBeActive = document.hasFocus() || isFullscreen;

        // フォーカスがない場合は切断
        if (!shouldBeActive) {
            if (socket) {
                console.log('[🔵 Mouse Server Bridge] フォーカス消失のため切断');
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // --- 動作条件の確認 ---
        // 1. targets[ドメイン]() でページ条件（URL等）に合致し、かつ
        // 2. condition() で要素条件（videoタグの存在等）を満たしているカテゴリを抽出
        const readyCategories = activeCategories.filter(cat =>
            cat.targets[currentHost]() && cat.condition()
        );
        if (readyCategories.length === 0) {
            // 条件を満たしていない場合は接続しない（既に繋がっていれば切る）
            if (socket) {
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // 既にソケットが存在するなら何もしない（接続済み、または接続タイムアウト待ち状態）
        if (socket) return;

        // @require で読み込まれた io をチェック
        if (typeof window.io === 'undefined') {
            console.error('[❌ Mouse Server Bridge] Socket.IOが見つかりません。@requireが正しく機能しているか確認してください。');
            return;
        }

        // ------------------------------------------

        console.log('[🔵 Mouse Server Bridge] 接続試行...');
        socket = window.io(MOUSE_SERVER_URL, {
            query: {
                type: 'relay',
                name: readyCategories[0].name
            },
            reconnection: false, // 再試行は独自の manageConnection で管理するためfalse
            timeout: GIVE_UP_TIMEOUT > 0 ? GIVE_UP_TIMEOUT : 5000,
            transports: ['websocket'],
            secure: true
        });

        socket.on('server_status', (data) => {
            const total = data.clients || 0;
            if (FORCE_CONNECTION) {
                console.log('[✅ Mouse Server Bridge] 接続中');
            } else if (total > 1) {
                console.log('[✅ Mouse Server Bridge] リモコン検出: 接続維持');
            } else {
                console.log('[💤 Mouse Server Bridge] リモコン不在: 待機状態');
                socket.disconnect();
                socket = null;
            }
        });

        // コントローラー再接続時にサーバーから時間取得を依頼される
        socket.on('request_video_status', () => {
            console.log('[📡 Mouse Server Bridge] 時間取得依頼を受信');
            sendVideoTime();
        });

        // サーバーからのコマンド受信と実行 (Routing)
        socket.on('relay', (data) => {
            if (!document.hasFocus()) return;

            // ※現在は video_cmd のみを対象としたルーティング
            if (data.type === 'video_cmd') {
                const videoCat = readyCategories.find(c => c.id === 'video_module');
                if (!videoCat) return;

                const v = document.querySelector('video');
                if (!v) return;

                const action = data.action;
                let handler = null;

                // コマンド優先順位解決: ①サイト専用の上書き → ②カテゴリ共通
                if (videoCat.actions.overrides[currentHost] && videoCat.actions.overrides[currentHost][action]) {
                    handler = videoCat.actions.overrides[currentHost][action];
                } else if (videoCat.actions.common[action]) {
                    handler = videoCat.actions.common[action];
                }

                if (handler) {
                    console.log(`[🎬 Mouse Server Bridge] 操作実行: ${action}`);
                    handler(v, data);

                    // アクション実行直後に1回だけ、生データと再生状態をUIへ送信する（オンデマンド取得）
                    if (v && !isNaN(v.currentTime) && !isNaN(v.duration)) {
                        socket.emit('relay', {
                            type: 'video_time_update',
                            currentTime: v.currentTime,
                            duration: v.duration,
                            isPlaying: !v.paused,
                            playbackRate: v.playbackRate
                        });
                    }
                } else {
                    console.warn(`[⚠️ Mouse Server Bridge] 未定義のコマンド: ${action}`);
                }
            }
        });

        socket.on('connect', () => {
            console.log('[📡 Mouse Server Bridge] サーバー到達(接続完了)');
            // 接続直後に現在時間を送信
            const v = document.querySelector('video');
            if (v && !isNaN(v.currentTime) && !isNaN(v.duration)) {
                socket.emit('relay', {
                    type: 'video_time_update',
                    currentTime: v.currentTime,
                    duration: v.duration,
                    isPlaying: !v.paused,
                    playbackRate: v.playbackRate
                });
            }
            // video要素の再生/一時停止/シーク完了 にもフック
            setupVideoListeners();
        });

        socket.on('connect_error', (err) => {
            console.error('[❌ Mouse Server Bridge] 接続失敗:', err.message);
            socket.disconnect();
            socket = null;

            // タイムアウト設定がある場合、一度失敗したら以降は諦める
            if (GIVE_UP_TIMEOUT > 0) {
                hasGivenUp = true;
                console.log(`[🛑 Mouse Server Bridge] サーバーが応答しないため、自動接続を停止しました。（再試行するにはページをリロードしてください）`);
            }
        });
        socket.on('disconnect', () => {
            console.log('[❌ Mouse Server Bridge] 切断済');
            socket = null; // 切断されたら次回のチェックで再接続できるようにリセット
        });
    }

    // video要素のイベント（play/pause/seeked）に時間送信をフックする
    let _videoEl = null;
    function sendVideoTime() {
        const v = document.querySelector('video');
        if (!socket || !v || isNaN(v.currentTime) || isNaN(v.duration)) return;
        socket.emit('relay', {
            type: 'video_time_update',
            currentTime: v.currentTime,
            duration: v.duration,
            isPlaying: !v.paused,
            playbackRate: v.playbackRate
        });
    }

    function sendVideoVolume() {
        const v = document.querySelector('video');
        if (!socket || !v) return;
        // 0.0〜1.0を0〜100に変換。ミュート時は0にする。
        const vol = v.muted ? 0 : Math.round(v.volume * 100);
        socket.emit('relay', {
            type: 'video_volume_update',
            volume: vol
        });
    }

    function setupVideoListeners() {
        const v = document.querySelector('video');
        if (!v || v === _videoEl) return; // 同じ要素には二重登録しない
        _videoEl = v;
        v.addEventListener('play', sendVideoTime);
        v.addEventListener('pause', sendVideoTime);
        v.addEventListener('seeked', sendVideoTime);
        v.addEventListener('ratechange', sendVideoTime);
        v.addEventListener('volumechange', sendVideoVolume);

        // --- バッファリング対応 ---
        v.addEventListener('waiting', () => {
            if (!socket || !v) return;
            // バッファリング中は UI 側に停止状態（isPlaying: false）として伝えることで独自進行を止める
            socket.emit('relay', {
                type: 'video_time_update',
                currentTime: v.currentTime,
                duration: v.duration,
                isPlaying: false,
                playbackRate: v.playbackRate
            });
        });
        v.addEventListener('playing', sendVideoTime); // 再開時に正常なステータスを送信

        console.log('[🎬 Mouse Server Bridge] video イベントリスナー登録完了');
    }

    // ==========================================
    // 起動と監視開始
    // ==========================================
    manageConnection();

    // フォーカス変更などのイベントで状態を再確認
    window.addEventListener('focus', manageConnection);
    window.addEventListener('blur', manageConnection);
    window.addEventListener('fullscreenchange', manageConnection);
    window.addEventListener('webkitfullscreenchange', manageConnection);

    // 後から動画が追加されるSPAサイト（YouTube等）への対策として、
    // フォーカスがある間は定期的に条件（videoタグ出現等）をチェックする
    setInterval(() => {
        if (document.hasFocus()) {
            manageConnection();
        }
    }, 2000);

})();
