// ==UserScript==
// @name         福建农林大学正方教务一键评教
// @namespace    https://github.com/thekfjie/fafu-eval-userscript
// @version      3.8
// @description  自动穿透 Frame/iframe，按教师分组随机 1 项选"良好"、其余选"优秀"，等待真实回发与冷却后保存并切换下一门；纯本地浏览器运行，不上传任何账号密码，最终提交由本人手动点击。
// @author       thekfjie
// @license      MIT
// @match        http://jwgl.fafu.edu.cn/*
// @match        https://jwgl.fafu.edu.cn/*
// @run-at       document-start
// @homepageURL  https://github.com/thekfjie/fafu-eval-userscript
// @supportURL   https://github.com/thekfjie/fafu-eval-userscript/issues
// @downloadURL  https://raw.githubusercontent.com/thekfjie/fafu-eval-userscript/main/fafu-eval.user.js
// @updateURL    https://raw.githubusercontent.com/thekfjie/fafu-eval-userscript/main/fafu-eval.user.js
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    if (location.hostname !== 'jwgl.fafu.edu.cn') {
        return;
    }

    const CONFIG = {
        DELAY_BEFORE_FILL: 1200,
        DELAY_BEFORE_SAVE: 1000,
        DELAY_AFTER_SAVE: 900,
        DELAY_BEFORE_SWITCH: 900,
        RANDOM_EXTRA_DELAY: 600,
        CHECK_INTERVAL: 250,
        IDLE_SCAN_INTERVAL: 1500,
        MAX_WAIT_TIME: 30000,
        STORAGE_KEY: 'zfpj_auto_state_v38',
        LEGACY_STORAGE_KEYS: ['zfpj_auto_state_v37'],
        PANEL_VERSION: 'v3.8',
        RESUME_WINDOW_MS: 90000,
    };

    const REJECT_KEYWORDS = [
        '相同',
        '未评',
        '未选择',
        '失败',
        '错误',
        '不能为空',
        '请先选择',
        '不能保存',
        '不能全部',
        '不能完全',
        '超过',
        '间隔',
        '太快',
        '请等待',
        '超时',
        '非法',
        '防盗链',
        '请登录',
    ];

    const STATIC_ALERT_BLACKLIST = [
        '对不起,禁止使用此功能',
        '总体印象分必须为小于等于100的数字',
    ];

    function loadRawState() {
        try {
            const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    function isRunActiveInStorage() {
        const state = loadRawState();
        if (!state || !state.running) {
            return false;
        }
        return (Date.now() - (state.lastUpdate || 0)) < CONFIG.RESUME_WINDOW_MS;
    }

    // -----------------------------------------------------------------------
    // 自动化运行期间在评教文档内非阻塞捕获正方 alert()，避免弹窗卡死流程；
    // 停止或空闲时完全透传原生 alert，不改变教务系统原有交互。
    // -----------------------------------------------------------------------
    function installEvalAlertHook() {
        const path = String(location.pathname || '').toLowerCase();
        if (!/(xsjxpj|xspj|jxpj)/.test(path)) {
            return;
        }

        if (window.__zfpjAlertHookInstalled) {
            return;
        }
        window.__zfpjAlertHookInstalled = true;
        window.__zfpjCapturedAlerts = window.__zfpjCapturedAlerts || [];

        const nativeAlert = window.alert;
        if (typeof nativeAlert !== 'function') {
            return;
        }

        try {
            window.alert = function(msg) {
                const text = String(msg == null ? '' : msg).trim();
                if (isRunActiveInStorage()) {
                    if (text) {
                        window.__zfpjCapturedAlerts.push(text);
                    }
                    try {
                        console.log('[评教助手] 捕获教务提示:', text);
                    } catch (e) {}
                    return;
                }
                return nativeAlert.call(window, msg);
            };
        } catch (e) {}
    }

    installEvalAlertHook();

    // 仅在顶层窗口渲染控制面板，避免 iframe 内重复注入
    if (window.top !== window.self) {
        return;
    }

    // 登录页 / 错误跳转页不渲染干扰面板
    function isNonOperationalPage() {
        const path = String(location.pathname || '').toLowerCase();
        return (
            path.indexOf('default2.aspx') !== -1 ||
            path.indexOf('default_ysdx.aspx') !== -1 ||
            path.indexOf('checkcode.aspx') !== -1 ||
            path.indexOf('zdy.htm') !== -1 ||
            path === '/'
        );
    }

    if (isNonOperationalPage()) {
        return;
    }

    function whenBodyReady(callback) {
        if (document.body || document.documentElement) {
            if (document.readyState !== 'loading') {
                callback();
                return;
            }
        }
        const onReady = function() {
            document.removeEventListener('DOMContentLoaded', onReady);
            callback();
        };
        document.addEventListener('DOMContentLoaded', onReady);
    }

    whenBodyReady(initController);

    function initController() {
        if (document.getElementById('zfpj-assistant-host')) {
            return;
        }

        // 若用户残留旧版 v3.7 面板节点，清理避免双面板重叠
        const legacyPanel = document.getElementById('zfpj-assistant-panel');
        if (legacyPanel && legacyPanel.parentNode) {
            legacyPanel.parentNode.removeChild(legacyPanel);
        }

        for (const legacyKey of CONFIG.LEGACY_STORAGE_KEYS) {
            try {
                localStorage.removeItem(legacyKey);
            } catch (e) {}
        }

        // 使用 Shadow DOM 彻底隔离正方教务旧版全局 CSS 与怪异模式样式干扰
        const host = document.createElement('div');
        host.id = 'zfpj-assistant-host';
        host.style.cssText = 'all:initial;position:fixed;bottom:16px;right:16px;z-index:2147483647;pointer-events:none;';
        (document.body || document.documentElement).appendChild(host);

        const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
        shadow.innerHTML = `
            <style>
                :host {
                    all: initial;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
                    font-size: 13px;
                    line-height: 1.45;
                    color: #0f172a;
                    text-align: left;
                }

                *, *::before, *::after {
                    box-sizing: border-box;
                }

                .root {
                    pointer-events: auto;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
                    font-size: 13px;
                    line-height: 1.45;
                    color: #0f172a;
                    text-align: left;
                    -webkit-font-smoothing: antialiased;
                }

                .pill {
                    display: none;
                    align-items: center;
                    gap: 7px;
                    height: 34px;
                    padding: 0 12px;
                    border: 1px solid #cbd5e1;
                    border-radius: 999px;
                    background: #ffffff;
                    box-shadow: 0 6px 20px rgba(15, 23, 42, 0.14);
                    color: #0f172a;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 600;
                    line-height: 1;
                    cursor: pointer;
                    user-select: none;
                    transition: background-color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
                }

                .pill:hover {
                    background: #f8fafc;
                    border-color: #94a3b8;
                }

                .pill-dot {
                    width: 8px;
                    height: 8px;
                    border-radius: 999px;
                    background: #94a3b8;
                    flex-shrink: 0;
                }

                .pill-dot.is-ready { background: #16a34a; }
                .pill-dot.is-running { background: #2563eb; }
                .pill-dot.is-error { background: #dc2626; }

                .pill-ver {
                    color: #64748b;
                    font-size: 11px;
                    font-weight: 500;
                }

                .root.is-collapsed .pill {
                    display: inline-flex;
                }

                .root.is-collapsed .panel {
                    display: none;
                }

                .panel {
                    width: 296px;
                    max-width: calc(100vw - 24px);
                    max-height: calc(100vh - 24px);
                    overflow-y: auto;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    background: #ffffff;
                    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06);
                }

                .header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 8px;
                    padding: 11px 14px;
                    border-bottom: 1px solid #f1f5f9;
                    cursor: grab;
                    user-select: none;
                }

                .header:active {
                    cursor: grabbing;
                }

                .title-group {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    min-width: 0;
                }

                .title {
                    margin: 0;
                    font-size: 14px;
                    font-weight: 700;
                    color: #0f172a;
                    white-space: nowrap;
                }

                .ver {
                    font-size: 11px;
                    font-weight: 500;
                    color: #64748b;
                }

                .badge {
                    display: inline-flex;
                    align-items: center;
                    height: 20px;
                    padding: 0 8px;
                    border-radius: 999px;
                    font-size: 11px;
                    font-weight: 600;
                    white-space: nowrap;
                    flex-shrink: 0;
                }

                .badge-idle { background: #f1f5f9; color: #475569; }
                .badge-running { background: #dbeafe; color: #1d4ed8; }
                .badge-success { background: #dcfce7; color: #15803d; }
                .badge-warning { background: #fef3c7; color: #b45309; }
                .badge-error { background: #fee2e2; color: #b91c1c; }

                .collapse-btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    height: 24px;
                    padding: 0 8px;
                    border: 1px solid #e2e8f0;
                    border-radius: 6px;
                    background: #ffffff;
                    color: #475569;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 500;
                    cursor: pointer;
                    flex-shrink: 0;
                    transition: background-color 0.15s ease, color 0.15s ease;
                }

                .collapse-btn:hover {
                    background: #f1f5f9;
                    color: #0f172a;
                }

                .body {
                    display: flex;
                    flex-direction: column;
                    gap: 10px;
                    padding: 12px 14px 14px;
                }

                .status-box {
                    padding: 10px 12px;
                    border: 1px solid #e2e8f0;
                    border-radius: 8px;
                    background: #f8fafc;
                }

                .status-title {
                    font-size: 13px;
                    font-weight: 600;
                    color: #0f172a;
                    word-break: break-word;
                }

                .status-detail {
                    margin-top: 4px;
                    font-size: 12px;
                    color: #475569;
                    white-space: pre-line;
                    word-break: break-word;
                }

                .status-detail:empty {
                    display: none;
                }

                .progress-track {
                    margin-top: 8px;
                    height: 5px;
                    border-radius: 999px;
                    background: #e2e8f0;
                    overflow: hidden;
                }

                .progress-fill {
                    height: 100%;
                    width: 0%;
                    border-radius: 999px;
                    background: #2563eb;
                    transition: width 0.25s ease, background-color 0.2s ease;
                }

                .progress-fill.is-success {
                    background: #16a34a;
                }

                .alert-box {
                    margin-top: 8px;
                    padding: 6px 8px;
                    border: 1px solid #fed7aa;
                    border-radius: 6px;
                    background: #fff7ed;
                    color: #9a3412;
                    font-size: 11px;
                    word-break: break-word;
                }

                .alert-box.is-success {
                    border-color: #bbf7d0;
                    background: #f0fdf4;
                    color: #166534;
                }

                .countdown {
                    padding: 7px 10px;
                    border: 1px solid #bfdbfe;
                    border-radius: 8px;
                    background: #eff6ff;
                    color: #1d4ed8;
                    font-size: 12px;
                    font-weight: 600;
                    text-align: center;
                    font-variant-numeric: tabular-nums;
                }

                .is-hidden {
                    display: none !important;
                }

                .option-row {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    font-size: 12px;
                    color: #334155;
                    cursor: pointer;
                    user-select: none;
                }

                .option-row input[type="checkbox"] {
                    width: 14px;
                    height: 14px;
                    margin: 0;
                    accent-color: #0f172a;
                    cursor: pointer;
                    flex-shrink: 0;
                }

                .actions {
                    display: grid;
                    grid-template-columns: 1fr 76px;
                    gap: 8px;
                }

                .btn {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    height: 36px;
                    padding: 0 12px;
                    border-radius: 8px;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 600;
                    cursor: pointer;
                    white-space: nowrap;
                    transition: background-color 0.15s ease, opacity 0.15s ease, border-color 0.15s ease;
                }

                .btn:disabled {
                    opacity: 0.45;
                    cursor: not-allowed;
                }

                .btn-primary {
                    border: 1px solid #0f172a;
                    background: #0f172a;
                    color: #ffffff;
                }

                .btn-primary:hover:not(:disabled) {
                    background: #1e293b;
                }

                .btn-secondary {
                    border: 1px solid #cbd5e1;
                    background: #ffffff;
                    color: #334155;
                }

                .btn-secondary:hover:not(:disabled) {
                    background: #f1f5f9;
                    color: #0f172a;
                }

                .footnote {
                    font-size: 11px;
                    color: #64748b;
                    line-height: 1.45;
                }
            </style>

            <div id="zfpjRoot" class="root is-collapsed">
                <button id="zfpjMiniPill" class="pill" type="button" title="展开评教助手">
                    <span id="zfpjPillDot" class="pill-dot"></span>
                    <span>评教助手</span>
                    <span class="pill-ver">${CONFIG.PANEL_VERSION}</span>
                </button>

                <div id="zfpjPanel" class="panel">
                    <div id="zfpjHeader" class="header" title="按住可拖动面板">
                        <div class="title-group">
                            <h3 class="title">评教助手 <span class="ver">${CONFIG.PANEL_VERSION}</span></h3>
                            <span id="zfpjRunBadge" class="badge badge-idle">待命</span>
                        </div>
                        <button id="zfpjCollapseBtn" class="collapse-btn" type="button" title="收起面板">收起</button>
                    </div>

                    <div class="body">
                        <div class="status-box">
                            <div id="zfpjStatusText" class="status-title">正在检测评教页面...</div>
                            <div id="zfpjProgressText" class="status-detail"></div>
                            <div id="zfpjProgressTrack" class="progress-track is-hidden">
                                <div id="zfpjProgressFill" class="progress-fill"></div>
                            </div>
                            <div id="zfpjAlertText" class="alert-box is-hidden"></div>
                        </div>

                        <div id="zfpjCountdown" class="countdown is-hidden">等待中...</div>

                        <label class="option-row">
                            <input id="zfpjSkipFilled" type="checkbox">
                            <span>跳过已有评分的课程</span>
                        </label>

                        <div class="actions">
                            <button id="zfpjStartBtn" class="btn btn-primary" type="button" disabled>开始自动评教</button>
                            <button id="zfpjStopBtn" class="btn btn-secondary" type="button" disabled>停止</button>
                        </div>

                        <div class="footnote">每组随机 1 项良好、其余优秀；全部保存后请手动点最终“提交”。</div>
                    </div>
                </div>
            </div>
        `;

        const root = shadow.querySelector('#zfpjRoot');
        const headerEl = shadow.querySelector('#zfpjHeader');
        const miniPill = shadow.querySelector('#zfpjMiniPill');
        const pillDot = shadow.querySelector('#zfpjPillDot');
        const collapseBtn = shadow.querySelector('#zfpjCollapseBtn');
        const statusText = shadow.querySelector('#zfpjStatusText');
        const progressText = shadow.querySelector('#zfpjProgressText');
        const progressTrack = shadow.querySelector('#zfpjProgressTrack');
        const progressFill = shadow.querySelector('#zfpjProgressFill');
        const alertText = shadow.querySelector('#zfpjAlertText');
        const countdownDiv = shadow.querySelector('#zfpjCountdown');
        const runBadge = shadow.querySelector('#zfpjRunBadge');
        const skipFilledInput = shadow.querySelector('#zfpjSkipFilled');
        const btnStart = shadow.querySelector('#zfpjStartBtn');
        const btnStop = shadow.querySelector('#zfpjStopBtn');

        let activeRunToken = 0;
        let isLoopActive = false;
        let userCollapsedManually = false;
        let lastDetectedKey = '';
        let activeCancelers = new Set();
        const boundFrames = new WeakSet();

        // 面板标题栏支持拖动，避免遮挡教务页面按钮或表格列
        (function initDrag() {
            let dragging = false;
            let offsetX = 0;
            let offsetY = 0;

            headerEl.addEventListener('mousedown', function(e) {
                if (e.button !== 0 || (e.target && e.target.closest && e.target.closest('button'))) {
                    return;
                }
                const rect = host.getBoundingClientRect();
                dragging = true;
                offsetX = e.clientX - rect.left;
                offsetY = e.clientY - rect.top;
                host.style.right = 'auto';
                host.style.bottom = 'auto';
                host.style.left = rect.left + 'px';
                host.style.top = rect.top + 'px';
                e.preventDefault();
            });

            window.addEventListener('mousemove', function(e) {
                if (!dragging) {
                    return;
                }
                const rect = host.getBoundingClientRect();
                const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
                const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
                const nextLeft = Math.min(maxLeft, Math.max(8, e.clientX - offsetX));
                const nextTop = Math.min(maxTop, Math.max(8, e.clientY - offsetY));
                host.style.left = nextLeft + 'px';
                host.style.top = nextTop + 'px';
            });

            window.addEventListener('mouseup', function() {
                dragging = false;
            });
        })();

        function setCollapsed(collapsed) {
            root.classList.toggle('is-collapsed', Boolean(collapsed));
        }

        miniPill.onclick = function() {
            userCollapsedManually = false;
            setCollapsed(false);
            refreshIdleDetection(false);
        };

        collapseBtn.onclick = function() {
            userCollapsedManually = true;
            setCollapsed(true);
        };

        function saveState(state) {
            try {
                localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(state));
            } catch (e) {}
            syncControls(Boolean(state && state.running), Boolean(getEvalContext()));
        }

        function clearState() {
            try {
                localStorage.removeItem(CONFIG.STORAGE_KEY);
            } catch (e) {}
            syncControls(false, Boolean(getEvalContext()));
        }

        function cancelAllPendingWaits() {
            for (const cancel of Array.from(activeCancelers)) {
                try {
                    cancel();
                } catch (e) {}
            }
            activeCancelers.clear();
            hideCountdown();
        }

        function syncControls(running, pageReady) {
            btnStart.disabled = running || !pageReady;
            btnStop.disabled = !running;
            skipFilledInput.disabled = running;
        }

        function setProgressBar(done, total) {
            if (!total || total <= 0) {
                progressTrack.classList.add('is-hidden');
                progressFill.style.width = '0%';
                return;
            }
            const pct = Math.min(100, Math.max(0, Math.round((done / total) * 100)));
            progressTrack.classList.remove('is-hidden');
            progressFill.style.width = pct + '%';
        }

        function updateStatus(status, progress, mode, serverAlert) {
            statusText.textContent = status;
            progressText.textContent = progress || '';

            if (serverAlert) {
                alertText.textContent = '教务提示：' + serverAlert;
                alertText.classList.remove('is-hidden');
                alertText.classList.toggle('is-success', mode === 'success' && serverAlert.indexOf('成功') !== -1);
            } else {
                alertText.textContent = '';
                alertText.classList.add('is-hidden');
                alertText.classList.remove('is-success');
            }

            progressFill.classList.toggle('is-success', mode === 'success');

            pillDot.className = 'pill-dot';
            if (mode === 'running') {
                runBadge.className = 'badge badge-running';
                runBadge.textContent = '进行中';
                pillDot.classList.add('is-running');
            } else if (mode === 'success') {
                runBadge.className = 'badge badge-success';
                runBadge.textContent = '完成';
                pillDot.classList.add('is-ready');
            } else if (mode === 'warning') {
                runBadge.className = 'badge badge-warning';
                runBadge.textContent = '暂停';
            } else if (mode === 'error') {
                runBadge.className = 'badge badge-error';
                runBadge.textContent = '异常';
                pillDot.classList.add('is-error');
            } else {
                runBadge.className = 'badge badge-idle';
                runBadge.textContent = '待命';
                if (getEvalContext()) {
                    pillDot.classList.add('is-ready');
                }
            }
        }

        function showCountdown(seconds, action) {
            countdownDiv.classList.remove('is-hidden');
            countdownDiv.textContent = action + ' · ' + seconds + ' 秒';
        }

        function hideCountdown() {
            countdownDiv.classList.add('is-hidden');
        }

        function sleepCancellable(ms, action, runToken) {
            const extra = ms > 0 ? Math.floor(Math.random() * CONFIG.RANDOM_EXTRA_DELAY) : 0;
            const totalMs = Math.max(0, ms + extra);
            if (totalMs === 0) {
                return Promise.resolve(runToken === activeRunToken);
            }

            return new Promise(function(resolve) {
                let done = false;
                let remaining = Math.ceil(totalMs / 1000);

                if (action) {
                    showCountdown(remaining, action);
                }

                const interval = setInterval(function() {
                    if (done || runToken !== activeRunToken) {
                        finish(false);
                        return;
                    }
                    remaining--;
                    if (remaining > 0 && action) {
                        showCountdown(remaining, action);
                    }
                }, 1000);

                const timer = setTimeout(function() {
                    finish(runToken === activeRunToken);
                }, totalMs);

                function finish(completed) {
                    if (done) {
                        return;
                    }
                    done = true;
                    clearInterval(interval);
                    clearTimeout(timer);
                    activeCancelers.delete(cancelFn);
                    hideCountdown();
                    resolve(completed);
                }

                function cancelFn() {
                    finish(false);
                }

                activeCancelers.add(cancelFn);
            });
        }

        // -------------------------------------------------------------------
        // 文本与选项分类（与纯协议模块 automation/fafu_eval/client.py 对齐）
        // -------------------------------------------------------------------
        function normalizeText(text) {
            return String(text || '')
                .replace(/[\s\u00A0\u3000]+/g, '')
                .replace(/[：:（）()【】\[\]'"“”‘’]/g, '')
                .trim()
                .toUpperCase();
        }

        function isPlaceholderOption(text) {
            const norm = normalizeText(text);
            return !norm || norm.indexOf('请选择') !== -1 || norm === '--' || norm === '---';
        }

        function classifyOption(text) {
            const norm = normalizeText(text);
            if (!norm || isPlaceholderOption(norm)) {
                return null;
            }

            if (
                norm === 'A' ||
                norm === '优' ||
                norm === '优秀' ||
                norm.indexOf('优秀') !== -1 ||
                norm === '非常满意' ||
                norm.indexOf('非常满意') !== -1 ||
                norm === '很满意'
            ) {
                return 'excellent';
            }

            if (
                norm === 'B' ||
                norm === '良' ||
                norm === '良好' ||
                norm.indexOf('良好') !== -1 ||
                norm === '较好' ||
                norm.indexOf('较好') !== -1
            ) {
                return 'good';
            }

            if (
                norm === '满意' ||
                (norm.indexOf('满意') !== -1 && norm.indexOf('非常') === -1 && norm.indexOf('不') === -1)
            ) {
                return 'good';
            }

            return null;
        }

        function getAllDocuments() {
            const docs = [];
            const seenWindows = new Set();

            function visit(win) {
                if (!win || seenWindows.has(win)) {
                    return;
                }
                seenWindows.add(win);

                try {
                    if (win.document) {
                        docs.push(win.document);
                    }
                } catch (e) {}

                try {
                    for (let i = 0; i < win.frames.length; i++) {
                        visit(win.frames[i]);
                    }
                } catch (e) {}
            }

            visit(window);
            return docs;
        }

        function isElementHidden(el) {
            if (!el) {
                return true;
            }
            if (el.hidden) {
                return true;
            }
            const inlineStyle = String(el.getAttribute ? (el.getAttribute('style') || '') : '');
            if (/display\s*:\s*none/i.test(inlineStyle) || /visibility\s*:\s*hidden/i.test(inlineStyle)) {
                return true;
            }
            try {
                const win = (el.ownerDocument && el.ownerDocument.defaultView) || window;
                const style = win.getComputedStyle(el);
                if (style && (style.display === 'none' || style.visibility === 'hidden')) {
                    return true;
                }
            } catch (e) {}
            return false;
        }

        function isVisibleSelect(sel) {
            if (!sel || !sel.options || sel.options.length === 0 || sel.disabled) {
                return false;
            }
            let cur = sel;
            let depth = 0;
            while (cur && depth < 5) {
                if (isElementHidden(cur)) {
                    return false;
                }
                const tag = String(cur.tagName || '').toLowerCase();
                if (tag === 'table' || tag === 'form' || tag === 'body') {
                    break;
                }
                cur = cur.parentElement;
                depth++;
            }
            return true;
        }

        function getTableContext(sel) {
            const cell = sel.closest ? sel.closest('td, th') : null;
            const row = cell && cell.closest ? cell.closest('tr') : null;
            const table = row && row.closest ? row.closest('table') : null;
            const tableId = table ? (table.id || table.getAttribute('name') || 'table') : 'table';

            let colIdx = null;
            if (cell && row && row.cells) {
                for (let i = 0; i < row.cells.length; i++) {
                    if (row.cells[i] === cell) {
                        colIdx = i;
                        break;
                    }
                }
            }

            let headerLabel = '';
            if (table && colIdx !== null && table.rows && table.rows.length > 0) {
                try {
                    const headerCells = table.rows[0].cells;
                    if (headerCells && colIdx < headerCells.length) {
                        const raw = String(headerCells[colIdx].innerText || headerCells[colIdx].textContent || '').trim();
                        if (raw && raw.indexOf('评价') === -1) {
                            headerLabel = raw;
                        }
                    }
                } catch (e) {}
            }

            return {
                tableId: tableId,
                colIdx: colIdx,
                headerLabel: headerLabel,
                cell: cell,
            };
        }

        function findLinkedTxtInput(sel, cell) {
            const doc = sel.ownerDocument || document;
            const id = String(sel.id || '');
            const name = String(sel.name || '');

            // 1. 优先精确按 JS<n> -> txtjs<n> 命名对应查找，避免误改无关隐藏域
            const idMatch = id.match(/^(.*?)(?:_)?JS(\d+)$/i);
            if (idMatch) {
                const candidate = doc.getElementById(idMatch[1] + '_txtjs' + idMatch[2]) ||
                    doc.getElementById(idMatch[1] + 'txtjs' + idMatch[2]);
                if (candidate) {
                    return candidate;
                }
            }

            const nameMatch = name.match(/^(.*?)(?:[:$_])JS(\d+)$/i);
            if (nameMatch) {
                const sep = name.indexOf('$') !== -1 ? '$' : ':';
                const targetName = nameMatch[1] + sep + 'txtjs' + nameMatch[2];
                const byName = doc.getElementsByName(targetName);
                if (byName && byName.length > 0) {
                    return byName[0];
                }
            }

            // 2. 兜底：同单元格内仅匹配名称/ID 含 txtjs 的输入框
            if (cell) {
                const inputs = cell.querySelectorAll('input');
                for (let i = 0; i < inputs.length; i++) {
                    const inp = inputs[i];
                    const sig = (String(inp.id || '') + ' ' + String(inp.name || '')).toLowerCase();
                    if (sig.indexOf('txtjs') !== -1) {
                        return inp;
                    }
                }
            }

            return null;
        }

        function analyzeSelect(sel) {
            const options = sel.options;
            let excellentIdx = -1;
            let goodIdx = -1;

            for (let j = 0; j < options.length; j++) {
                const text = options[j].text || options[j].value || '';
                const type = classifyOption(text);
                if (type === 'excellent' && excellentIdx === -1) {
                    excellentIdx = j;
                }
                if (type === 'good' && goodIdx === -1) {
                    goodIdx = j;
                }
            }

            if (excellentIdx === -1 && goodIdx === -1) {
                return null;
            }

            if (excellentIdx === -1 && goodIdx !== -1) {
                for (let j = 0; j < options.length; j++) {
                    if (j !== goodIdx && !isPlaceholderOption(options[j].text || options[j].value || '')) {
                        excellentIdx = j;
                        break;
                    }
                }
            }

            if (goodIdx === -1 && excellentIdx !== -1) {
                for (let j = excellentIdx + 1; j < options.length; j++) {
                    if (!isPlaceholderOption(options[j].text || options[j].value || '')) {
                        goodIdx = j;
                        break;
                    }
                }
            }

            if (excellentIdx === -1) {
                return null;
            }

            const ctx = getTableContext(sel);
            const rawId = String(sel.id || '') + '_' + String(sel.name || '');
            const jsMatch = rawId.match(/(?:^|[_:$-])(JS\d+)(?:$|[_:$-])/i) || rawId.match(/(JS\d+)/i);
            let groupKey;
            let groupLabel;

            if (jsMatch) {
                const jsTag = jsMatch[1].toUpperCase();
                groupKey = ctx.tableId + ':' + jsTag;
                groupLabel = ctx.headerLabel || jsTag;
            } else if (ctx.colIdx !== null) {
                groupKey = ctx.tableId + ':col:' + ctx.colIdx;
                groupLabel = ctx.headerLabel || ('第' + (ctx.colIdx + 1) + '列');
            } else {
                groupKey = ctx.tableId + ':default';
                groupLabel = ctx.headerLabel || '评分项';
            }

            const linkedTxt = findLinkedTxtInput(sel, ctx.cell);
            const onchangeAttr = String(sel.getAttribute('onchange') || '').toLowerCase();
            const hasSpanInCell = Boolean(ctx.cell && ctx.cell.querySelector('span'));
            const needsTxtSync = Boolean(
                linkedTxt && (
                    hasSpanInCell ||
                    !isElementHidden(linkedTxt) ||
                    onchangeAttr.indexOf('txtjs') !== -1
                )
            );

            return {
                sel: sel,
                excellentIdx: excellentIdx,
                goodIdx: goodIdx,
                groupKey: groupKey,
                groupLabel: groupLabel,
                linkedTxt: linkedTxt,
                needsTxtSync: needsTxtSync,
            };
        }

        function extractDocAlerts(doc) {
            const alerts = [];
            const seen = new Set();

            function isBlacklisted(msg) {
                for (const phrase of STATIC_ALERT_BLACKLIST) {
                    if (msg.indexOf(phrase) !== -1) {
                        return true;
                    }
                }
                return false;
            }

            function pushAlert(text) {
                const cleaned = String(text || '')
                    .replace(/\\n/g, '\n')
                    .replace(/\\r/g, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                if (!cleaned || isBlacklisted(cleaned) || seen.has(cleaned)) {
                    return;
                }
                seen.add(cleaned);
                alerts.push(cleaned);
            }

            // 1. 若 document-start 钩子已安装，直接读取实际触发的运行时弹窗，避免误报静态函数里的 alert
            let hookInstalled = false;
            try {
                const win = doc && doc.defaultView;
                if (win && win.__zfpjAlertHookInstalled) {
                    hookInstalled = true;
                    if (Array.isArray(win.__zfpjCapturedAlerts)) {
                        for (const msg of win.__zfpjCapturedAlerts) {
                            pushAlert(msg);
                        }
                    }
                }
            } catch (e) {}

            if (hookInstalled) {
                return alerts;
            }

            // 2. 兜底扫描回发文档中的顶层 <script>alert('...')</script>（忽略静态函数定义块）
            try {
                const scripts = doc.getElementsByTagName('script');
                const re = /alert\s*\(\s*(['"])([\s\S]*?)\1\s*\)/gi;
                for (let i = 0; i < scripts.length; i++) {
                    const text = scripts[i].textContent || '';
                    if (!text || text.toLowerCase().indexOf('alert') === -1) {
                        continue;
                    }
                    if (/\bfunction\b/.test(text)) {
                        continue;
                    }
                    re.lastIndex = 0;
                    let m;
                    while ((m = re.exec(text)) !== null) {
                        pushAlert(m[2]);
                    }
                }
            } catch (e) {}

            return alerts;
        }

        function isSessionExpiredDoc(doc) {
            if (!doc) {
                return false;
            }
            try {
                const href = String((doc.location && doc.location.href) || '').toLowerCase();
                if (href.indexOf('default2.aspx') !== -1 || href.indexOf('zdy.htm') !== -1) {
                    return true;
                }
                const title = String(doc.title || '');
                if (title.indexOf('请登录') !== -1 || title.indexOf('Object moved') !== -1) {
                    return true;
                }
                const bodyText = doc.body ? String(doc.body.innerText || doc.body.textContent || '') : '';
                if (bodyText.indexOf('防盗链') !== -1 || bodyText.indexOf('非法访问') !== -1) {
                    return true;
                }
            } catch (e) {}
            return false;
        }

        function findCourseDropdown() {
            const docs = getAllDocuments();
            let best = null;

            for (const doc of docs) {
                try {
                    const selects = doc.getElementsByTagName('select');
                    for (let i = 0; i < selects.length; i++) {
                        const sel = selects[i];
                        const id = String(sel.id || '').toLowerCase();
                        const name = String(sel.name || '').toLowerCase();
                        const onchange = String(sel.getAttribute('onchange') || '').toLowerCase();

                        let score = 0;
                        if (id === 'pjkc' || name === 'pjkc') score += 100;
                        if (id.indexOf('pjkc') !== -1 || name.indexOf('pjkc') !== -1) score += 40;
                        if (onchange.indexOf('__dopostback') !== -1) score += 10;
                        if (sel.options && sel.options.length > 0) score += 2;

                        if (!best || score > best.score) {
                            best = { dropdown: sel, doc: doc, score: score };
                        }
                    }
                } catch (e) {}
            }

            return best && best.score >= 40 ? best : null;
        }

        function findScopedButton(scope, exactId, labelPattern) {
            if (!scope) {
                return null;
            }
            try {
                const exact = scope.querySelector('#' + exactId);
                if (exact) {
                    return exact;
                }
                const buttons = scope.querySelectorAll('input[type="submit"], input[type="button"], button');
                for (let i = 0; i < buttons.length; i++) {
                    const btn = buttons[i];
                    const text = String(btn.value || btn.innerText || btn.textContent || '').trim();
                    if (labelPattern.test(text)) {
                        return btn;
                    }
                }
            } catch (e) {}
            return null;
        }

        function getEvalContext() {
            const courseResult = findCourseDropdown();
            if (!courseResult) {
                return null;
            }

            const doc = courseResult.doc;
            const win = doc.defaultView || window;
            const dropdown = courseResult.dropdown;
            const form = dropdown.form || doc.getElementById('Form1') || doc.querySelector('form') || doc;

            let frameEl = null;
            try {
                frameEl = win !== window ? win.frameElement : null;
            } catch (e) {}

            const courses = [];
            for (let i = 0; i < dropdown.options.length; i++) {
                const opt = dropdown.options[i];
                const val = opt.value != null ? String(opt.value) : String(opt.text || '');
                const name = String(opt.text || val).trim();
                courses.push({
                    index: i,
                    value: val,
                    name: name,
                    selected: i === dropdown.selectedIndex,
                });
            }

            if (courses.length === 0) {
                return null;
            }

            const curIdx = dropdown.selectedIndex >= 0 && dropdown.selectedIndex < courses.length
                ? dropdown.selectedIndex
                : 0;
            const currentCourse = courses[curIdx];

            const selects = [];
            const seen = new Set();
            const rawSelects = form.getElementsByTagName('select');
            for (let i = 0; i < rawSelects.length; i++) {
                const sel = rawSelects[i];
                if (sel === dropdown) continue;
                if (!isVisibleSelect(sel)) continue;
                if (seen.has(sel)) continue;
                const analyzed = analyzeSelect(sel);
                if (analyzed) {
                    seen.add(sel);
                    selects.push(analyzed);
                }
            }

            const saveButton = findScopedButton(form, 'Button1', /保\s*存/);
            const submitButton = findScopedButton(form, 'Button2', /提\s*交/);

            let textbox1Delay = 0;
            try {
                const tb1 = form.querySelector('input[name="TextBox1"], #TextBox1');
                if (tb1 && tb1.value != null) {
                    const parsed = parseInt(String(tb1.value).trim(), 10);
                    if (!isNaN(parsed) && parsed > 0) {
                        textbox1Delay = parsed;
                    }
                }
            } catch (e) {}

            let viewState = '';
            try {
                const vs = form.querySelector('input[name="__VIEWSTATE"]');
                viewState = vs ? String(vs.value || '') : '';
            } catch (e) {}

            return {
                doc: doc,
                win: win,
                frameEl: frameEl,
                form: form,
                dropdown: dropdown,
                courses: courses,
                currentCourse: currentCourse,
                selects: selects,
                saveButton: saveButton,
                submitButton: submitButton,
                textbox1Delay: textbox1Delay,
                viewState: viewState,
                alerts: extractDocAlerts(doc),
            };
        }

        function isCourseAlreadyFilled(selects) {
            if (!selects || selects.length === 0) {
                return false;
            }
            for (const item of selects) {
                const sel = item.sel;
                const opt = sel.options[sel.selectedIndex];
                const text = opt ? (opt.text || opt.value || '') : '';
                if (isPlaceholderOption(text)) {
                    return false;
                }
            }
            return true;
        }

        function isRejectionAlert(alerts) {
            if (!alerts || alerts.length === 0) {
                return '';
            }
            const joined = alerts.join(' | ');
            if (joined.indexOf('成功') !== -1) {
                return '';
            }
            for (const kw of REJECT_KEYWORDS) {
                if (joined.indexOf(kw) !== -1) {
                    return joined;
                }
            }
            return '';
        }

        function applySelectChoice(item, optionIdx) {
            const sel = item.sel;
            const option = sel.options[optionIdx];
            if (!option) {
                return false;
            }

            try {
                sel.value = option.value;
            } catch (e) {}
            try {
                sel.selectedIndex = optionIdx;
            } catch (e) {}
            try {
                option.selected = true;
            } catch (e) {}

            if (item.linkedTxt && item.needsTxtSync) {
                const optionText = String(option.text || option.value || '').trim();
                const hiddenValue = optionText + '@' + optionIdx;
                try {
                    item.linkedTxt.value = hiddenValue;
                    item.linkedTxt.setAttribute('value', hiddenValue);
                    item.linkedTxt.dispatchEvent(new Event('input', { bubbles: true }));
                    item.linkedTxt.dispatchEvent(new Event('change', { bubbles: true }));
                } catch (e) {}
            }

            // 仅派发一次标准事件，不额外重复手动调用 sel.onchange()
            try {
                sel.dispatchEvent(new Event('input', { bubbles: true }));
            } catch (e) {}
            try {
                sel.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (e) {}
            try {
                sel.dispatchEvent(new Event('blur', { bubbles: true }));
            } catch (e) {}

            return true;
        }

        function fillEvaluationRandomGood(ctx) {
            const items = ctx.selects;
            if (!items || items.length === 0) {
                return { success: false, count: 0, groupCount: 0, goodPositions: [] };
            }

            const groups = new Map();
            items.forEach(function(item) {
                const key = item.groupKey || 'default';
                if (!groups.has(key)) {
                    groups.set(key, []);
                }
                groups.get(key).push(item);
            });

            const goodTargets = new Set();
            groups.forEach(function(groupItems) {
                const goodEligible = groupItems.filter(function(item) {
                    return item.goodIdx !== -1;
                });
                if (goodEligible.length > 0) {
                    const chosen = goodEligible[Math.floor(Math.random() * goodEligible.length)];
                    goodTargets.add(chosen);
                }
            });

            let filledCount = 0;
            const goodPositions = [];

            for (const item of items) {
                const isGood = goodTargets.has(item) && item.goodIdx !== -1;
                const targetIdx = isGood ? item.goodIdx : item.excellentIdx;
                if (applySelectChoice(item, targetIdx)) {
                    filledCount++;
                    if (isGood) {
                        const groupList = groups.get(item.groupKey || 'default') || [];
                        goodPositions.push({
                            groupLabel: item.groupLabel || item.groupKey || '评分项',
                            index: groupList.indexOf(item) + 1,
                        });
                    }
                }
            }

            console.log('[评教助手] 已填写 ' + filledCount + ' 项，每组随机良好：', goodPositions);
            return {
                success: filledCount > 0,
                count: filledCount,
                groupCount: groups.size,
                goodPositions: goodPositions,
            };
        }

        function buildGoodSummary(fillResult) {
            if (!fillResult || !fillResult.goodPositions || fillResult.goodPositions.length === 0) {
                return '未识别到“良好”选项，已尽量按“优秀”填写';
            }
            if (fillResult.groupCount > 1) {
                return fillResult.goodPositions.map(function(pos) {
                    return pos.groupLabel + '：第 ' + pos.index + ' 项良好';
                }).join('\n');
            }
            return '随机第 ' + fillResult.goodPositions[0].index + ' 项良好，其余优秀';
        }

        // 单次干净触发切课 PostBack，绝不叠加 onchange + __doPostBack 双重提交
        function triggerCourseSwitch(ctx, targetValue) {
            const dropdown = ctx.dropdown;
            let targetIdx = -1;
            for (let i = 0; i < dropdown.options.length; i++) {
                const opt = dropdown.options[i];
                const val = opt.value != null ? String(opt.value) : String(opt.text || '');
                if (val === targetValue) {
                    targetIdx = i;
                    break;
                }
            }
            if (targetIdx === -1) {
                return false;
            }

            const option = dropdown.options[targetIdx];
            try {
                dropdown.value = option.value;
            } catch (e) {}
            try {
                dropdown.selectedIndex = targetIdx;
            } catch (e) {}
            try {
                option.selected = true;
            } catch (e) {}

            try {
                if (ctx.win && typeof ctx.win.__doPostBack === 'function') {
                    const onchangeAttr = String(dropdown.getAttribute('onchange') || '');
                    const pbMatch = onchangeAttr.match(/__doPostBack\s*\(\s*\\?['"]([^'"\\]+)\\?['"]\s*,\s*\\?['"]([^'"\\]*)\\?['"]\s*\)/i);
                    const targetName = pbMatch ? pbMatch[1] : (dropdown.name || dropdown.id || 'pjkc');
                    const targetArg = pbMatch ? pbMatch[2] : '';
                    ctx.win.__doPostBack(targetName, targetArg);
                    return true;
                }
            } catch (e) {}

            try {
                dropdown.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
            } catch (e) {
                return false;
            }
        }

        // -------------------------------------------------------------------
        // 真实回发等待器：严格等待新文档加载完成，彻底杜绝旧 DOM 竞态
        // -------------------------------------------------------------------
        function waitForPostbackReload(opts) {
            const frameEl = opts.frameEl;
            const prevDoc = opts.prevDoc;
            const prevViewState = opts.prevViewState;
            const expectedCourseValue = opts.expectedCourseValue || '';
            const runToken = opts.runToken;
            const maxWait = opts.maxWait || CONFIG.MAX_WAIT_TIME;
            const triggerAction = opts.triggerAction;

            return new Promise(function(resolve) {
                let finished = false;
                let frameLoaded = false;
                let syncClientAlerts = [];
                const startTime = Date.now();

                function finish(result) {
                    if (finished) {
                        return;
                    }
                    finished = true;
                    clearInterval(pollTimer);
                    if (frameEl) {
                        try {
                            frameEl.removeEventListener('load', onFrameLoad);
                        } catch (e) {}
                    }
                    activeCancelers.delete(cancelFn);
                    resolve(result);
                }

                function cancelFn() {
                    finish({ status: 'cancelled' });
                }

                function onFrameLoad() {
                    frameLoaded = true;
                    checkReady();
                }

                function checkReady() {
                    if (finished) {
                        return;
                    }
                    if (runToken !== activeRunToken) {
                        finish({ status: 'cancelled' });
                        return;
                    }

                    // 如果同步触发了前端校验拦截弹窗且未发生页面重载，及时报错退出
                    if (syncClientAlerts.length > 0 && !frameLoaded && (Date.now() - startTime > 1200)) {
                        const freshCtx = getEvalContext();
                        if (!freshCtx || freshCtx.doc === prevDoc) {
                            finish({ status: 'client_alert', alerts: syncClientAlerts });
                            return;
                        }
                    }

                    // 检查 iframe 是否跳到了登录/防盗链页
                    if (frameEl) {
                        try {
                            const curDoc = frameEl.contentDocument;
                            if (curDoc && curDoc !== prevDoc && isSessionExpiredDoc(curDoc)) {
                                finish({ status: 'expired' });
                                return;
                            }
                        } catch (e) {}
                    }

                    const ctx = getEvalContext();
                    const docChanged = Boolean(ctx && ctx.doc !== prevDoc);
                    const viewStateChanged = Boolean(ctx && prevViewState && ctx.viewState && ctx.viewState !== prevViewState);
                    const courseMatched = Boolean(
                        expectedCourseValue &&
                        ctx &&
                        ctx.currentCourse &&
                        ctx.currentCourse.value === expectedCourseValue &&
                        (docChanged || frameLoaded || viewStateChanged)
                    );

                    const reloaded = frameEl
                        ? (frameLoaded || docChanged || viewStateChanged || courseMatched)
                        : (docChanged || viewStateChanged || courseMatched);

                    if (reloaded && ctx) {
                        const readyState = String(ctx.doc.readyState || 'complete');
                        if (readyState === 'complete') {
                            finish({ status: 'reloaded', ctx: ctx });
                            return;
                        }
                    }

                    // iframe 已触发 load 但不再包含评教表单（例如提示页/报错页）
                    if (frameEl && frameLoaded && !ctx && (Date.now() - startTime > 1500)) {
                        let alerts = [];
                        try {
                            if (frameEl.contentDocument) {
                                alerts = extractDocAlerts(frameEl.contentDocument);
                            }
                        } catch (e) {}
                        finish({ status: 'lost_eval', alerts: alerts });
                        return;
                    }

                    if (Date.now() - startTime >= maxWait) {
                        finish({ status: 'timeout', alerts: syncClientAlerts });
                    }
                }

                activeCancelers.add(cancelFn);

                if (frameEl) {
                    try {
                        frameEl.addEventListener('load', onFrameLoad);
                    } catch (e) {}
                }

                const pollTimer = setInterval(checkReady, CONFIG.CHECK_INTERVAL);

                // 同步临时钩住 prevDoc 所在窗口的 alert，捕获前端 onsubmit/onclick 校验拦截
                const prevWin = prevDoc && prevDoc.defaultView;
                const prevAlert = prevWin && typeof prevWin.alert === 'function' ? prevWin.alert : null;
                if (prevWin && prevAlert) {
                    try {
                        prevWin.alert = function(msg) {
                            const text = String(msg == null ? '' : msg).trim();
                            if (text) {
                                syncClientAlerts.push(text);
                            }
                        };
                    } catch (e) {}
                }

                let actionOk = false;
                try {
                    actionOk = Boolean(triggerAction());
                } catch (e) {
                    actionOk = false;
                } finally {
                    if (prevWin && prevAlert) {
                        try {
                            prevWin.alert = prevAlert;
                        } catch (e) {}
                    }
                }

                if (!actionOk) {
                    finish({ status: 'trigger_failed', alerts: syncClientAlerts });
                    return;
                }

                checkReady();
            });
        }

        function waitForButtonEnabled(ctx, runToken, maxWait) {
            const btn = ctx.saveButton;
            if (!btn) {
                return Promise.resolve(false);
            }
            if (!btn.disabled) {
                return Promise.resolve(true);
            }
            return new Promise(function(resolve) {
                let done = false;
                const startTime = Date.now();
                const timer = setInterval(function() {
                    if (done) return;
                    if (runToken !== activeRunToken) {
                        finish(false);
                        return;
                    }
                    const latest = getEvalContext();
                    if (!latest || !latest.saveButton) {
                        finish(false);
                        return;
                    }
                    if (!latest.saveButton.disabled) {
                        finish(true);
                        return;
                    }
                    if (Date.now() - startTime >= maxWait) {
                        finish(false);
                    }
                }, CONFIG.CHECK_INTERVAL);

                function finish(ok) {
                    if (done) return;
                    done = true;
                    clearInterval(timer);
                    activeCancelers.delete(cancelFn);
                    resolve(ok);
                }

                function cancelFn() {
                    finish(false);
                }

                activeCancelers.add(cancelFn);
            });
        }

        function getNextPendingCourse(state) {
            const doneSet = new Set(state.completedValues || []);
            const skipSet = new Set(state.skippedValues || []);
            for (const item of state.queue || []) {
                if (!doneSet.has(item.value) && !skipSet.has(item.value)) {
                    return item;
                }
            }
            return null;
        }

        function getDoneCount(state) {
            return (state.completedValues ? state.completedValues.length : 0) +
                (state.skippedValues ? state.skippedValues.length : 0);
        }

        function computeContextKey(ctx) {
            if (!ctx) {
                return '__none__';
            }
            const submitUnlocked = Boolean(ctx.submitButton && !ctx.submitButton.disabled);
            return ctx.currentCourse.value + '|' + ctx.courses.length + '|' + ctx.selects.length + '|' + submitUnlocked;
        }

        function finishCampaign(state, ctx) {
            clearState();
            isLoopActive = false;
            lastDetectedKey = computeContextKey(ctx || getEvalContext());

            const savedCount = state.completedValues ? state.completedValues.length : 0;
            const skippedCount = state.skippedValues ? state.skippedValues.length : 0;
            const totalQueued = state.queue ? state.queue.length : 0;
            const submitBtn = ctx && ctx.submitButton;
            const submitUnlocked = Boolean(submitBtn && !submitBtn.disabled);

            setProgressBar(totalQueued, totalQueued);

            let headline = '全部课程处理完成';
            let mode = 'success';
            const lines = ['已保存 ' + savedCount + ' 门' + (skippedCount ? '，跳过 ' + skippedCount + ' 门' : '') + '（共 ' + totalQueued + ' 门）'];

            if (submitUnlocked) {
                lines.push('最终“提交”按钮已解锁，请核对后手动点击提交。');
                try {
                    submitBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
                } catch (e) {}
            } else if (state.startIndex > 0) {
                headline = '已处理至最后一门';
                mode = 'warning';
                lines.push('最终“提交”尚未解锁，前面第 1~' + state.startIndex + ' 门可能还未保存。');
            } else {
                lines.push('请核对页面并确认“提交”按钮状态后手动提交。');
            }

            updateStatus(headline, lines.join('\n'), mode, ctx && ctx.alerts && ctx.alerts.length ? ctx.alerts.join(' | ') : '');
        }

        function abortWithError(title, detail, serverAlert) {
            activeRunToken++;
            cancelAllPendingWaits();
            clearState();
            isLoopActive = false;
            lastDetectedKey = computeContextKey(getEvalContext());
            updateStatus(title, detail, 'error', serverAlert || '');
        }

        function verifyPostSave(state, ctx) {
            const alerts = (ctx && ctx.alerts) || [];
            const rejected = isRejectionAlert(alerts);
            if (rejected) {
                abortWithError(
                    '保存被教务系统拒绝',
                    '停留在当前课程（' + (state.pendingSaveName || '') + '），请检查后重试。',
                    rejected
                );
                return false;
            }

            if (state.pendingSaveValue) {
                if (!state.completedValues.includes(state.pendingSaveValue)) {
                    state.completedValues.push(state.pendingSaveValue);
                }
            }
            state.pendingSaveValue = '';
            state.pendingSaveName = '';
            state.phase = 'process';
            state.lastUpdate = Date.now();
            setProgressBar(getDoneCount(state), state.queue.length);
            saveState(state);
            return true;
        }

        async function runAutoLoop(state, runToken) {
            if (isLoopActive) {
                return;
            }
            isLoopActive = true;
            setCollapsed(false);
            syncControls(true, true);
            setProgressBar(getDoneCount(state), state.queue.length);

            try {
                while (runToken === activeRunToken && state.running) {
                    let ctx = getEvalContext();
                    if (!ctx) {
                        updateStatus('等待评教页面加载...', '进度 ' + getDoneCount(state) + ' / ' + state.queue.length, 'running');
                        const ok = await new Promise(function(resolve) {
                            let done = false;
                            const start = Date.now();
                            const t = setInterval(function() {
                                if (done) return;
                                if (runToken !== activeRunToken) {
                                    finish(false);
                                    return;
                                }
                                if (getEvalContext()) {
                                    finish(true);
                                    return;
                                }
                                if (Date.now() - start >= CONFIG.MAX_WAIT_TIME) {
                                    finish(false);
                                }
                            }, CONFIG.CHECK_INTERVAL);
                            function finish(v) {
                                if (done) return;
                                done = true;
                                clearInterval(t);
                                activeCancelers.delete(cancelFn);
                                resolve(v);
                            }
                            function cancelFn() { finish(false); }
                            activeCancelers.add(cancelFn);
                        });
                        if (!ok || runToken !== activeRunToken) {
                            if (runToken === activeRunToken) {
                                abortWithError('评教页面加载超时', '请确认仍停留在教学质量评价页后重试。');
                            }
                            return;
                        }
                        ctx = getEvalContext();
                    }

                    // 1. 若是从“保存后重载”恢复（顶层直开 xsjxpj.aspx 刷新后会先走这里）
                    if (state.phase === 'after_save') {
                        if (!verifyPostSave(state, ctx)) {
                            return;
                        }
                        const nextAfterSave = getNextPendingCourse(state);
                        if (!nextAfterSave) {
                            finishCampaign(state, ctx);
                            return;
                        }
                        const waited = await sleepCancellable(CONFIG.DELAY_AFTER_SAVE, '保存完成，准备下一门', runToken);
                        if (!waited) return;
                        continue;
                    }

                    // 2. 若是从“切课后重载”恢复，确认目标课程确实已切到位
                    if (state.phase === 'after_switch') {
                        const alerts = ctx.alerts || [];
                        const rejected = isRejectionAlert(alerts);
                        if (rejected) {
                            abortWithError('切换课程被拒绝', '教务系统返回异常提示，已停止。', rejected);
                            return;
                        }
                        if (state.expectedCourseValue && ctx.currentCourse.value !== state.expectedCourseValue) {
                            abortWithError(
                                '切换课程未生效',
                                '期望进入：' + (state.expectedCourseName || state.expectedCourseValue) +
                                '\n实际停留：' + ctx.currentCourse.name
                            );
                            return;
                        }
                        state.phase = 'process';
                        state.expectedCourseValue = '';
                        state.expectedCourseName = '';
                        state.lastUpdate = Date.now();
                        saveState(state);
                    }

                    // 3. 决定下一门待处理课程
                    const target = getNextPendingCourse(state);
                    if (!target) {
                        finishCampaign(state, ctx);
                        return;
                    }

                    const stepNum = getDoneCount(state) + 1;
                    const totalNum = state.queue.length;
                    setProgressBar(getDoneCount(state), totalNum);

                    // 4. 若当前不在目标课程，执行一次干净切课（若保存后教务已自动切到下一门，这里直接跳过！）
                    if (ctx.currentCourse.value !== target.value) {
                        updateStatus(
                            '正在切换课程：' + target.name,
                            '第 ' + stepNum + ' / ' + totalNum + ' 门',
                            'running'
                        );

                        const waitedSwitch = await sleepCancellable(CONFIG.DELAY_BEFORE_SWITCH, '切换课程', runToken);
                        if (!waitedSwitch) return;

                        ctx = getEvalContext();
                        if (!ctx) {
                            abortWithError('评教页面已离开', '请回到评教页面后重新开始。');
                            return;
                        }

                        if (ctx.currentCourse.value !== target.value) {
                            state.phase = 'after_switch';
                            state.expectedCourseValue = target.value;
                            state.expectedCourseName = target.name;
                            state.lastUpdate = Date.now();
                            saveState(state);

                            const switchRes = await waitForPostbackReload({
                                frameEl: ctx.frameEl,
                                prevDoc: ctx.doc,
                                prevViewState: ctx.viewState,
                                expectedCourseValue: target.value,
                                runToken: runToken,
                                triggerAction: function() {
                                    return triggerCourseSwitch(ctx, target.value);
                                },
                            });

                            if (switchRes.status === 'cancelled' || runToken !== activeRunToken) {
                                return;
                            }
                            if (switchRes.status === 'expired') {
                                abortWithError('教务会话已失效', '请重新登录教务系统后再继续。');
                                return;
                            }
                            if (switchRes.status !== 'reloaded') {
                                abortWithError(
                                    '切换课程超时或失败',
                                    '未能切到：' + target.name,
                                    (switchRes.alerts || []).join(' | ')
                                );
                                return;
                            }

                            ctx = switchRes.ctx;
                            const swRejected = isRejectionAlert(ctx.alerts);
                            if (swRejected) {
                                abortWithError('切换课程被拒绝', target.name, swRejected);
                                return;
                            }
                            if (ctx.currentCourse.value !== target.value) {
                                abortWithError(
                                    '切换课程未生效',
                                    '期望：' + target.name + '\n当前：' + ctx.currentCourse.name
                                );
                                return;
                            }

                            state.phase = 'process';
                            state.expectedCourseValue = '';
                            state.expectedCourseName = '';
                            state.lastUpdate = Date.now();
                            saveState(state);
                        }
                    }

                    // 5. 处理当前课程：检查是否无评分项或需跳过已评
                    if (ctx.selects.length === 0) {
                        state.skippedValues.push(target.value);
                        state.lastUpdate = Date.now();
                        setProgressBar(getDoneCount(state), totalNum);
                        saveState(state);
                        updateStatus(
                            '已跳过无评分项课程',
                            '第 ' + stepNum + ' / ' + totalNum + ' 门 · ' + target.name,
                            'running'
                        );
                        continue;
                    }

                    if (state.skipFilled && isCourseAlreadyFilled(ctx.selects)) {
                        state.skippedValues.push(target.value);
                        state.lastUpdate = Date.now();
                        setProgressBar(getDoneCount(state), totalNum);
                        saveState(state);
                        updateStatus(
                            '已跳过已评课程：' + target.name,
                            '第 ' + stepNum + ' / ' + totalNum + ' 门（已有评分）',
                            'running'
                        );
                        const waitedSkip = await sleepCancellable(500, '准备下一门', runToken);
                        if (!waitedSkip) return;
                        continue;
                    }

                    // 6. 填写评分
                    updateStatus(
                        '正在填写：' + target.name,
                        '第 ' + stepNum + ' / ' + totalNum + ' 门（' + ctx.selects.length + ' 项）',
                        'running'
                    );

                    const waitedFill = await sleepCancellable(CONFIG.DELAY_BEFORE_FILL, '填写评分', runToken);
                    if (!waitedFill) return;

                    ctx = getEvalContext();
                    if (!ctx || ctx.currentCourse.value !== target.value) {
                        abortWithError('页面状态已变化', '当前课程与计划不一致，请重新开始。');
                        return;
                    }

                    const fillResult = fillEvaluationRandomGood(ctx);
                    if (!fillResult.success) {
                        abortWithError('未识别到评分项', '未能定位当前课程的评分下拉框。');
                        return;
                    }

                    const goodSummary = buildGoodSummary(fillResult);
                    updateStatus(
                        '准备保存：' + target.name,
                        '第 ' + stepNum + ' / ' + totalNum + ' 门 · 共 ' + fillResult.count + ' 项\n' + goodSummary,
                        'running'
                    );

                    // 7. 遵守服务端 TextBox1 最小停留秒数 & 检查保存按钮是否可用
                    const requiredDelayMs = Math.max(
                        CONFIG.DELAY_BEFORE_SAVE,
                        (ctx.textbox1Delay || 0) * 1000
                    );
                    const waitLabel = ctx.textbox1Delay * 1000 > CONFIG.DELAY_BEFORE_SAVE
                        ? '等待教务冷却'
                        : '准备保存';
                    const waitedSave = await sleepCancellable(requiredDelayMs, waitLabel, runToken);
                    if (!waitedSave) return;

                    ctx = getEvalContext();
                    if (!ctx || !ctx.saveButton) {
                        abortWithError('未找到保存按钮', '评分已填好，但未定位到 Button1 保存按钮。');
                        return;
                    }

                    if (ctx.saveButton.disabled) {
                        updateStatus('等待保存按钮解锁...', target.name, 'running');
                        const enabled = await waitForButtonEnabled(ctx, runToken, CONFIG.MAX_WAIT_TIME);
                        if (!enabled) {
                            if (runToken === activeRunToken) {
                                abortWithError('保存按钮处于禁用状态', '等待超时，请手动确认教务页状态。');
                            }
                            return;
                        }
                        ctx = getEvalContext();
                    }

                    // 8. 点击保存前先持久化 after_save 状态，兼容顶层刷新和 iframe 回发
                    state.phase = 'after_save';
                    state.pendingSaveValue = target.value;
                    state.pendingSaveName = target.name;
                    state.lastUpdate = Date.now();
                    saveState(state);

                    updateStatus(
                        '正在保存：' + target.name,
                        '第 ' + stepNum + ' / ' + totalNum + ' 门\n' + goodSummary,
                        'running'
                    );

                    const saveRes = await waitForPostbackReload({
                        frameEl: ctx.frameEl,
                        prevDoc: ctx.doc,
                        prevViewState: ctx.viewState,
                        runToken: runToken,
                        triggerAction: function() {
                            ctx.saveButton.click();
                            return true;
                        },
                    });

                    if (saveRes.status === 'cancelled' || runToken !== activeRunToken) {
                        return;
                    }
                    if (saveRes.status === 'expired') {
                        abortWithError('教务会话已失效', '保存时会话已过期，请重新登录后继续。');
                        return;
                    }
                    if (saveRes.status === 'client_alert') {
                        abortWithError(
                            '保存被前端校验拦截',
                            '停留在：' + target.name,
                            (saveRes.alerts || []).join(' | ')
                        );
                        return;
                    }
                    if (saveRes.status !== 'reloaded') {
                        abortWithError(
                            '保存回发超时或异常',
                            '未能确认保存结果：' + target.name,
                            (saveRes.alerts || []).join(' | ')
                        );
                        return;
                    }

                    // 9. 验证回发后的新文档结果
                    if (!verifyPostSave(state, saveRes.ctx)) {
                        return;
                    }

                    const nextPending = getNextPendingCourse(state);
                    if (!nextPending) {
                        finishCampaign(state, saveRes.ctx);
                        return;
                    }

                    const waitedAfterSave = await sleepCancellable(CONFIG.DELAY_AFTER_SAVE, '保存成功，继续下一门', runToken);
                    if (!waitedAfterSave) return;
                }
            } finally {
                isLoopActive = false;
            }
        }

        // -------------------------------------------------------------------
        // 按钮交互与实时页面检测（支持 xs_main.aspx 点击菜单动态载入 iframe）
        // -------------------------------------------------------------------
        btnStart.onclick = function() {
            if (isLoopActive) {
                return;
            }
            const ctx = getEvalContext();
            if (!ctx) {
                updateStatus('未检测到评教页面', '请先打开教学质量评价表单，再点击开始。', 'warning');
                syncControls(false, false);
                return;
            }

            const startIndex = ctx.currentCourse.index;
            const seenValues = new Set();
            const queue = [];
            for (let i = startIndex; i < ctx.courses.length; i++) {
                const c = ctx.courses[i];
                if (!c.value || seenValues.has(c.value)) {
                    continue;
                }
                seenValues.add(c.value);
                queue.push({ value: c.value, name: c.name });
            }

            if (queue.length === 0) {
                updateStatus('没有可处理的课程', '课程下拉框中没有有效选项。', 'warning');
                return;
            }

            activeRunToken++;
            const runToken = activeRunToken;
            const state = {
                running: true,
                startTime: Date.now(),
                lastUpdate: Date.now(),
                phase: 'process',
                startIndex: startIndex,
                queue: queue,
                completedValues: [],
                skippedValues: [],
                pendingSaveValue: '',
                pendingSaveName: '',
                expectedCourseValue: '',
                expectedCourseName: '',
                skipFilled: Boolean(skipFilledInput.checked),
            };

            saveState(state);
            setProgressBar(0, queue.length);
            updateStatus(
                '已开始自动评教',
                '待处理 ' + queue.length + ' 门（当前：' + ctx.currentCourse.name + '）',
                'running'
            );
            runAutoLoop(state, runToken);
        };

        btnStop.onclick = function() {
            activeRunToken++;
            cancelAllPendingWaits();
            clearState();
            isLoopActive = false;
            lastDetectedKey = computeContextKey(getEvalContext());
            updateStatus('已停止自动评教', '已保存的课程保留不变，剩余课程不再继续。', 'warning');
        };

        function bindFrameLoadListeners() {
            const frames = document.querySelectorAll('iframe, frame');
            for (let i = 0; i < frames.length; i++) {
                const fr = frames[i];
                if (boundFrames.has(fr)) {
                    continue;
                }
                boundFrames.add(fr);
                fr.addEventListener('load', function() {
                    if (!isLoopActive) {
                        setTimeout(function() {
                            refreshIdleDetection(false);
                        }, 150);
                    }
                });
            }
        }

        function refreshIdleDetection(forceUpdate) {
            bindFrameLoadListeners();
            if (isLoopActive) {
                return;
            }

            const ctx = getEvalContext();
            if (ctx) {
                const submitUnlocked = Boolean(ctx.submitButton && !ctx.submitButton.disabled);
                const key = computeContextKey(ctx);
                syncControls(false, true);

                if (forceUpdate || key !== lastDetectedKey) {
                    lastDetectedKey = key;
                    setProgressBar(0, 0);
                    const lines = [
                        '共 ' + ctx.courses.length + ' 门 · 当前第 ' + (ctx.currentCourse.index + 1) + ' 门',
                        ctx.currentCourse.name,
                    ];
                    if (submitUnlocked) {
                        lines.push('最终“提交”按钮当前已可点击');
                    }
                    updateStatus('已检测到评教页面', lines.join('\n'), 'idle');
                    if (!userCollapsedManually) {
                        setCollapsed(false);
                    }
                }
            } else {
                syncControls(false, false);
                if (forceUpdate || lastDetectedKey !== '__none__') {
                    lastDetectedKey = '__none__';
                    setProgressBar(0, 0);
                    updateStatus('暂未进入评教表单', '请在教务菜单中打开“教学质量评价”。', 'idle');
                    if (!userCollapsedManually) {
                        setCollapsed(true);
                    }
                }
            }
        }

        // 启动时检查是否有未完成任务需要跨刷新续跑（例如顶层直开 xsjxpj.aspx）
        const resumedState = loadRawState();
        if (resumedState && resumedState.running) {
            const elapsed = Date.now() - (resumedState.lastUpdate || 0);
            if (elapsed < CONFIG.RESUME_WINDOW_MS && Array.isArray(resumedState.queue) && resumedState.queue.length > 0) {
                skipFilledInput.checked = Boolean(resumedState.skipFilled);
                setCollapsed(false);
                activeRunToken++;
                const runToken = activeRunToken;
                setProgressBar(getDoneCount(resumedState), resumedState.queue.length);
                updateStatus(
                    '检测到未完成任务，继续中...',
                    '已完成 ' + getDoneCount(resumedState) + ' / ' + resumedState.queue.length + ' 门',
                    'running'
                );
                syncControls(true, true);
                setTimeout(function() {
                    runAutoLoop(resumedState, runToken);
                }, 400);
            } else {
                clearState();
                refreshIdleDetection(true);
            }
        } else {
            refreshIdleDetection(true);
        }

        // 持续监听主页 iframe 导航切换，避免进入评教页后面板卡死在“未检测到”
        setInterval(function() {
            if (!isLoopActive) {
                refreshIdleDetection(false);
            }
        }, CONFIG.IDLE_SCAN_INTERVAL);
    }
})();
