/**
 * Mouse Server - Main Logic
 * Socket.io接続、トラックパッド操作、基本UI制御
 */

const trackpad = document.getElementById('trackpad');
const touchDot = document.getElementById('touch-dot');
const scrollZone = document.getElementById('scroll-zone');
const statusInd = document.getElementById('status');
const textInput = document.getElementById('text-input');
const offlineOverlay = document.getElementById('offline-overlay');

// 感度調整用定数は index.html 側でグローバルに定義されている前提

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        socket.disconnect();
    } else {
        socket.connect();
    }
});

// ボタンにエンジン共通の挙動を適用
const btnPc = document.getElementById('btn-pc-mode');
const btnTv = document.getElementById('btn-tv-mode');

if (btnPc && typeof window.setupButton === 'function') {
    window.setupButton(btnPc, () => {
        if (window.currentMonitorMode) {
            socket.emit('server_exec', { action: 'display_switch', mode: window.currentMonitorMode });
        }
    }, '#2c3e50');
}

if (btnTv && typeof window.setupButton === 'function') {
    window.setupButton(btnTv, () => {
        socket.emit('server_exec', { action: 'display_switch', mode: 'external' });
    }, '#2c3e50');
}

socket.on('connect', () => {
    statusInd.classList.add('connected');
    offlineOverlay.classList.remove('visible');
    offlineOverlay.classList.add('hidden');
    if (typeof loadModules === 'function') loadModules(true);
});

socket.on('disconnect', () => {
    statusInd.classList.remove('connected', 'state-connected', 'state-relay', 'state-monitor', 'state-mixed');
    offlineOverlay.classList.remove('hidden');

    if (Array.isArray(window.HOLD_KEY_RESETS)) {
        window.HOLD_KEY_RESETS.forEach(reset => {
            try {
                reset();
            } catch (_) {
            }
        });
    }
    
    // サーバーと切断されたら、推測タイマーも止める
    if (videoTimeInterval) {
        clearInterval(videoTimeInterval);
        videoTimeInterval = null;
    }
    // 表示も直ちに TRACKPAD に戻す
    const tl = document.getElementById('trackpad-label');
    if (tl) tl.innerText = 'TRACKPAD';
});

let isVideoRelayConnected = false;
let isVideoMonitorActive = false;
let videoTimeInterval = null;
let _videoBaseTime = 0;    // 受信した currentTime（秒）
let _videoReceivedAt = 0;  // 受信した瞬間の Date.now()
let _videoPlaybackRate = 1;// 再生速度（例：1.5）
let simulatedDuration = 0;
let videoOverlayTimer = null;
let currentOverlayText = null;

function fmtTime(s) {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60).toString().padStart(2, '0');
    if (h > 0) {
        return `${h}:${m.toString().padStart(2, '0')}:${sec}`;
    }
    return `${m}:${sec}`;
}

function updateVideoTimeDisplay() {
    const tl = document.getElementById('trackpad-label');
    if (!tl) return;

    // オーバーレイ表示（音量・速度）がアクティブな場合は、時間表示をスキップ
    if (currentOverlayText !== null) {
        tl.innerText = currentOverlayText;
        return;
    }

    // 受信時刻からの実経過時間に再生速度を掛けて現在の推定秒数を計算
    const elapsed = _videoReceivedAt ? ((Date.now() - _videoReceivedAt) / 1000) * _videoPlaybackRate : 0;
    const current = Math.min(_videoBaseTime + elapsed, simulatedDuration);
    tl.innerText = `${fmtTime(current)} / ${fmtTime(simulatedDuration)}`;
}

socket.on('server_status', (data) => {
    // サーバーから送られてきたカラーテーマを適用
    if (data.theme) {
        Object.entries(data.theme).forEach(([key, color]) => {
            document.documentElement.style.setProperty(`--color-${key}`, color);
        });
    }

    if (data.monitors !== undefined) {
        updateMonitorDisplay(data.monitors);
    }
    if (data.video_relay_connected !== undefined) {
        isVideoRelayConnected = data.video_relay_connected;
    }
    if (data.video_monitor_active !== undefined) {
        isVideoMonitorActive = data.video_monitor_active;
    }

    // 状態クラスの管理
    statusInd.classList.remove('state-relay', 'state-monitor', 'state-mixed', 'state-connected');
    
    const hasVideo = isVideoRelayConnected || isVideoMonitorActive;

    if (hasVideo) {
        // ビデオ連携がある ＝ マゼンタ
        statusInd.classList.add('state-mixed');
    } else {
        // 通常のコントローラー接続状態 ＝ 緑
        statusInd.classList.add('state-connected');
    }

    // いずれかの連携が有効ならタイマー等を管理
    if (hasVideo) {
        statusInd.classList.add('relay-connected'); // 既存の互換性用
    } else {
        statusInd.classList.remove('relay-connected');
        clearInterval(videoTimeInterval);
        videoTimeInterval = null;
        const tl = document.getElementById('trackpad-label');
        if (tl) tl.innerText = 'TRACKPAD';
    }
});

