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

// 共通部品: ボタン操作ロジックの適用
function setupButton(btn, onClick, originalBg = '') {
    let touchStarted = false;
    let startX = 0, startY = 0;
    const activeColor = '#007aff';

    btn.style.touchAction = 'none'; // ブラウザのスクロール干渉を防止

    btn.addEventListener('touchstart', (e) => {
        touchStarted = true;
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;
        btn.style.backgroundColor = activeColor;
    });

    btn.addEventListener('touchmove', (e) => {
        if (!touchStarted) return;
        const t = e.touches[0];
        const rect = btn.getBoundingClientRect();

        // 判定1: ボタンエリア外に出たか
        const inside = (
            t.clientX >= rect.left && t.clientX <= rect.right &&
            t.clientY >= rect.top && t.clientY <= rect.bottom
        );

        // 判定2: 指が20px以上移動したか（スワイプとみなす）
        const dx = Math.abs(t.clientX - startX);
        const dy = Math.abs(t.clientY - startY);

        if (!inside || dx > 20 || dy > 20) {
            touchStarted = false;
            btn.style.backgroundColor = originalBg;
            return;
        }
    });

    btn.addEventListener('touchend', (e) => {
        e.preventDefault();
        if (touchStarted) onClick();
        touchStarted = false;
        btn.style.backgroundColor = originalBg;
    });

    btn.addEventListener('touchcancel', () => {
        touchStarted = false;
        btn.style.backgroundColor = originalBg;
    });
}

// 共通部品: ボタン作成
function createButton(label, onClick, style = {}) {
    const btn = document.createElement('div');
    btn.className = 'module-btn';
    btn.innerHTML = label;
    if (style.color) btn.style.color = style.color;
    if (style.bg) btn.style.backgroundColor = style.bg;
    if (style.gridArea) btn.style.gridArea = style.gridArea;

    setupButton(btn, onClick, style.bg || '');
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
