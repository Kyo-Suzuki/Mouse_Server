// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.12.2
// @description  Mouse Serverのリモコンからブラウザ上のビデオタグをJS操作で制御するブリッジスクリプト
// @author       Mouse Server
// @connect      YOUR-PC.local
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // メインウィンドウ以外（iframe内など）では実行しない
    if (window.self !== window.top) return;

    console.log('[🔵 Mouse Server Bridge] スクリプト初期化');

    // ==========================================
    // 設定: Mouse ServerのURLを環境に合わせて変更してください
    // ==========================================
    const MOUSE_SERVER_URL = 'https://YOUR-PC.local:5000';
    // ==========================================

    // ページ内にvideoタグが存在しない場合は何もしない
    function findVideo() {
        return document.querySelector('video');
    }

    let socket = null;
    let isLoadingLib = false;

    // Socket.IO ライブラリの読み込み（排他制御付き）
    function loadSocketLib(callback) {
        if (window.io) {
            callback();
            return;
        }
        if (isLoadingLib) return; // 既に読み込み中なら何もしない
        isLoadingLib = true;

        const script = document.createElement('script');
        script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
        script.onload = () => {
            isLoadingLib = false;
            callback();
        };
        script.onerror = () => {
            isLoadingLib = false;
            console.error('[❌ Mouse Server Bridge] Socket.IO CDN読み込み失敗');
        };
        document.head.appendChild(script);
    }

    // trueにすると、iPhoneが繋がっていなくても常時接続します
    const FORCE_CONNECTION = true;

    // サーバーにステータスを聞くためのSocket接続管理
    function manageConnection() {
        // 接続を維持する条件: 「フォーカスがある」または「全画面表示中」
        const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement);
        const shouldBeActive = document.hasFocus() || isFullscreen;

        if (!shouldBeActive) {
            if (socket) {
                console.log('[🔵 Mouse Server Bridge] フォーカス消失のため切断');
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // --- 接続が必要な場合 ---
        // 既に接続済み、または接続試行中なら何もしない
        if (socket && (socket.connected || socket.connecting)) return;

        loadSocketLib(() => {
            // 既に接続されているなら何もしない
            if (socket && socket.connected) return;

            // 接続が切れている、または失敗したソケットがある場合は念のため破棄して作り直す
            if (socket) {
                socket.disconnect();
                socket = null;
            }

            console.log('[🔵 Mouse Server Bridge] 接続試行...');
            socket = window.io(MOUSE_SERVER_URL, {
                query: { type: 'relay' },
                reconnection: true,
                reconnectionAttempts: 0, // 自動再試行はせず、1回で諦める
                timeout: 5000,          // 3秒でタイムアウト
                transports: ['websocket'],
                secure: true
            });

            // サーバーから人数通知が来たら判断する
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

            socket.on('relay', (data) => {
                if (!document.hasFocus()) return;
                if (data.type !== 'video_cmd') return;
                const v = findVideo();
                if (!v) return;

                console.log('[🎬 Mouse Server Bridge] 操作実行:', data.action);
                handleVideoCommand(v, data);
            });

            socket.on('connect', () => console.log('[📡 Mouse Server Bridge] サーバー到達(接続完了)'));
            socket.on('connect_error', (err) => {
                console.error('[❌ Mouse Server Bridge] 接続失敗(タイムアウトまたは停止中):', err.message);
                // 失敗した場合はソケットを一旦掃除する（次回のフォーカスで再試行しやすくするため）
                socket.disconnect();
                socket = null;
            });
            socket.on('disconnect', () => console.log('[❌ Mouse Server Bridge] 切断済'));
        });
    }

    function handleVideoCommand(video, data) {
        switch (data.action) {
            case 'play_pause':
                if (video.paused) video.play().catch(e => console.error(e));
                else video.pause();
                break;
            case 'seek_forward':
                video.currentTime += (data.seconds || 10);
                break;
            case 'seek_backward':
                video.currentTime -= (data.seconds || 10);
                break;
            case 'vol_up':
                video.volume = Math.min(1, video.volume + 0.1);
                break;
            case 'vol_down':
                video.volume = Math.max(0, video.volume - 0.1);
                break;
            case 'mute':
                video.muted = !video.muted;
                break;
            case 'fullscreen':
                if (!document.fullscreenElement && !document.webkitFullscreenElement) {
                    const rfs = video.requestFullscreen || video.webkitRequestFullscreen || video.mozRequestFullScreen || video.msRequestFullscreen;
                    if (rfs) {
                        rfs.call(video).then(() => {
                            console.log('[✅ Mouse Server Bridge] 全画面ON');
                        }).catch((e) => {
                            console.warn('[❌ Mouse Server Bridge] 全画面失敗 (ブラウザ制限):', e.message);
                            console.warn('[ℹ️] リモコン操作を受け付けるには、ページをどこでも良いので一度クリックしてください。');
                        });
                    }
                } else {
                    const efs = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
                    if (efs) efs.call(document);
                    console.log('[✅ Mouse Server Bridge] 全画面OFF');
                }
                break;
        }
    }

    // 各種イベント監視
    window.addEventListener('focus', manageConnection);
    window.addEventListener('blur', manageConnection);
    window.addEventListener('fullscreenchange', manageConnection);
    window.addEventListener('webkitfullscreenchange', manageConnection);

    // 初回実行
    manageConnection();
})();
