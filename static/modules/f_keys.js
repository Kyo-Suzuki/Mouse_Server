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

            // --- 3段目, 4段目は空白 ---
            // 何も配置しないことで、グリッドの高さだけが確保された空白エリアになります。

            return buttons;
        }
    });
})();
