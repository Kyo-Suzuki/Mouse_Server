// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.3.9
// @description  Mouse Serverのリモコンからブラウザ上のビデオタグをJS操作で制御するブリッジスクリプト
// @author       Mouse Server
// @match        *://*/*
// @connect      YOUR-PC.local
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    console.log('[🔵 Mouse Server Bridge] スクリプト起動');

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

    function manageConnection() {
        if (!document.hasFocus()) {
            // フォーカスがないなら即座に切断＆破棄（ゾンビ防止）
            if (socket) {
                console.log('[🔵 Mouse Server Bridge] フォーカス消失のため切断');
                socket.disconnect();
                socket = null;
                // 全てのSocketインスタンスの可能性を排除するため
                // ライブラリ側で管理されている接続があればそれも考慮したいが、
                // 基本はsocket = nullで十分
            }
            return;
        }

        // --- ここからはフォーカスがある場合の処理 ---
        const hasVideo = !!findVideo();
        if (!hasVideo) return; // 動画がないなら繋がない（お好みで調整してください）

        if (socket && socket.connected) return; // 既に接続済みなら何もしない

        loadSocketLib(() => {
            // コールバック内で念のため再度、多重作成を防ぐ
            if (socket) return;

            console.log('[🔵 Mouse Server Bridge] 接続開始...');
            socket = io(MOUSE_SERVER_URL, {
                reconnection: true,
                transports: ['websocket'], // ユーザーの希望により固定
                secure: true
            });

            socket.on('relay', (data) => {
                if (!document.hasFocus()) return;
                if (data.type !== 'video_cmd') return;

                // 操作実行時にビデオを探す（接続時には必須としない）
                const v = findVideo();
                if (!v) return;

                console.log('[🎬 Mouse Server Bridge] 操作実行:', data.action);
                handleVideoCommand(v, data);
            });

            socket.on('connect', () => console.log('[✅ Mouse Server Bridge] 接続中'));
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
                            console.error('[❌ Mouse Server Bridge] 全画面失敗 (ブラウザ制限):', e.message);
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

    // MutationObserverは不要（ビデオを待たずにフォーカスだけで接続するため）
    // const observer = new MutationObserver(...) 

    // 初回実行
    manageConnection();
})();
