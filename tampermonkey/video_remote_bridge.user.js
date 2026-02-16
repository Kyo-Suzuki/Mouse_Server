// ==UserScript==
// @name         Mouse Server - Video Remote Bridge
// @namespace    http://tampermonkey.net/
// @version      0.3.10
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

    // サーバーに「iPhoneいる？」と一瞬だけ聞く
    async function checkServerStatus() {
        try {
            const res = await fetch(`${MOUSE_SERVER_URL}/api/status`);
            if (!res.ok) return 0;
            const data = await res.json();
            return data.clients || 0;
        } catch (e) {
            return 0;
        }
    }

    async function manageConnection() {
        if (!document.hasFocus()) {
            if (socket) {
                console.log('[🔵 Mouse Server Bridge] フォーカス消失のため切断');
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // フォーカスがある時だけ、iPhoneがいるか確認
        const totalClients = await checkServerStatus();

        // 自分が既に繋がっていれば1引く
        const amIConnected = (socket && socket.connected);
        const otherClients = totalClients - (amIConnected ? 1 : 0);

        // iPhone（他の客）がいないなら、何もせず終了（完全沈黙）
        if (otherClients <= 0) {
            if (socket && socket.connected) {
                console.log('[💤 Mouse Server Bridge] iPhone不在のため切断・沈黙');
                socket.disconnect();
                socket = null;
            }
            return;
        }

        // iPhoneがいるなら接続
        if (socket && socket.connected) return;

        loadSocketLib(() => {
            if (socket) return;
            // 念のため再チェック
            checkServerStatus().then(count => {
                if (count <= 0) return; // いなくなってたらやめる

                console.log('[🔵 Mouse Server Bridge] iPhone検出→接続開始');
                socket = io(MOUSE_SERVER_URL, {
                    reconnection: true,
                    transports: ['websocket'],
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
