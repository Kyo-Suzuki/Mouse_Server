(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "test_layout",
        order: 5,
        height: "350px",
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(60, 1fr)",
            gridTemplateRows: "repeat(6, 45px)",
            gap: "5px",
            padding: "10px"
        },
        render: (api) => {
            const buttons = [];

            // --- 1段目: F1-F12 (長押し連打対応済み) ---
            for (let i = 1; i <= 12; i++) {
                buttons.push(api.createButton(`F${i}`, () => api.socket.emit('key', { key: `f${i}` }), {
                    gridColumn: "span 5",
                    fontSize: "12px",
                    bg: "#333"
                }));
            }

            // --- 2段目: 5つのボタン ---
            const row2 = ["Save", "Load", "Reset", "Option", "Exit"];
            row2.forEach(label => {
                buttons.push(api.createButton(label, () => {}, {
                    gridColumn: "span 12",
                    bg: "#007aff", // 青ボタンでもハイライトが効くようになりました
                    fontWeight: "bold"
                }));
            } );

            // --- 3-4段目左側: 縦2マス分の巨大Enter ---
            buttons.push(api.createButton("Big<br>Enter", () => api.socket.emit('key', { key: 'enter' }), {
                gridColumn: "1 / span 15",
                gridRow: "3 / span 2", // ★ここが縦2マス分の指定
                bg: "#28a745",
                fontWeight: "bold",
                borderRadius: "15px" // 角を丸くしてみる
            }));

            // --- 3段目右側: 閉じるボタン ---
            buttons.push(api.createButton("❌", () => {}, {
                gridColumn: "51 / span 10",
                gridRow: "3",
                bg: "#ff3b30"
            }));

            // --- 4-5段目右側: 十字キー (長押しでスイスイ動きます) ---
            const nav = [
                { label: "⬆️", key: "up",    col: 41, row: 4 },
                { label: "⬅️", key: "left",  col: 31, row: 5 },
                { label: "⬇️", key: "down",  col: 41, row: 5 },
                { label: "➡️", key: "right", col: 51, row: 5 },
            ];

            nav.forEach(n => {
                buttons.push(api.createButton(n.label, () => api.socket.emit('key', { key: n.key }), {
                    gridColumn: `${n.col} / span 10`,
                    gridRow: n.row,
                    bg: "#444"
                }));
            });

            return buttons;
        }
    });
})();
