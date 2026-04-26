/**
 * Mouse Server - Modules Engine
 * モジュールのロード、レンダリング、および共通UI部品（ボタン等）の提供を担当
 */

const viewport = document.getElementById('modules-viewport');
window.MODULE_REGISTRY = window.MODULE_REGISTRY || [];
let isModulesLoading = false;

// タイムアウト付きfetch
function fetchWithTimeout(url, ms = 4000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, { signal: controller.signal })
        .finally(() => clearTimeout(timer));
}

// モジュールの動的読み込み
async function loadModules(fromConnect = false) {
    if (isModulesLoading) return;
    isModulesLoading = true;

    try {
        // 1. 重複防止
        if (window.MODULE_REGISTRY && window.MODULE_REGISTRY.length > 0) {
            if (fromConnect) {
                const statusRes = await fetchWithTimeout('/api/status').catch(() => null);
                if (statusRes && statusRes.ok) {
                    const data = await statusRes.json();
                    if (data.version && data.version !== CLIENT_VERSION) {
                        const vEl = document.getElementById('version-val');
                        if (vEl) vEl.innerText = data.version;

                        console.log('Version mismatch, updating Service Worker...');
                        if ('serviceWorker' in navigator) {
                            const reg = await navigator.serviceWorker.getRegistration();
                            if (reg) await reg.update();
                        }
                        // ここで待たないと、古いキャッシュがリロードで返ってきてしまう
                        setTimeout(() => location.reload(true), 800);
                        return;
                    }
                    if (data.monitors !== undefined) updateMonitorDisplay(data.monitors);
                }
            }
            return;
        }

        // 2. 再接続時の即時スピナー
        if (fromConnect) {
            viewport.innerHTML = '<div id="modules-loading"><div class="mod-spinner"></div></div>';
            const statusRes = await fetchWithTimeout('/api/status').catch(() => null);
            if (statusRes && statusRes.ok) {
                const data = await statusRes.json();
                if (data.version && data.version !== CLIENT_VERSION) {
                    console.log('Version mismatch, updating Service Worker...');
                    if ('serviceWorker' in navigator) {
                        const reg = await navigator.serviceWorker.getRegistration();
                        if (reg) await reg.update();
                    }
                    location.reload(true);
                    return;
                }
                if (data.monitors !== undefined) updateMonitorDisplay(data.monitors);
            }
        }

        // 3. 一覧取得
        const res = await fetchWithTimeout('/api/modules').catch(() => null);
        if (!res || !res.ok) {
            if (!fromConnect) return;
            throw new Error('Offline');
        }
        const files = await res.json();

        if (!fromConnect) {
            viewport.innerHTML = '<div id="modules-loading"><div class="mod-spinner"></div></div>';
        }

        // 4. ロード実行
        window.MODULE_REGISTRY = [];
        const loadPromises = files.map(file => {
            return new Promise((resolve) => {
                const script = document.createElement('script');
                script.src = `/static/modules/${file}?t=${Date.now()}`;
                script.onload = () => resolve();
                script.onerror = () => {
                    console.error('Failed to load module:', file);
                    resolve();
                };
                document.body.appendChild(script);
            });
        });

        await Promise.all(loadPromises);
        renderModules();
    } catch (e) {
        console.error('LoadModules Error:', e);
        viewport.innerHTML = '';
    } finally {
        isModulesLoading = false;
    }
}

// モジュールのレンダリング
function renderModules() {
    viewport.innerHTML = '';
    window.MODULE_REGISTRY.sort((a, b) => (a.order || 99) - (b.order || 99));

    const api = {
        socket: socket,
        createButton: (label, onClick, style) => createButton(label, onClick, style)
    };

    window.MODULE_REGISTRY.forEach(mod => {
        if (typeof mod.init === 'function') {
            mod.init(socket);
        }

        const slide = document.createElement('div');
        slide.className = 'module-slide';
        if (mod.style) Object.assign(slide.style, mod.style);
        if (mod.className) slide.classList.add(mod.className);
        if (mod.height) slide.style.height = mod.height;

        const content = mod.render(api);
        if (Array.isArray(content)) {
            content.forEach(el => slide.appendChild(el));
        } else if (content instanceof HTMLElement) {
            slide.appendChild(content);
        }
        viewport.appendChild(slide);
    });
    adjustHeight();
}

