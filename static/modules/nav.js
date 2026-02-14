(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "nav",
        order: 30,
        style: {
            gridTemplateAreas: `
                ".    up   .    pgup"
                "left down right pgdn"
                "home .    end  ."
            `,
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(3, 45px)"
        },
        render: (createButton) => {
            const config = [
                { label: '⬆️', key: 'up', area: 'up' },
                { label: 'PgUp', key: 'pageup', area: 'pgup' },

                { label: '⬅️', key: 'left', area: 'left' },
                { label: '⬇️', key: 'down', area: 'down' },
                { label: '➡️', key: 'right', area: 'right' },
                { label: 'PgDn', key: 'pagedown', area: 'pgdn' },

                { label: 'Home', key: 'home', area: 'home' },
                { label: 'End', key: 'end', area: 'end' }
            ];

            return config.map(c => {
                return createButton(c.label, () => {
                    socket.emit('key', { key: c.key });
                }, { gridArea: c.area });
            });
        }
    });
})();
