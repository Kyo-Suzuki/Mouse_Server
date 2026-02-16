// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.3.3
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

    // ページ内にvideoタグが存在しない場合は何もしない（リソース消費ゼロ）
    function findVideo() {
        const video = document.querySelector('video');
        if (video) {
            console.log('[🔵 Mouse Server Bridge] videoタグ発見:', video.src || video.currentSrc || '(ソース不明)');
        }
        return video;
    }

    let socket = null;
    let socketIOReady = false;

    // Socket.IO ライブラリの読み込み（一度だけ）
    function loadSocketLib(callback) {
        if (window.io) {
            callback();
            return;
        }
        const script = document.createElement('script');
        script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
        script.onload = () => {
            socketIOReady = true;
            callback();
        };
        document.head.appendChild(script);
    }

    function manageConnection() {
        const isVisible = document.visibilityState === 'visible';
        const hasVideo = !!findVideo();

        // 接続すべき条件: タブが見えていて、かつビデオが存在する
        if (isVisible && hasVideo) {
            if (!socket) {
                loadSocketLib(() => {
                    console.log('[🔵 Mouse Server Bridge] 有効なビデオを検出したため接続します');
                    socket = io(MOUSE_SERVER_URL, {
                        reconnection: true,
                        transports: ['websocket'],
                        secure: true
                    });

                    socket.on('relay', (data) => {
                        // 念のためここでも可視性をチェック（ごく稀なタイミング用）
                        if (document.visibilityState !== 'visible') return;

                        if (data.type !== 'video_cmd') return;
                        const v = findVideo();
                        if (!v) return;

                        console.log('[🎬 Mouse Server Bridge] 操作実行:', data.action);
                        handleVideoCommand(v, data);
                    });

                    socket.on('connect', () => console.log('[✅ Mouse Server Bridge] 接続中'));
                    socket.on('disconnect', () => console.log('[❌ Mouse Server Bridge] 切断済'));
                });
            } else if (!socket.connected) {
                socket.connect();
            }
        } else {
            // 条件から外れたら切断（またはそもそも作らない）
            if (socket && socket.connected) {
                console.log('[🔵 Mouse Server Bridge] タブが非表示またはビデオ消失のため切断します');
                socket.disconnect();
                // 完全に破棄して、次回の表示時に新規接続させる（サーバーログを綺麗にするため）
                socket = null;
            }
        }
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
                if (!document.fullscreenElement) video.requestFullscreen().catch(e => console.error(e));
                else document.exitFullscreen();
                break;
        }
    }

    // 各種イベント監視
    document.addEventListener('visibilitychange', manageConnection);

    const observer = new MutationObserver(() => {
        if (document.visibilityState === 'visible') {
            manageConnection();
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // 初回実行
    manageConnection();
})();