// アクティブなボタンのキャンセル関数を保持する配列
window.ACTIVE_BUTTON_CANCELS = [];

// 画面が1ミリでもスクロールしたら強制キャンセル
viewport.addEventListener('scroll', () => {
    if (window.ACTIVE_BUTTON_CANCELS.length > 0) {
        window.ACTIVE_BUTTON_CANCELS.forEach(cancelFn => cancelFn());
        window.ACTIVE_BUTTON_CANCELS = [];
    }
});

// 共通部品: ボタン操作ロジックの適用
function setupButton(btn, onClick, options = {}) {
    let touchStarted = false;
    let isRepeating = false;
    let repeatTimer = null;
    let repeatInterval = null;

    const stopAction = () => {
        clearTimeout(repeatTimer);
        clearInterval(repeatInterval);
        repeatTimer = null;
        repeatInterval = null;
    };

    const cancelTouch = () => {
        touchStarted = false;
        btn.style.filter = '';
        btn.style.transform = '';
        stopAction();
    };

    btn.addEventListener('touchstart', (e) => {
        touchStarted = true;
        isRepeating = false;
        
        btn.style.filter = 'brightness(1.4)';
        btn.style.transform = 'scale(0.96)';

        // 強制キャンセル用の関数を登録
        window.ACTIVE_BUTTON_CANCELS.push(cancelTouch);

        // 350ms 押し続けたら長押しモード開始
        repeatTimer = setTimeout(() => {
            isRepeating = true;
            onClick(); // 1回目
            repeatInterval = setInterval(() => {
                onClick(); // 2回目以降
            }, 50);
        }, 350);
    });

    btn.addEventListener('touchmove', (e) => {
        if (!touchStarted) return;
        // ※ スクロールによる強制キャンセルがメインになるため、
        // ここでは念のためボタン外に指が出た時だけキャンセルする
        const t = e.touches[0];
        const rect = btn.getBoundingClientRect();
        const inside = (
            t.clientX >= rect.left && t.clientX <= rect.right &&
            t.clientY >= rect.top && t.clientY <= rect.bottom
        );

        if (!inside) {
            cancelTouch();
        }
    });

    btn.addEventListener('touchend', (e) => {
        e.preventDefault();
        if (touchStarted && !isRepeating) {
            onClick();
        }
        cancelTouch();
    });

    btn.addEventListener('touchcancel', () => {
        cancelTouch();
    });
}

// 共通部品: ボタン作成
function createButton(label, onClick, style = {}) {
    const btn = document.createElement('div');
    btn.className = 'module-btn';
    btn.innerHTML = label;
    
    // 背景色のエイリアス
    if (style.bg) {
        btn.style.backgroundColor = style.bg;
        delete style.bg;
    }
    
    // 全スタイル適用 (gridRow, gridColumn, fontSize等)
    Object.assign(btn.style, style);

    setupButton(btn, onClick);
    return btn;
}

// ビューポートの高さ調整
function adjustHeight() {
    const index = Math.round(viewport.scrollLeft / viewport.clientWidth);
    const slides = viewport.getElementsByClassName('module-slide');
    const targetSlide = slides[index];
    if (targetSlide) {
        const height = targetSlide.style.height || `${targetSlide.scrollHeight}px`;
        viewport.style.height = height;
    }
}

// 外部公開
window.loadModules = loadModules;
window.renderModules = renderModules;
window.adjustHeight = adjustHeight;
window.createButton = createButton;
window.setupButton = setupButton;