socket.on('relay', (data) => {
    if (data.type === 'video_time_update' && (isVideoRelayConnected || isVideoMonitorActive)) {
        clearInterval(videoTimeInterval);
        videoTimeInterval = null;

        // 新フォーマット: currentTime/duration/isPlaying（生データ）
        if (typeof data.currentTime === 'number' && typeof data.duration === 'number') {
            _videoBaseTime = data.currentTime;
            _videoReceivedAt = data.isPlaying ? Date.now() : 0; // 停止中は経過時間を加算しない
            
            // 速度が変更されたかチェック
            const newRate = data.playbackRate !== undefined ? data.playbackRate : 1;
            if (newRate !== _videoPlaybackRate && _videoPlaybackRate !== 0) {
                // 初回（0の時）以外で速度が変わった場合のみ表示
                currentOverlayText = `速度: ${newRate}x`;
                showOverlayTemporarily();
            }
            _videoPlaybackRate = newRate;

            simulatedDuration = data.duration;
            updateVideoTimeDisplay();
            if (data.isPlaying) {
                // 100msごとに再計算（秒が切り替わる瞬間をより正確に捉える）
                videoTimeInterval = setInterval(updateVideoTimeDisplay, 100);
            }
        }
        // 旧フォーマット: timeStr（文字列）→ 自動カウントアップなしで直接表示
        else if (typeof data.timeStr === 'string') {
            const tl = document.getElementById('trackpad-label');
            if (tl) tl.innerText = data.timeStr;
        }
    }

    // 音量アップデート
    if (data.type === 'video_volume_update') {
        currentOverlayText = `音量: ${data.volume}%`;
        showOverlayTemporarily();
    }
});

function showOverlayTemporarily() {
    updateVideoTimeDisplay();
    clearTimeout(videoOverlayTimer);
    videoOverlayTimer = setTimeout(() => {
        currentOverlayText = null;
        updateVideoTimeDisplay();
    }, 1000);
}

window.currentMonitorMode = null;
function updateMonitorDisplay(count) {
    if (!btnPc || !btnTv) return;
    const isValid = (count === 2 || count === 3);

    if (count === 3) {
        btnPc.innerText = `💻 PCモード (拡張)`;
        window.currentMonitorMode = 'extend';
    } else if (count === 2) {
        btnPc.innerText = `💻 PCモード (単独)`;
        window.currentMonitorMode = 'internal';
    } else {
        btnPc.innerText = `💻 PCモード (無効)`;
        window.currentMonitorMode = null;
    }

    [btnPc, btnTv].forEach(btn => {
        btn.style.opacity = isValid ? '1' : '0.3';
        btn.style.pointerEvents = isValid ? 'auto' : 'none';
        btn.style.backgroundColor = isValid ? '#2c3e50' : '#1a1a1a';
    });
}

// ビューポートスクロール監視
let isScrolling;
const vp = document.getElementById('modules-viewport');
if (vp) {
    vp.addEventListener('scroll', () => {
        window.clearTimeout(isScrolling);
        isScrolling = setTimeout(() => {
            const scrollPos = vp.scrollLeft / vp.clientWidth;
            if (Math.abs(scrollPos - Math.round(scrollPos)) < 0.01) {
                if (typeof adjustHeight === 'function') adjustHeight();
            }
        }, 150);
    });
}
window.addEventListener('resize', () => {
    if (typeof adjustHeight === 'function') adjustHeight();
});

// --- トラックパッド操作ロジック ---
let lastX = 0, lastY = 0;
let isTouching = false;
let isScrollMode = false;
let touchStartTime = 0;
let startX = 0, startY = 0;
let maxFingers = 0;
let pendingDx = 0, pendingDy = 0;
let pendingScrollY = 0;
let scrollOffset = 0;
let lastSecondaryY = 0;
let velocityY = 0;
let lastMoveTime = 0;
let inertiaRaf = null;
let longPressTimer = null;
let isLongPress = false;
let isDragging = false;

function sendEvents() {
    if (!isScrollMode && (pendingDx !== 0 || pendingDy !== 0)) {
        socket.emit('move', { dx: Math.round(pendingDx), dy: Math.round(pendingDy) });
        pendingDx = 0; pendingDy = 0;
    }
    if (pendingScrollY !== 0) {
        socket.emit('scroll', { dy: Math.round(pendingScrollY) });
        pendingScrollY = 0;
    }
    requestAnimationFrame(sendEvents);
}
requestAnimationFrame(sendEvents);

