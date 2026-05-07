/**
 * Mouse Server - Modules Engine
 * モジュールのロード、レンダリング、および共通UI部品（ボタン等）の提供を担当
 */

const viewport = document.getElementById('modules-viewport');

// --- ブレイクスルー: スクロールバグ回避用ラッパーの生成 ---
let wrapper = document.getElementById('modules-wrapper');
if (!wrapper) {
    wrapper = document.createElement('div');
    wrapper.id = 'modules-wrapper';
    wrapper.style.transition = 'height 0.2s cubic-bezier(0.25, 1, 0.5, 1)';
    wrapper.style.overflow = 'hidden';
    wrapper.style.width = '100%';
    wrapper.style.height = '80px'; 
    wrapper.style.borderBottom = '1px solid #333';
    wrapper.style.position = 'relative'; // ドットの配置用
    
    viewport.parentNode.insertBefore(wrapper, viewport);
    wrapper.appendChild(viewport);

    // ドットコンテナの作成
    const dotsContainer = document.createElement('div');
    dotsContainer.id = 'page-dots';
    wrapper.appendChild(dotsContainer);
    
    // Viewportは固定の巨大な高さを持たせ、伸縮させない
    viewport.style.height = '1000px';
    viewport.style.minHeight = '1000px';
    viewport.style.transition = 'none';
    viewport.style.alignItems = 'flex-start';
    viewport.style.borderBottom = 'none';
}

window.MODULE_REGISTRY = window.MODULE_REGISTRY || [];
let isModulesLoading = false;
window.HOLD_KEY_RESETS = window.HOLD_KEY_RESETS || [];

// --- エンジン設定パラメータ ---
const ENGINE_CONFIG = {
    LONG_PRESS_DELAY: 400,   // 長押し判定までの時間(ms)
    REPEAT_INTERVAL: 30,     // 連打の間隔(ms)
    SWIPE_THRESHOLD: 5,      // スワイプとみなす移動距離(px)
    ACTIVE_BRIGHTNESS: 1.4,  // 押下時の明るさ
    ACTIVE_SCALE: 0.96       // 押下時の縮小率
};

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
    const dotsContainer = document.getElementById('page-dots');
    if (dotsContainer) dotsContainer.innerHTML = ''; // ドットをリセット

    window.MODULE_REGISTRY.sort((a, b) => (a.order || 99) - (b.order || 99));

    const api = {
        socket: socket,
        createButton: (label, onClick, style) => createButton(label, onClick, style)
    };

    window.MODULE_REGISTRY.forEach((mod, index) => {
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

        // ドットの生成
        if (dotsContainer) {
            const dot = document.createElement('div');
            dot.className = 'dot';
            if (index === 0) dot.classList.add('active');
            dotsContainer.appendChild(dot);
        }
    });
    adjustHeight();
}

// アクティブなボタンのキャンセル関数を保持する配列
window.ACTIVE_BUTTON_CANCELS = [];
let dotHideTimer = null;

// 画面が1ミリでもスクロールしたら強制キャンセル ＆ 半分過ぎたら高さ更新
viewport.addEventListener('scroll', () => {
    adjustHeight();

    // ページインジケーターの更新
    const dotsContainer = document.getElementById('page-dots');
    if (dotsContainer) {
        dotsContainer.classList.add('visible');
        
        const clientWidth = viewport.clientWidth;
        if (clientWidth > 0) {
            const index = Math.round(viewport.scrollLeft / clientWidth);
            const dots = dotsContainer.getElementsByClassName('dot');
            Array.from(dots).forEach((dot, i) => {
                dot.classList.toggle('active', i === index);
            });
        }

        // 一定時間後にも念のため非表示にする（scrollendが来ない場合用）
        clearTimeout(dotHideTimer);
        dotHideTimer = setTimeout(() => {
            dotsContainer.classList.remove('visible');
        }, 500);
    }

    if (window.ACTIVE_BUTTON_CANCELS.length > 0) {
        window.ACTIVE_BUTTON_CANCELS.forEach(cancelFn => cancelFn());
        window.ACTIVE_BUTTON_CANCELS = [];
    }
});

// スワイプが完全に停止した瞬間にインジケーターを消す
viewport.addEventListener('scrollend', () => {
    const dotsContainer = document.getElementById('page-dots');
    if (dotsContainer) {
        dotsContainer.classList.remove('visible');
    }
});

