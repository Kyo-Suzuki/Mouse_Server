(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "nav",
        order: 30,
        height: "140px", // 3段分
        style: {
            gridTemplateAreas: `
                ".    up   .    pgup"
                "left down right pgdn"
                "home .    end  ."
            `,
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(3, 45px)"
        },
        render: (api) => {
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
                return api.createButton(c.label, () => {
                    api.socket.emit('key', { key: c.key });
                }, { gridArea: c.area });
            });
        }
    });
})();