function applyInertia() {
    if (Math.abs(velocityY) > CONFIG.inertiaThreshold) {
        pendingScrollY += velocityY;
        scrollOffset += velocityY * CONFIG.visualScrollScale;
        scrollZone.style.backgroundPosition = `0 ${scrollOffset}px`;
        velocityY *= CONFIG.inertiaFriction;
        inertiaRaf = requestAnimationFrame(applyInertia);
    } else {
        velocityY = 0; inertiaRaf = null;
        scrollZone.classList.remove('scrolling');
    }
}

trackpad.addEventListener('touchstart', (e) => {
    if (e.cancelable) e.preventDefault();
    if (inertiaRaf) { cancelAnimationFrame(inertiaRaf); inertiaRaf = null; }
    velocityY = 0; pendingDx = 0; pendingDy = 0;
    const currentFingers = e.touches.length;
    maxFingers = Math.max(maxFingers, currentFingers);
    const t = e.touches[0];
    const rect = trackpad.getBoundingClientRect();
    const relX = t.clientX - rect.left;
    const relY = t.clientY - rect.top;

    if (currentFingers === 1) {
        lastX = t.clientX; lastY = t.clientY; startX = t.clientX; startY = t.clientY;
        touchStartTime = Date.now(); lastMoveTime = Date.now(); isTouching = true;
        isLongPress = false;
        touchDot.style.background = 'rgba(255, 215, 0, 0.3)';
        touchDot.style.boxShadow = '0 0 15px rgba(255, 215, 0, 0.4)';
        longPressTimer = setTimeout(() => {
            isLongPress = true;
            touchDot.style.background = 'rgba(255, 50, 50, 0.6)';
            touchDot.style.boxShadow = '0 0 25px rgba(255, 50, 50, 0.8)';
        }, CONFIG.rightClickThreshold);

        if (relX > rect.width - 70 && relY > rect.height * 0.66) {
            isScrollMode = true; touchDot.style.display = 'none';
            scrollZone.classList.add('scrolling');
            clearTimeout(longPressTimer);
        } else {
            isScrollMode = false; touchDot.style.display = 'block';
            touchDot.style.left = relX + 'px'; touchDot.style.top = relY + 'px';
        }
    }
    if (e.touches.length >= 2) lastSecondaryY = e.touches[1].clientY;
}, { passive: false });

trackpad.addEventListener('touchmove', (e) => {
    if (e.cancelable) e.preventDefault();
    if (!isTouching) return;
    const now = Date.now();
    const dt = now - lastMoveTime;
    lastMoveTime = now;
    const currentFingers = e.touches.length;
    maxFingers = Math.max(maxFingers, currentFingers);
    const t = e.touches[0];
    const rect = trackpad.getBoundingClientRect();
    const relX = t.clientX - rect.left;
    const relY = t.clientY - rect.top;
    const currX = t.clientX; const currY = t.clientY;
    let dx = currX - lastX; let dy = currY - lastY;

    if (isScrollMode) {
        const absDy = Math.abs(dy);
        if (absDy > 0.1) {
            let multiplier = CONFIG.scrollBase + (absDy * CONFIG.scrollAccel);
            if (multiplier > CONFIG.scrollMax) multiplier = CONFIG.scrollMax;
            const finalDy = dy * multiplier;
            pendingScrollY += finalDy;
            if (dt > 0) velocityY = finalDy;
            scrollOffset += finalDy * CONFIG.visualScrollScale;
            scrollZone.style.backgroundPosition = `0 ${scrollOffset}px`;
        }
    } else {
        touchDot.style.left = relX + 'px'; touchDot.style.top = relY + 'px';
        const distFromStart = Math.sqrt(Math.pow(t.clientX - startX, 2) + Math.pow(t.clientY - startY, 2));
        if (!isLongPress && distFromStart > 15) clearTimeout(longPressTimer);
        if (isLongPress && !isDragging && (dx !== 0 || dy !== 0)) {
            isDragging = true;
            socket.emit('mouse_down', { button: 'left' });
            dx = 0; dy = 0;
        }
        if (currentFingers === 1) {
            const dist = Math.sqrt(dx * dx + dy * dy);
            let multiplier = CONFIG.mouseBase + (dist * CONFIG.mouseAccel);
            if (multiplier > CONFIG.mouseMax) multiplier = CONFIG.mouseMax;
            pendingDx += dx * multiplier; pendingDy += dy * multiplier;
        }
    }

    if (e.touches.length >= 2) {
        const t2 = e.touches[1];
        const rect2 = trackpad.getBoundingClientRect();
        const relX2 = t2.clientX - rect2.left;
        const relY2 = t2.clientY - rect2.top;
        if (relX2 > rect2.width - 70 && relY2 > rect2.height * 0.66) {
            const currY2 = t2.clientY;
            const dy2 = currY2 - lastSecondaryY;
            const absDy2 = Math.abs(dy2);
            if (absDy2 > 0.1) {
                let multiplier = CONFIG.scrollBase + (absDy2 * CONFIG.scrollAccel);
                if (multiplier > CONFIG.scrollMax) multiplier = CONFIG.scrollMax;
                const finalDy2 = dy2 * multiplier;
                pendingScrollY += finalDy2; velocityY = finalDy2;
                scrollOffset += finalDy2 * CONFIG.visualScrollScale;
                scrollZone.style.backgroundPosition = `0 ${scrollOffset}px`;
                scrollZone.classList.add('scrolling');
            }
            lastSecondaryY = currY2;
        }
    }
    lastX = currX; lastY = currY;
}, { passive: false });

