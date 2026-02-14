// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.2.5
// @description  Mouse Serverのリモコンからブラウザ上のビデオタグをJS操作で制御するブリッジスクリプト
// @author       Mouse Server
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // ==========================================
    // 設定: Mouse ServerのURLを環境に合わせて変更してください
    // ==========================================
    const MOUSE_SERVER_URL = 'http://YOUR-PC.local:5000';
    // ==========================================

    // ページ内にvideoタグが存在しない場合は何もしない（リソース消費ゼロ）
    function findVideo() {
        return document.querySelector('video');
    }

    // videoタグの出現を監視（SPAやlazy loadに対応）
    let videoFound = false;
    let socket = null;

    function tryConnect() {
        if (socket) return; // 既に接続済み

        // Socket.IO のCDNを動的に読み込む
        const script = document.createElement('script');
        script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
        script.onload = () => {
            socket = io(MOUSE_SERVER_URL, {
                reconnection: true,
                reconnectionDelay: 3000,
                reconnectionAttempts: Infinity,
                transports: ['websocket'] // WebSocketのみ（ポーリング不要）
            });

            socket.on('connect', () => {
                console.log('[Mouse Server Bridge] 接続成功:', MOUSE_SERVER_URL);
            });

            socket.on('disconnect', () => {
                console.log('[Mouse Server Bridge] 切断');
            });

            // リレーされたコマンドを受信
            socket.on('relay', (data) => {
                if (data.type !== 'video_cmd') return;

                const video = findVideo();
                if (!video) return;

                switch (data.action) {
                    case 'play_pause':
                        if (video.paused) {
                            video.play().catch(() => { });
                        } else {
                            video.pause();
                        }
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
                        if (!document.fullscreenElement) {
                            video.requestFullscreen().catch(() => { });
                        } else {
                            document.exitFullscreen();
                        }
                        break;
                }

                console.log('[Mouse Server Bridge] 実行:', data.action);
            });
        };
        document.head.appendChild(script);
    }

    // videoタグが見つかったら接続する（見つかるまでは一切リソースを使わない）
    const observer = new MutationObserver(() => {
        if (!videoFound && findVideo()) {
            videoFound = true;
            console.log('[Mouse Server Bridge] videoタグ検出 → サーバーに接続');
            tryConnect();
            observer.disconnect(); // 発見後は監視不要
        }
    });

    // 初回チェック
    if (findVideo()) {
        videoFound = true;
        tryConnect();
    } else {
        // videoタグが後から追加されるケースに備えて監視
        observer.observe(document.body, { childList: true, subtree: true });
    }
})();
