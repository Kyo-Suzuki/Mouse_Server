(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "fkeys",
        order: 10, // 左端に配置
        height: "185px", // 明示的な高さ指定（ボタン4段分 + 隙間）
        style: {
            gridTemplateColumns: "repeat(4, 1fr)",
            gridTemplateRows: "repeat(4, 45px)"
        },
        render: (api) => {
            const keys = [
                { label: 'Esc', key: 'esc' },
                { label: 'F1', key: 'f1' },
                { label: 'F2', key: 'f2' },
                { label: 'F3', key: 'f3' },
                { label: 'F4', key: 'f4' },
                { label: 'F5', key: 'f5' },
                { label: 'F6', key: 'f6' },
                { label: 'F7', key: 'f7' },
                { label: 'F8', key: 'f8' },
                { label: 'F9', key: 'f9' },
                { label: 'F10', key: 'f10' },
                { label: 'F11', key: 'f11' },
                { label: 'F12', key: 'f12' },
                { label: 'Win', key: 'win' },
                { label: 'Tab', key: 'tab' },
                { label: 'Ent', key: 'enter' }
            ];

            return keys.map(k => {
                return api.createButton(k.label, () => {
                    api.socket.emit('key', { key: k.key });
                });
            });
        }
    });
})();
