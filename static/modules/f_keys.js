(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "f_keys",
        order: 10, // 表示順序
        height: "210px", // 45px * 4段 + gap + padding
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(60, 1fr)",
            gridTemplateRows: "repeat(4, 45px)",
            gap: "5px",
            padding: "10px"
        },
        render: (api) => {
            const buttons = [];

            // --- 1段目: F1 - F6 ---
            for (let i = 1; i <= 6; i++) {
                buttons.push(api.createButton(`F${i}`, () => api.socket.emit('key', { key: `f${i}` }), {
                    gridColumn: "span 10",
                    fontSize: "14px",
                    bg: "#333"
                }));
            }

            // --- 2段目: F7 - F12 ---
            for (let i = 7; i <= 12; i++) {
                buttons.push(api.createButton(`F${i}`, () => api.socket.emit('key', { key: `f${i}` }), {
                    gridColumn: "span 10",
                    fontSize: "14px",
                    bg: "#333"
                }));
            }

            // --- 3段目・4段目: ナビゲーションエリア ---
            const icon = {
                up:    '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M12 8l-6 6h12z"/></svg>',
                down:  '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M12 16l6-6H6z"/></svg>',
                left:  '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M8 12l6 6V6z"/></svg>',
                right: '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M16 12l-6-6v12z"/></svg>'
            };

            const navKeys = [
                // 左端 (F1の幅: 1-10列)
                { label: "Home", key: "home",     col: "1 / span 10",  row: "3", bg: "#2c3e50" },
                { label: "End",  key: "end",      col: "1 / span 10",  row: "4", bg: "#2c3e50" },

                // 中央・十字キー (F2-F5の幅: 11-50列)
                { label: icon.left,  key: "left",  col: "11 / span 13", row: "3 / span 2", bg: "#444" },
                { label: icon.up,    key: "up",    col: "24 / span 14", row: "3",          bg: "#444" },
                { label: icon.down,  key: "down",  col: "24 / span 14", row: "4",          bg: "#444" },
                { label: icon.right, key: "right", col: "38 / span 13", row: "3 / span 2", bg: "#444" },

                // 右端 (F6の幅: 51-60列)
                { label: "PgUp", key: "pageup",   col: "51 / span 10", row: "3", bg: "#2c3e50" },
                { label: "PgDn", key: "pagedown", col: "51 / span 10", row: "4", bg: "#2c3e50" },
            ];

            navKeys.forEach(n => {
                buttons.push(api.createButton(n.label, () => api.socket.emit('key', { key: n.key }), {
                    gridColumn: n.col,
                    gridRow: n.row,
                    fontSize: "13px",
                    bg: n.bg
                }));
            });

            return buttons;
        }
    });
})();
