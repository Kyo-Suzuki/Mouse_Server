(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "video",
        order: 20,
        style: {
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(2, 50px)" // Taller buttons for easy access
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
