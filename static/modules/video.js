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
                { label: '⏮️ -10s', key: 'left' }, // YouTube etc often use arrow keys
                { label: '⏯️ Play/Pause', key: 'space' },
                { label: '⏭️ +10s', key: 'right' },
                { label: '🖥️ Full', key: 'f' },

                // Row 2
                { label: 'Volume ➖', key: 'audio_vol_down' },
                { label: 'Volume ➕', key: 'audio_vol_up' },
                { label: '🔇 Mute', key: 'audio_mute' },
                { label: '❌ Close', key: 'alt+f4' } // Keep logic simple for now
            ];

            return buttons.map(b => {
                return createButton(b.label, () => {
                    // Special handling for keys that might need specific keycodes or combos
                    // For now sending as regular keys, server handles key mapping
                    socket.emit('key', { key: b.key });
                });
            });
        }
    });
})();
