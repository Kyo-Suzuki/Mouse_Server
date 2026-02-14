// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.2.6
// @description  Mouse Serverのリモコンからブラウザ上のビデオタグをJS操作で制御するブリッジスクリプト
// @author       Mouse Server
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    console.log('[🔵 Mouse Server Bridge] スクリプト起動');

    // ==========================================
    // 設定: Mouse ServerのURLを環境に合わせて変更してください
    // ==========================================
    const MOUSE_SERVER_URL = 'http://YOUR-PC.local:5000';
    // ==========================================

    // HTTPSページではMixed Contentブロックにより接続できない
    if (location.protocol === 'https:') {
        console.warn('[Mouse Server Bridge] HTTPSページのためスキップ（Mixed Contentブロック）');
        return;
    }

    // ページ内にvideoタグが存在しない場合は何もしない（リソース消費ゼロ）
    function findVideo() {
        const video = document.querySelector('video');
        if (video) {
            console.log('[🔵 Mouse Server Bridge] videoタグ発見:', video.src || video.currentSrc || '(ソース不明)');
        }
        return video;
    }

    // videoタグの出現を監視（SPAやlazy loadに対応）
    let videoFound = false;
    let socket = null;

    function tryConnect() {
        if (socket) {
            console.log('[⚠️ Mouse Server Bridge] 既に接続済み（スキップ）');
            return;
        }

        console.log('[🔵 Mouse Server Bridge] Socket.IO CDN読み込み開始...');

        // Socket.IO のCDNを動的に読み込む
        const script = document.createElement('script');
        script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
        script.onload = () => {
            console.log('[✅ Mouse Server Bridge] Socket.IO CDN読み込み成功');
            console.log('[🔵 Mouse Server Bridge] サーバーへ接続開始:', MOUSE_SERVER_URL);

            socket = io(MOUSE_SERVER_URL, {
                reconnection: true,
                reconnectionDelay: 3000,
                reconnectionAttempts: Infinity,
                transports: ['websocket'] // WebSocketのみ（ポーリング不要）
            });

            socket.on('connect', () => {
                console.log('[✅ Mouse Server Bridge] サーバー接続成功:', MOUSE_SERVER_URL);
            });

            socket.on('disconnect', () => {
                console.log('[❌ Mouse Server Bridge] サーバー切断');
            });

            socket.on('connect_error', (err) => {
                console.error('[❌ Mouse Server Bridge] 接続エラー:', err.message);
            });

            // リレーされたコマンドを受信
            socket.on('relay', (data) => {
                console.log('[📩 Mouse Server Bridge] relayイベント受信:', data);

                if (data.type !== 'video_cmd') {
                    console.log('[⚠️ Mouse Server Bridge] video_cmd以外のリレーイベント（スキップ）');
                    return;
                }

                const video = findVideo();
                if (!video) {
                    console.warn('[⚠️ Mouse Server Bridge] videoタグが見つかりません');
                    return;
                }

                console.log('[🎬 Mouse Server Bridge] ビデオ操作実行:', data.action);

                switch (data.action) {
                    case 'play_pause':
                        if (video.paused) {
                            video.play().then(() => {
                                console.log('[✅ Mouse Server Bridge] 再生開始');
                            }).catch((e) => {
                                console.error('[❌ Mouse Server Bridge] 再生失敗:', e);
                            });
                        } else {
                            video.pause();
                            console.log('[✅ Mouse Server Bridge] 一時停止');
                        }
                        break;

                    case 'seek_forward':
                        video.currentTime += (data.seconds || 10);
                        console.log('[✅ Mouse Server Bridge] +10秒スキップ → ', video.currentTime);
                        break;

                    case 'seek_backward':
                        video.currentTime -= (data.seconds || 10);
                        console.log('[✅ Mouse Server Bridge] -10秒スキップ → ', video.currentTime);
                        break;

                    case 'vol_up':
                        video.volume = Math.min(1, video.volume + 0.1);
                        console.log('[✅ Mouse Server Bridge] 音量アップ → ', video.volume);
                        break;

                    case 'vol_down':
                        video.volume = Math.max(0, video.volume - 0.1);
                        console.log('[✅ Mouse Server Bridge] 音量ダウン → ', video.volume);
                        break;

                    case 'mute':
                        video.muted = !video.muted;
                        console.log('[✅ Mouse Server Bridge] ミュート切替 → ', video.muted);
                        break;

                    case 'fullscreen':
                        if (!document.fullscreenElement) {
                            video.requestFullscreen().then(() => {
                                console.log('[✅ Mouse Server Bridge] 全画面ON');
                            }).catch((e) => {
                                console.error('[❌ Mouse Server Bridge] 全画面失敗:', e);
                            });
                        } else {
                            document.exitFullscreen();
                            console.log('[✅ Mouse Server Bridge] 全画面OFF');
                        }
                        break;

                    default:
                        console.warn('[⚠️ Mouse Server Bridge] 未知のアクション:', data.action);
                }
            });
        };

        script.onerror = () => {
            console.error('[❌ Mouse Server Bridge] Socket.IO CDN読み込み失敗');
        };

        document.head.appendChild(script);
    }

    // videoタグが見つかったら接続する（見つかるまでは一切リソースを使わない）
    const observer = new MutationObserver(() => {
        if (!videoFound && findVideo()) {
            videoFound = true;
            console.log('[🔵 Mouse Server Bridge] videoタグ検出 → サーバーに接続');
            tryConnect();
            observer.disconnect(); // 発見後は監視不要
        }
    });

    // 初回チェック
    if (findVideo()) {
        videoFound = true;
        console.log('[🔵 Mouse Server Bridge] 初回チェックでvideoタグ発見');
        tryConnect();
    } else {
        console.log('[🔵 Mouse Server Bridge] videoタグなし → MutationObserverで監視開始');
        // videoタグが後から追加されるケースに備えて監視
        observer.observe(document.body, { childList: true, subtree: true });
    }
})();
