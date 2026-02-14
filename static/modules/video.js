(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "video",
        order: 20,
        style: {
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(2, 50px)" // Taller buttons for easy access
        },
        init: (socket) => {
            // 受信側の処理をモジュール内に閉じ込める
            socket.on('video_execute', (data) => {
                const video = document.querySelector('video');
                if (!video) return;

                switch (data.action) {
                    case 'play_pause':
                        if (video.paused) video.play();
                        else video.pause();
                        break;
                    case 'seek_forward':
                        video.currentTime += 10;
                        break;
                    case 'seek_backward':
                        video.currentTime -= 10;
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
                            video.requestFullscreen().catch(err => console.log("FS Error", err));
                        } else {
                            document.exitFullscreen();
                        }
                        break;
                }
                console.log("Video Module Action Executed:", data.action);
            });
        },
        render: (createButton) => {
            const buttons = [
                // Row 1
                { label: '⏮️ -10s', action: 'seek_backward' },
                { label: '⏯️ Play/Pause', action: 'play_pause' },
                { label: '⏭️ +10s', action: 'seek_forward' },
                { label: '🖥️ Full', action: 'fullscreen' },

                // Row 2
                { label: 'Volume ➖', action: 'vol_down' },
                { label: 'Volume ➕', action: 'vol_up' },
                { label: '🔇 Mute', action: 'mute' },
                { label: '❌ Close', action: 'close' }
            ];

            return buttons.map(b => {
                return createButton(b.label, () => {
                    // キー送信ではなく、ビデオ操作コマンドとして送信
                    socket.emit('video_cmd', { action: b.action });
                });
            });
        }
    });
})();