// 共通部品: ボタン操作ロジックの適用
function setupButton(btn, onClick, options = {}) {
    let touchStarted = false;
    let isRepeating = false;
    let repeatTimer = null;
    let repeatInterval = null;
    let startX = 0, startY = 0;

    if (options.holdKey) {
        let isLocked = false;

        const applyHoldKeyStyle = () => {
            btn.style.transform = '';
            if (isLocked) {
                btn.style.filter = `brightness(1.8)`;
                btn.style.boxShadow = `inset 0 0 10px rgba(0,0,0,0.5), 0 0 5px rgba(255,255,255,0.5)`;
            } else {
                btn.style.filter = '';
                btn.style.boxShadow = '';
            }
        };

        const cancelHoldKeyTouch = () => {
            touchStarted = false;
            btn.style.transform = '';
            applyHoldKeyStyle();
        };

        const forceUnlock = () => {
            isLocked = false;
            touchStarted = false;
            btn.style.transform = '';
            applyHoldKeyStyle();
        };

        window.HOLD_KEY_RESETS.push(forceUnlock);

        btn.addEventListener('touchstart', (e) => {
            touchStarted = true;
            const t = e.touches[0];
            startX = t.clientX;
            startY = t.clientY;
            btn.style.transform = `scale(${ENGINE_CONFIG.ACTIVE_SCALE})`;
            window.ACTIVE_BUTTON_CANCELS.push(cancelHoldKeyTouch);
        });
        btn.addEventListener('touchmove', (e) => {
            if (!touchStarted) return;
            const t = e.touches[0];
            const dx = Math.abs(t.clientX - startX);
            const dy = Math.abs(t.clientY - startY);
            const rect = btn.getBoundingClientRect();
            const inside = (
                t.clientX >= rect.left && t.clientX <= rect.right &&
                t.clientY >= rect.top && t.clientY <= rect.bottom
            );

            if (dx > ENGINE_CONFIG.SWIPE_THRESHOLD || dy > ENGINE_CONFIG.SWIPE_THRESHOLD || !inside) {
                cancelHoldKeyTouch();
            }
        });
        btn.addEventListener('touchend', (e) => {
            e.preventDefault();
            if (!touchStarted) return;
            isLocked = !isLocked;
            if (isLocked) {
                options.socket.emit('key_down', { key: options.holdKey });
            } else {
                options.socket.emit('key_up', { key: options.holdKey });
            }
            touchStarted = false;
            applyHoldKeyStyle();
        });
        btn.addEventListener('touchcancel', () => { cancelHoldKeyTouch(); });
        return;
    }

    // --- トグル（ホールド）キー用の専用処理 ---
    if (options.isToggle) {
        let isToggled = false;
        const applyToggleStyle = () => {
            btn.style.transform = '';
            if (isToggled) {
                btn.style.filter = `brightness(1.8)`;
                btn.style.boxShadow = `inset 0 0 10px rgba(0,0,0,0.5), 0 0 5px rgba(255,255,255,0.5)`;
            } else {
                btn.style.filter = '';
                btn.style.boxShadow = '';
            }
        };

        btn.addEventListener('touchstart', (e) => {
            touchStarted = true;
            btn.style.transform = `scale(${ENGINE_CONFIG.ACTIVE_SCALE})`;
        });
        btn.addEventListener('touchend', (e) => {
            e.preventDefault();
            if (!touchStarted) return;
            isToggled = !isToggled;
            if (isToggled) {
                if (options.onToggleOn) options.onToggleOn();
            } else {
                if (options.onToggleOff) options.onToggleOff();
            }
            applyToggleStyle();
            touchStarted = false;
        });
        btn.addEventListener('touchcancel', () => { touchStarted = false; btn.style.transform = ''; });
        return;
    }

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
        const t = e.touches[0];
        startX = t.clientX;
        startY = t.clientY;

        btn.style.filter = `brightness(${ENGINE_CONFIG.ACTIVE_BRIGHTNESS})`;
        btn.style.transform = `scale(${ENGINE_CONFIG.ACTIVE_SCALE})`;

        // 強制キャンセル用の関数を登録
        window.ACTIVE_BUTTON_CANCELS.push(cancelTouch);

        // 長押し判定開始 (オプションで無効化されていない場合のみ)
        if (!options.disableLongPress) {
            repeatTimer = setTimeout(() => {
                isRepeating = true;
                onClick();
                repeatInterval = setInterval(() => {
                    onClick();
                }, ENGINE_CONFIG.REPEAT_INTERVAL);
            }, ENGINE_CONFIG.LONG_PRESS_DELAY);
        }
    });

    btn.addEventListener('touchmove', (e) => {
        if (!touchStarted) return;
        const t = e.touches[0];

        // 判定1: 移動距離のチェック
        const dx = Math.abs(t.clientX - startX);
        const dy = Math.abs(t.clientY - startY);

        // 判定2: エリア外チェック
        const rect = btn.getBoundingClientRect();
        const inside = (
            t.clientX >= rect.left && t.clientX <= rect.right &&
            t.clientY >= rect.top && t.clientY <= rect.bottom
        );

        if (dx > ENGINE_CONFIG.SWIPE_THRESHOLD || dy > ENGINE_CONFIG.SWIPE_THRESHOLD || !inside) {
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
function createButton(label, onClick, options = {}) {
    const btn = document.createElement('div');
    btn.className = 'module-btn';
    btn.innerHTML = label;

    // スタイルとオプションを分離
    const { bg, disableLongPress, holdKey, isToggle, onToggleOn, onToggleOff, ...style } = options;

    if (bg) {
        btn.style.backgroundColor = bg;
    }

    // 全スタイル適用 (gridRow, gridColumn, fontSize等)
    Object.assign(btn.style, style);

    setupButton(btn, onClick, { disableLongPress, holdKey, isToggle, onToggleOn, onToggleOff, socket });
    return btn;
}

// ビューポートの高さ調整
function adjustHeight() {
    const clientWidth = viewport.clientWidth;
    if (clientWidth === 0) return;

    const index = Math.round(viewport.scrollLeft / clientWidth);
    const slides = viewport.getElementsByClassName('module-slide');
    const targetSlide = slides[index];
    if (targetSlide) {
        const newHeight = targetSlide.style.height || `${targetSlide.scrollHeight}px`;
        // 現在の高さと異なる場合のみ更新（ブラウザの再計算負荷を軽減）
        if (wrapper.style.height !== newHeight) {
            wrapper.style.height = newHeight;
        }
    }
}

// 外部公開
window.loadModules = loadModules;
window.renderModules = renderModules;
window.adjustHeight = adjustHeight;
window.createButton = createButton;
window.setupButton = setupButton;
