(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "utility",
        order: 1,
        height: "220px",
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(60, 1fr)",
            gridTemplateRows: "repeat(4, 45px)",
            gap: "5px",
            padding: "10px"
        },
        render: (api) => {
            const buttons = [];

            // --- 左側 (1/6: 1-10列) ---
            const leftKeys = [
                { label: "ESC", key: "esc", row: "1", bg: "#1a1a1a", disable: true },
                { label: "Win+Tab", key: "win+tab", row: "2", bg: "#444", fontSize: "11px" },
                { label: "Tab", key: "tab", row: "3", bg: "#444" },
                { label: "Win", key: "win", row: "4", bg: "#444", disable: true }
            ];
            leftKeys.forEach(k => {
                buttons.push(api.createButton(k.label, () => api.socket.emit('key', { key: k.key }), {
                    gridColumn: "1 / span 10",
                    gridRow: k.row,
                    bg: k.bg,
                    fontSize: k.fontSize || "14px",
                    disableLongPress: k.disable || false
                }));
            });

            // --- 中央エリア (3/6: 11-40列) ---
            // 1段目: 戻る / 進む
            buttons.push(api.createButton("◀ 戻る", () => api.socket.emit('key', { key: 'alt+left' }), {
                gridColumn: "11 / span 15", gridRow: "1", bg: "#2c3e50"
            }));
            buttons.push(api.createButton("進む ▶", () => api.socket.emit('key', { key: 'alt+right' }), {
                gridColumn: "26 / span 15", gridRow: "1", bg: "#2c3e50"
            }));
            // 2段目: 開く / 閉じる
            buttons.push(api.createButton("開く", () => api.socket.emit('key', { key: 'ctrl+t' }), {
                gridColumn: "11 / span 15", gridRow: "2", bg: "#007aff", disableLongPress: true
            }));
            buttons.push(api.createButton("閉じる", () => api.socket.emit('key', { key: 'ctrl+w' }), {
                gridColumn: "26 / span 15", gridRow: "2", bg: "#ff3b30", disableLongPress: true
            }));
            // 3段目: コピー / ペースト
            buttons.push(api.createButton("コピー", () => api.socket.emit('key', { key: 'ctrl+c' }), {
                gridColumn: "11 / span 15", gridRow: "3", bg: "#2c3e50", disableLongPress: true
            }));
            buttons.push(api.createButton("ペースト", () => api.socket.emit('key', { key: 'ctrl+v' }), {
                gridColumn: "26 / span 15", gridRow: "3", bg: "#2c3e50", disableLongPress: true
            }));
            // 4段目: SPACE
            buttons.push(api.createButton("SPACE", () => api.socket.emit('key', { key: 'space' }), {
                gridColumn: "11 / span 30", gridRow: "4", bg: "#2c3e50"
            }));

            // --- 右側 (2/6: 41-60列) ---
            // 1段目: 開きなおす / 更新
            buttons.push(api.createButton("復元", () => api.socket.emit('key', { key: 'ctrl+shift+t' }), {
                gridColumn: "41 / span 10", gridRow: "1", bg: "#444", fontSize: "11px", disableLongPress: true
            }));
            buttons.push(api.createButton("更新", () => api.socket.emit('key', { key: 'f5' }), {
                gridColumn: "51 / span 10", gridRow: "1", bg: "#444", fontSize: "11px"
            }));
            // 2段目: BS / Del
            buttons.push(api.createButton("BS", () => api.socket.emit('key', { key: 'backspace' }), {
                gridColumn: "41 / span 10", gridRow: "2", bg: "#444"
            }));
            buttons.push(api.createButton("Del", () => api.socket.emit('key', { key: 'delete' }), {
                gridColumn: "51 / span 10", gridRow: "2", bg: "#444"
            }));
            // 3-4段目: ENTER (縦2段ぶち抜き)
            buttons.push(api.createButton("ENTER", () => api.socket.emit('key', { key: 'enter' }), {
                gridColumn: "41 / span 20",
                gridRow: "3 / span 2",
                bg: "#dba100ff",
                fontSize: "20px",
                fontWeight: "bold",
                borderRadius: "25px",
                disableLongPress: true
            }));

            return buttons;
        }
    });
})();
