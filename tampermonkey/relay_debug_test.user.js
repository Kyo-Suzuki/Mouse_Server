// ==UserScript==
// @name         Mouse Server - DEBUG Relay Test
// @namespace    http://tampermonkey.net/
// @version      1.0.0
// @description  サーバーからのrelayコマンドを受信できているかテストするスクリプト（video操作なし）
// @author       Mouse Server
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    console.log('='.repeat(60));
    console.log('[DEBUG] Mouse Server リレーテスト起動');
    console.log('[DEBUG] このスクリプトはコマンド受信のみをテストします');
    console.log('='.repeat(60));

    // ==========================================
    // 設定
    // ==========================================
    const MOUSE_SERVER_URL = 'http://YOUR-PC.local:5000';
    // ==========================================

    // HTTPSページではMixed Contentブロックにより接続できない
    if (location.protocol === 'https:') {
        console.warn('%c[⚠️ Mixed Content警告]', 'color: #fa0; font-weight: bold; font-size: 14px');
        console.warn('[DEBUG] このページはHTTPSです。HTTP Mouse Serverへの接続はブラウザによってブロックされます。');
        console.warn('[DEBUG] 解決策:');
        console.warn('  1. HTTPサイト（またはfile://のローカルHTML）で試す');
        console.warn('  2. Mouse ServerをHTTPS化する（難易度高）');
        console.warn('[DEBUG] スクリプトを終了します。');
        return;
    }

    // Socket.IO CDNを読み込む
    const script = document.createElement('script');
    script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';

    script.onload = () => {
        console.log('[DEBUG] Socket.IO ライブラリ読み込み完了');
        console.log('[DEBUG] サーバーへ接続中:', MOUSE_SERVER_URL);

        const socket = io(MOUSE_SERVER_URL, {
            reconnection: true,
            reconnectionDelay: 3000,
            reconnectionAttempts: Infinity,
            transports: ['websocket']
        });

        // 接続イベント
        socket.on('connect', () => {
            console.log('%c[✅ 接続成功]', 'color: #0f0; font-weight: bold; font-size: 14px');
            console.log('[DEBUG] Socket ID:', socket.id);
            console.log('[DEBUG] 待機中... リモコンからコマンドを送ってください');
        });

        socket.on('disconnect', () => {
            console.log('%c[❌ 切断]', 'color: #f00; font-weight: bold; font-size: 14px');
        });

        socket.on('connect_error', (err) => {
            console.error('%c[❌ 接続エラー]', 'color: #f00; font-weight: bold; font-size: 14px');
            console.error('[DEBUG] エラー詳細:', err.message);
            console.error('[DEBUG] サーバーURL:', MOUSE_SERVER_URL);
            console.error('[DEBUG] 確認事項:');
            console.error('  1. Mouse ServerのURLが正しいか');
            console.error('  2. Mouse Serverが起動しているか');
            console.error('  3. ネットワークが接続されているか');
        });

        // RELAYイベント受信（メイン）
        socket.on('relay', (data) => {
            console.log('='.repeat(60));
            console.log('%c[📩 RELAY受信]', 'color: #0ff; font-weight: bold; font-size: 16px');
            console.log('[DEBUG] 受信時刻:', new Date().toLocaleTimeString('ja-JP'));
            console.log('[DEBUG] 完全データ:', JSON.stringify(data, null, 2));
            console.log('[DEBUG] type:', data.type || '(未定義)');
            console.log('[DEBUG] action:', data.action || '(未定義)');
            console.log('[DEBUG] その他フィールド:', Object.keys(data).filter(k => k !== 'type' && k !== 'action'));
            console.log('='.repeat(60));

            // ここでは一切の操作を行わない（テスト専用）
            // 本番のvideo_remote_bridge.user.jsが実際の操作を担当
        });

        // その他のイベント（デバッグ用）
        socket.onAny((eventName, ...args) => {
            if (eventName === 'connect' || eventName === 'disconnect' || eventName === 'relay') {
                return; // 上で処理済み
            }
            console.log('[DEBUG] その他イベント受信:', eventName, args);
        });

        console.log('[DEBUG] イベントリスナー登録完了');
    };

    script.onerror = () => {
        console.error('%c[❌ Socket.IO CDN読み込み失敗]', 'color: #f00; font-weight: bold; font-size: 14px');
        console.error('[DEBUG] CDN URL:', script.src);
        console.error('[DEBUG] インターネット接続を確認してください');
    };

    document.head.appendChild(script);
    console.log('[DEBUG] Socket.IO CDN読み込み開始...');
})();