let lastTapTime = 0, lastTapX = 0, lastTapY = 0;
trackpad.addEventListener('touchend', (e) => {
    if (e.cancelable) e.preventDefault();
    const now = Date.now();
    const touchDuration = now - touchStartTime;
    const t = e.changedTouches[0];
    const rect = trackpad.getBoundingClientRect();
    const currentRelX = t.clientX - rect.left;
    const currentRelY = t.clientY - rect.top;
    const dist = Math.sqrt(Math.pow(t.clientX - startX, 2) + Math.pow(t.clientY - startY, 2));
    const timeSinceLastMove = now - lastMoveTime;

    if (timeSinceLastMove < 100 && Math.abs(velocityY) > CONFIG.inertiaThreshold) {
        if (inertiaRaf) cancelAnimationFrame(inertiaRaf);
        inertiaRaf = requestAnimationFrame(applyInertia);
    } else {
        if (!isDragging && e.touches.length === 0) {
            velocityY = 0; scrollZone.classList.remove('scrolling');
        }
    }

    if (e.touches.length === 0) {
        if (isDragging) {
            socket.emit('mouse_up', { button: 'left' });
            isDragging = false;
        } else if (touchDuration < 300 && dist < 20) {
            const tapDist = Math.sqrt(Math.pow(currentRelX - lastTapX, 2) + Math.pow(currentRelY - lastTapY, 2));
            if ((now - lastTapTime) < 300 && tapDist < 35) {
                socket.emit('click', { button: 'left', double: true });
                createRipple(currentRelX, currentRelY, 'rgba(255, 255, 255, 0.9)');
                lastTapTime = 0;
            } else {
                socket.emit('click', { button: 'left', double: false });
                createRipple(currentRelX, currentRelY);
                lastTapTime = now; lastTapX = currentRelX; lastTapY = currentRelY;
            }
        } else if (isLongPress && dist < 25) {
            socket.emit('click', { button: 'right', double: false });
            createRipple(currentRelX, currentRelY, 'rgba(255, 50, 50, 0.8)');
        }
        clearTimeout(longPressTimer); isLongPress = false; isTouching = false;
        isScrollMode = false; maxFingers = 0; pendingDx = 0; pendingDy = 0;
        touchDot.style.display = 'none';
    }
});

textInput.addEventListener('focus', () => {
    // キーボードが表示される時間を考慮して少し遅延させてスクロール
    setTimeout(() => {
        textInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 300);
});

let bsCount = 0;
let lastBsTime = 0;

textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        if (textInput.value) {
            socket.emit('text', { text: textInput.value });
            textInput.value = '';
            // 送信時のフラッシュ演出
            textInput.classList.remove('sent-flash');
            void textInput.offsetWidth; // 強制再描画（アニメーションのリセット）
            textInput.classList.add('sent-flash');
            setTimeout(() => textInput.classList.remove('sent-flash'), 400);
            
            // 文字がある時は閉じない
        } else {
            socket.emit('key', { key: 'enter' });
            textInput.blur(); // 空の時だけ閉じる
        }
    } else if (e.key === 'Backspace' && !textInput.value) {
        const now = Date.now();
        if (now - lastBsTime < 150) { // 150ms以内に連打された場合(バックスペース長押し想定)
            bsCount++;
        } else {
            bsCount = 1;
        }
        lastBsTime = now;

        socket.emit('key', { key: 'backspace' });

        if (bsCount === 3) {
            socket.emit('key', { key: 'ctrl+a' });
            socket.emit('key', { key: 'backspace' });
            bsCount = 0;
        }
    } else {
        bsCount = 0;
    }
});

function createRipple(x, y, color = 'rgba(255, 255, 255, 0.8)') {
    const ripple = document.createElement('div');
    ripple.className = 'ripple';
    ripple.style.left = x + 'px'; ripple.style.top = y + 'px';
    ripple.style.backgroundColor = color;
    trackpad.appendChild(ripple);
    setTimeout(() => ripple.remove(), 400);
}

// 初期ロード実行
if (typeof loadModules === 'function') loadModules();

// PWA Service Worker
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js'); });
}
