(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "f_keys",
        order: 10, // 表示順序
        height: "270px",
        style: {
            display: "grid",
            gridTemplateColumns: "repeat(60, 1fr)",
            gridTemplateRows: "repeat(5, 45px)",
            gap: "5px",
            padding: "10px"
        },
        render: (api) => {
            const buttons = [];

            // --- 1段目: F1 - F6 ---
            buttons.push(api.createButton("F1", () => api.socket.emit('key', { key: 'f1' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F2", () => api.socket.emit('key', { key: 'f2' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F3", () => api.socket.emit('key', { key: 'f3' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F4", () => api.socket.emit('key', { key: 'f4' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F5", () => api.socket.emit('key', { key: 'f5' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F6", () => api.socket.emit('key', { key: 'f6' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));

            // --- 2段目: F7 - F12 ---
            buttons.push(api.createButton("F7", () => api.socket.emit('key', { key: 'f7' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F8", () => api.socket.emit('key', { key: 'f8' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F9", () => api.socket.emit('key', { key: 'f9' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F10", () => api.socket.emit('key', { key: 'f10' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F11", () => api.socket.emit('key', { key: 'f11' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));
            buttons.push(api.createButton("F12", () => api.socket.emit('key', { key: 'f12' }), { gridColumn: "span 10", fontSize: "14px", bg: "#333" }));

            // --- 3段目・4段目: ナビゲーションエリア ---
            const icon = {
                up: '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M12 8l-6 6h12z"/></svg>',
                down: '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M12 16l6-6H6z"/></svg>',
                left: '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M8 12l6 6V6z"/></svg>',
                right: '<svg viewBox="0 0 24 24" width="40" height="40" fill="currentColor"><path d="M16 12l-6-6v12z"/></svg>'
            };

            buttons.push(api.createButton("Home", () => api.socket.emit('key', { key: 'home' }), { gridColumn: "1 / span 10", gridRow: "3", bg: "#2c3e50", fontSize: "13px" }));
            buttons.push(api.createButton("End", () => api.socket.emit('key', { key: 'end' }), { gridColumn: "1 / span 10", gridRow: "4", bg: "#2c3e50", fontSize: "13px" }));

            buttons.push(api.createButton(icon.left, () => api.socket.emit('key', { key: 'left' }), { gridColumn: "11 / span 13", gridRow: "3 / span 2", bg: "#444" }));
            buttons.push(api.createButton(icon.up, () => api.socket.emit('key', { key: 'up' }), { gridColumn: "24 / span 14", gridRow: "3", bg: "#444" }));
            buttons.push(api.createButton(icon.down, () => api.socket.emit('key', { key: 'down' }), { gridColumn: "24 / span 14", gridRow: "4", bg: "#444" }));
            buttons.push(api.createButton(icon.right, () => api.socket.emit('key', { key: 'right' }), { gridColumn: "38 / span 13", gridRow: "3 / span 2", bg: "#444" }));

            buttons.push(api.createButton("PgUp", () => api.socket.emit('key', { key: 'pageup' }), { gridColumn: "51 / span 10", gridRow: "3", bg: "#2c3e50", fontSize: "13px" }));
            buttons.push(api.createButton("PgDn", () => api.socket.emit('key', { key: 'pagedown' }), { gridColumn: "51 / span 10", gridRow: "4", bg: "#2c3e50", fontSize: "13px" }));

            // --- 5段目: 修飾キー (ホールド可能) ---
            buttons.push(api.createButton("Shift", null, { gridColumn: "1 / span 14", gridRow: "5", bg: "#555", fontSize: "14px", isToggle: true, onToggleOn: () => api.socket.emit('key_down', {key:'shift'}), onToggleOff: () => api.socket.emit('key_up', {key:'shift'}) }));
            buttons.push(api.createButton("Ctrl", null, { gridColumn: "16 / span 14", gridRow: "5", bg: "#555", fontSize: "14px", isToggle: true, onToggleOn: () => api.socket.emit('key_down', {key:'ctrl'}), onToggleOff: () => api.socket.emit('key_up', {key:'ctrl'}) }));
            buttons.push(api.createButton("Alt", null, { gridColumn: "31 / span 14", gridRow: "5", bg: "#555", fontSize: "14px", isToggle: true, onToggleOn: () => api.socket.emit('key_down', {key:'alt'}), onToggleOff: () => api.socket.emit('key_up', {key:'alt'}) }));
            buttons.push(api.createButton("Win", null, { gridColumn: "46 / span 15", gridRow: "5", bg: "#555", fontSize: "14px", isToggle: true, onToggleOn: () => api.socket.emit('key_down', {key:'win'}), onToggleOff: () => api.socket.emit('key_up', {key:'win'}) }));

            return buttons;
        }
    });
})();
