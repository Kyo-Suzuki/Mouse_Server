(function () {
    if (!window.MODULE_REGISTRY) window.MODULE_REGISTRY = [];

    window.MODULE_REGISTRY.push({
        name: "video",
        order: 2,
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

            // --- 1段目: コマ送り & 音量 & 閉じる ---
            // 左端: コマ戻し
            buttons.push(api.createButton("◀ 1F", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "," },
                "default": { _type: "relay", type: "video_cmd", action: "frame_backward" }
            }), {
                gridColumn: "1 / span 10", gridRow: "1", bg: "#2c3e50"
            }));

            // 中央(再生ボタンの上): 音量系
            buttons.push(api.createButton("Vol -", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "down" },
                "default": { _type: "relay", type: "video_cmd", action: "vol_down" }
            }), {
                gridColumn: "11 / span 10", gridRow: "1", bg: "#444"
            }));
            buttons.push(api.createButton("消音", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "m" },
                "default": { _type: "relay", type: "video_cmd", action: "mute" }
            }), {
                gridColumn: "21 / span 10", gridRow: "1", bg: "#444"
            }));
            buttons.push(api.createButton("Vol +", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "up" },
                "default": { _type: "relay", type: "video_cmd", action: "vol_up" }
            }), {
                gridColumn: "31 / span 10", gridRow: "1", bg: "#444"
            }));

            // 右側: コマ送り
            buttons.push(api.createButton("1F ▶", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "." },
                "default": { _type: "relay", type: "video_cmd", action: "frame_forward" }
            }), {
                gridColumn: "41 / span 10", gridRow: "1", bg: "#2c3e50"
            }));

            // 右端のユーティリティ列 (51-60列)
            // 1段目: 閉じる
            buttons.push(api.createButton("✖", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "alt+f4" },
                "default": { _type: "key", key: "ctrl+w" }
            }), {
                gridColumn: "51 / span 10", gridRow: "1", bg: "#ff3b30", disableLongPress: true
            }));
            // 2段目: 新規タブ
            buttons.push(api.createButton("➕", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "f3" },
                "default": { _type: "key", key: "ctrl+t" }
            }), {
                gridColumn: "51 / span 10", gridRow: "2", bg: "#007aff", disableLongPress: true
            }));
            // 3-4段目: フルスクリーン (全画面)
            buttons.push(api.createButton("全画面", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "enter" },
                "default": { _type: "relay", type: "video_cmd", action: "fullscreen" }
            }), {
                gridColumn: "51 / span 10", gridRow: "3 / span 2", bg: "#28a745", fontSize: "12px", disableLongPress: true
            }));

            // --- 2〜4段目 メイン操作系 ---

            // 左側: 戻る系
            buttons.push(api.createButton("◀ 1s", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "ctrl+left" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_backward", seconds: 1 }
            }), {
                gridColumn: "1 / span 10", gridRow: "2", bg: "#2c3e50"
            }));
            buttons.push(api.createButton("◀ 5s", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "left" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_backward", seconds: 5 }
            }), {
                gridColumn: "1 / span 10", gridRow: "3", bg: "#2c3e50"
            }));
            buttons.push(api.createButton("◀ 30s", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "ctrl+alt+left" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_backward", seconds: 30 }
            }), {
                gridColumn: "1 / span 10", gridRow: "4", bg: "#2c3e50"
            }));

            // 中央: 再生
            buttons.push(api.createButton("PLAY / PAUSE", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "space" },
                "default": { _type: "relay", type: "video_cmd", action: "play_pause" }
            }), {
                gridColumn: "11 / span 30", gridRow: "2 / span 3",
                bg: "#007aff", fontSize: "18px", fontWeight: "bold", borderRadius: "15px",
                disableLongPress: true
            }));

            // 右側: 進む系
            buttons.push(api.createButton("1s ▶", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "ctrl+right" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_forward", seconds: 1 }
            }), {
                gridColumn: "41 / span 10", gridRow: "2", bg: "#2c3e50"
            }));
            buttons.push(api.createButton("5s ▶", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "right" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_forward", seconds: 5 }
            }), {
                gridColumn: "41 / span 10", gridRow: "3", bg: "#2c3e50"
            }));
            buttons.push(api.createButton("30s ▶", () => api.socket.emit('smart_key', {
                "PotPlayerMini64.exe": { _type: "key", key: "ctrl+alt+right" },
                "default": { _type: "relay", type: "video_cmd", action: "seek_forward", seconds: 30 }
            }), {
                gridColumn: "41 / span 10", gridRow: "4", bg: "#2c3e50"
            }));

            return buttons;
        }
    });
})();
