(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "video",
        order: 20,
        height: "105px", // 2段分
        style: {
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(2, 50px)"
        },
        init: (socket) => {
            // リレーされてきたビデオ操作コマンドを受信
            // PC側のブラウザ（Tampermonkeyや別タブ）で動いている場合に有効
            socket.on('relay', (data) => {
                if (data.type !== 'video_cmd') return;
                const video = document.querySelector('video');
                if (!video) return;

                switch (data.action) {
                    case 'play_pause':
                        if (video.paused) video.play();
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
                        if (!document.fullscreenElement) {
                            video.requestFullscreen().catch(() => { });
                        } else {
                            document.exitFullscreen();
                        }
                        break;
                }
            });
        },
        render: (api) => {
            // リモコン側: ボタンを押すとrelayイベントでコマンドを送信
            // サーバーが全クライアントに転送し、videoタグを持つクライアントが実行する
            const buttons = [
                // Row 1: 再生制御
                { label: '⏮️ -10s', action: 'seek_backward' },
                { label: '⏯️ Play', action: 'play_pause' },
                { label: '⏭️ +10s', action: 'seek_forward' },
                { label: '🖥️ Full', action: 'fullscreen' },

                // Row 2: 音量
                { label: '🔉 Vol-', action: 'vol_down' },
                { label: '🔊 Vol+', action: 'vol_up' },
                { label: '🔇 Mute', action: 'mute' },
                { label: '⏹️ Esc', action: 'escape_key' }
            ];

            return buttons.map(b => {
                return api.createButton(b.label, () => {
                    if (b.action === 'escape_key') {
                        // Escapeはキー送信（全画面解除等）
                        api.socket.emit('key', { key: 'escape' });
                    } else {
                        // videoタグ操作コマンドをリレー
                        api.socket.emit('relay', { type: 'video_cmd', action: b.action });
                    }
                });
            });
        }
    });
})();
