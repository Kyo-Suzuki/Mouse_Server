// ==UserScript==
// @name         Mouse Server - Universal Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.13.0
// @description  Mouse ServerのリモコンからブラウザをJS操作で制御する汎用ブリッジスクリプト
// @author       Mouse Server
// @match        *://*/*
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

    // ==========================================
    // カテゴリ定義 (Single Source of Truth)
    // ここにモジュールごとの動作条件とコマンドをまとめます
    // ==========================================
    const CATEGORIES = [
        {
            id: 'video_module',
            name: '動画リモコン',
            // 起動を許可する対象ドメインリスト
            domains: ['www.youtube.com'],
            // 接続を開始するトリガー条件（要素の存在チェックなど）
            condition: () => !!document.querySelector('video'),
            
            actions: {
                // 1. 全サイトで共通して使える標準的な操作
                common: {
                    'play_pause': (v) => v.paused ? v.play().catch(e => console.error(e)) : v.pause(),
                    'seek_forward': (v, data) => v.currentTime += (data.seconds || 10),
                    'seek_backward': (v, data) => v.currentTime -= (data.seconds || 10),
                    'vol_up': (v) => v.volume = Math.min(1, v.volume + 0.1),
                    'vol_down': (v) => v.volume = Math.max(0, v.volume - 0.1),
                    'mute': (v) => v.muted = !v.muted,
                    'fullscreen': (v) => {
                        if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                            const rfs = v.requestFullscreen || v.webkitRequestFullscreen || v.mozRequestFullScreen || v.msRequestFullscreen;
                            if (rfs) rfs.call(v).catch(e => console.warn('[❌] 全画面失敗:', e.message));
                        } else {
                            const efs = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
                            if (efs) efs.call(document);
                        }
                    }
                },
                // 2. サイトごとの「独自機能」や「上書き」
                overrides: {
                    'www.youtube.com': {
                        // 例: YouTube固有の操作があればここに定義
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
    // 現在のドメインが、いずれかのカテゴリの対象ドメインに含まれているか確認
    const activeCategories = CATEGORIES.filter(cat => cat.domains.includes(currentHost));
    
    if (activeCategories.length === 0) {
        // リストにないサイトなら、余計な処理をせず0.001秒で即座に終了する
        return; 
    }

    console.log(`[🔵 Mouse Server Bridge] 対象サイト確認: ${currentHost}`);

    // ==========================================
    // 接続・監視ロジック
    // ==========================================
    let socket = null;
    let isLoadingLib = false;

    // Socket.IO ライブラリの読み込み（排他制御付き）
    function loadSocketLib(callback) {
        if (window.io) return callback();
        if (isLoadingLib) return;
        isLoadingLib = true;

        const script = document.createElement('script');
        script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
        script.onload = () => { isLoadingLib = false; callback(); };
        script.onerror = () => { isLoadingLib = false; console.error('[❌ Mouse Server Bridge] Socket.IO読込失敗'); };
        document.head.appendChild(script);
    }

    // サーバーへの接続管理（条件を満たしている時のみ接続）
    function manageConnection() {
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
        // 対象ドメインであっても、condition(videoタグの存在等)を満たすカテゴリが1つでもあるか？
        const readyCategories = activeCategories.filter(cat => cat.condition());
        if (readyCategories.length === 0) {
            // 条件を満たしていない場合は接続しない（既に繋がっていれば切る）
            if (socket) {
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // 既に接続済み、または接続試行中なら何もしない
        if (socket && (socket.connected || socket.connecting)) return;

        // 条件クリア：接続開始
        loadSocketLib(() => {
            if (socket && socket.connected) return;
            if (socket) { socket.disconnect(); socket = null; }

            console.log('[🔵 Mouse Server Bridge] 接続試行...');
            socket = window.io(MOUSE_SERVER_URL, {
                query: { type: 'relay' },
                reconnection: true,
                reconnectionAttempts: 0,
                timeout: 5000,
                transports: ['websocket'],
                secure: true
            });

            socket.on('server_status', (data) => {
                const total = data.clients || 0;
                if (FORCE_CONNECTION) {
                    console.log('[✅ Mouse Server Bridge] 常時接続中');
                } else if (total > 1) {
                    console.log('[✅ Mouse Server Bridge] リモコン検出: 接続維持');
                } else {
                    console.log('[💤 Mouse Server Bridge] リモコン不在: 待機状態');
                    socket.disconnect();
                    socket = null;
                }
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
                    } else {
                        console.warn(`[⚠️ Mouse Server Bridge] 未定義のコマンド: ${action}`);
                    }
                }
            });

            socket.on('connect', () => console.log('[📡 Mouse Server Bridge] サーバー到達(接続完了)'));
            socket.on('connect_error', (err) => {
                console.error('[❌ Mouse Server Bridge] 接続失敗:', err.message);
                socket.disconnect();
                socket = null;
            });
            socket.on('disconnect', () => console.log('[❌ Mouse Server Bridge] 切断済'));
        });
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
