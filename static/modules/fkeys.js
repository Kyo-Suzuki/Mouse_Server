(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "fkeys",
        order: 10,
        // Optional style for the slide container
        style: {
            gridTemplateColumns: "repeat(7, 1fr)",
            gridTemplateRows: "repeat(2, 1fr)"
        },
        className: "grid-7-col",
        render: (createButton) => {
            const keys = ['Esc', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'Del'];
            return keys.map(k => {
                return createButton(k, () => {
                    let keyToSend = k.toLowerCase();
                    if (k === 'Del') keyToSend = 'delete';
                    if (k === 'Esc') keyToSend = 'escape';
                    socket.emit('key', { key: keyToSend });
                });
            });
        }
    });
})();
