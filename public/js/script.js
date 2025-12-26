const socket = io({
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
    timeout: 10000
});

// DOM Elements
const urlInput = document.getElementById('url-input');
const pathInput = document.getElementById('path-input');
const pasteBtn = document.getElementById('paste-btn');
const downloadBtn = document.getElementById('download-btn');
const terminalWindow = document.getElementById('terminal-window');
const clearLogsBtn = document.getElementById('clear-logs');
const statusDot = document.getElementById('connection-status');
const statusText = document.getElementById('status-text');
const btnText = document.getElementById('btn-text');
const btnIcon = document.getElementById('btn-icon');
const btnPercentage = document.getElementById('btn-percentage');
const progressFill = document.getElementById('progress-fill');
const progressStatusText = document.getElementById('progress-status');
const subLangsInput = document.getElementById('sub-langs');

let isDownloading = false;

// Socket Connection Status
socket.on('connect', () => {
    statusDot.classList.remove('bg-red-500');
    statusDot.classList.add('bg-emerald-500');
    const ping = document.getElementById('connection-status-ping');
    if (ping) {
        ping.classList.remove('bg-red-400');
        ping.classList.add('bg-emerald-400');
    }
    statusText.textContent = 'LINK ESTABLISHED';
    addLog('量子链路已建立。通信加密已就绪。', 'success');
});

socket.on('disconnect', () => {
    statusDot.classList.remove('bg-emerald-500');
    statusDot.classList.add('bg-red-500');
    const ping = document.getElementById('connection-status-ping');
    if (ping) {
        ping.classList.remove('bg-emerald-400');
        ping.classList.add('bg-red-400');
    }
    statusText.textContent = 'LINK SEVERED';
    addLog('主链路已断开。正在尝试重新握手...', 'error');
});

// Download Event Handlers
downloadBtn.addEventListener('click', startDownload);
urlInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') startDownload();
});

// Paste Button
pasteBtn.addEventListener('click', async () => {
    try {
        const text = await navigator.clipboard.readText();
        urlInput.value = text;
        urlInput.focus();
    } catch (err) {
        addLog('无法读取剪贴板权限。', 'error');
    }
});

// Folder Button
const folderBtn = document.getElementById('folder-btn');

folderBtn.addEventListener('click', () => {
    socket.emit('select-folder');
});

socket.on('folder-selected', (path) => {
    pathInput.value = path;
    // Optional: Flash input to indicate change
    pathInput.classList.add('flash');
    setTimeout(() => pathInput.classList.remove('flash'), 500);
});

// Clear Logs
clearLogsBtn.addEventListener('click', () => {
    terminalWindow.innerHTML = '';
});

// Socket Events
socket.on('log', (data) => {
    addLog(data.message, data.type);

    // Parse progress from output (yt-dlp format: [download]  12.3% of 45.67MiB at ...)
    if (data.type === 'stdout' || data.type === 'stderr') {
        const msg = data.message;

        // 字幕异常检测
        if (msg.includes('video doesn\'t have subtitles') || msg.includes('Requested subtitles are not available')) {
            addLog('WARN', '该视频未检测到外挂字幕，将尝试通过自动生成字幕或跳过。');
        }

        const progressMatch = msg.match(/\[download\]\s+(\d+\.?\d*)%/);
        if (progressMatch) {
            const percent = progressMatch[1];
            updateProgress(percent);
        }
    }
});

socket.on('status', (status) => {
    if (status === 'completed' || status === 'error') {
        isDownloading = false;
        downloadBtn.disabled = false;

        // Reset Button UI
        progressFill.classList.add('hidden');
        btnPercentage.classList.add('hidden');
        progressStatusText.classList.add('hidden');
        btnIcon.classList.remove('hidden');
        btnText.textContent = '执行下载任务';
        downloadBtn.classList.remove('border-tech-accent');
        downloadBtn.classList.add('bg-slate-900');
    }
});

const formatSelect = document.getElementById('format-select');
const qualitySelect = document.getElementById('quality-select');
const qualityGroup = document.getElementById('quality-group');
const cookieSelect = document.getElementById('cookie-select');

// Auto-detect browser for Cookies
(function detectBrowser() {
    const ua = navigator.userAgent.toLowerCase();
    let browser = 'chrome'; // default fallback
    let name = 'Chrome';

    if (ua.includes('firefox')) {
        browser = 'firefox';
        name = 'Firefox';
    } else if (ua.includes('edg')) {
        browser = 'edge';
        name = 'Microsoft Edge';
    } else if (ua.includes('opr') || ua.includes('opera')) {
        browser = 'opera';
        name = 'Opera';
    } else if (ua.includes('safari') && !ua.includes('chrome')) {
        browser = 'safari';
        name = 'Safari';
    } else if (ua.includes('chrome')) {
        // Includes Brave, Vivaldi, etc. mostly
        browser = 'chrome';
        name = 'Google Chrome';
    }

    const option = document.createElement('option');
    option.value = browser;
    option.textContent = `使用当前浏览器 (${name})`;
    cookieSelect.appendChild(option);
})();

// Toggle quality options based on format
formatSelect.addEventListener('change', () => {
    if (formatSelect.value === 'audio') {
        qualitySelect.disabled = true;
        qualityGroup.classList.add('disabled');
    } else {
        qualitySelect.disabled = false;
        qualityGroup.classList.remove('disabled');
    }
});

// Functions
function startDownload() {
    const url = urlInput.value.trim();
    const downloadPath = pathInput.value.trim();
    const format = document.getElementById('format-select').value;
    const quality = qualitySelect.value;
    const cookies = cookieSelect.value;
    const subValue = subLangsInput.value;

    const subtitles = {
        enabled: subValue !== 'none',
        langs: subValue === 'none' ? '' : subValue
    };

    if (!url) {
        addLog('请输入视频链接。', 'error');
        urlInput.focus();
        return;
    }

    if (isDownloading) return;

    // UI Transition
    isDownloading = true;
    downloadBtn.disabled = true;

    // Morph to progress bar
    btnIcon.classList.add('hidden');
    btnText.textContent = '正在下载...';
    btnPercentage.classList.remove('hidden');
    btnPercentage.textContent = '0%';
    progressFill.classList.remove('hidden');
    progressFill.style.width = '0%';
    progressStatusText.classList.remove('hidden');
    progressStatusText.textContent = '数据链路初始化...';

    downloadBtn.classList.remove('bg-slate-900');
    downloadBtn.classList.add('border-tech-accent');

    // Clear terminal on new start
    terminalWindow.innerHTML = '';
    addLog('正在启动下载任务...', 'info');

    if (format === 'audio') {
        addLog('模式: 音频提取', 'info');
    } else {
        addLog(`模式: 视频 (画质: ${quality})`, 'info');
    }

    if (subtitles.enabled) {
        addLog(`字幕下载已启用 (语言: ${subtitles.langs})`, 'info');
    }

    if (cookies !== 'none') {
        addLog(`使用 Cookies 来源: ${cookies}`, 'info');
    }

    socket.emit('start-download', {
        url,
        path: downloadPath,
        format,
        quality,
        cookies,
        subtitles
    });
}

function updateProgress(percent) {
    const p = Math.round(percent);
    progressFill.style.width = `${percent}%`;
    btnPercentage.textContent = `${p}%`;

    if (percent > 0) {
        progressStatusText.textContent = percent < 100 ? '数据流传输中...' : '正在封包/合并输出...';
    }
}

function addLog(message, type = 'stdout') {
    const div = document.createElement('div');
    div.className = `flex gap-3 mb-1.5 animate-fade-in`;

    let label = '[INFO]';
    let labelColor = 'text-slate-500';
    let textColor = 'text-slate-300';

    if (type === 'success') {
        label = '[PASS]';
        labelColor = 'text-emerald-400';
        textColor = 'text-emerald-50';
    } else if (type === 'error') {
        label = '[FAIL]';
        labelColor = 'text-rose-400';
        textColor = 'text-rose-50';
    } else if (type === 'info') {
        label = '[SYS]';
        labelColor = 'text-tech-accent';
    } else if (type === 'stderr') {
        label = '[WARN]';
        labelColor = 'text-amber-400';
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = `${labelColor} font-bold min-w-[50px]`;
    labelSpan.textContent = label;

    const messageSpan = document.createElement('span');
    messageSpan.className = textColor;
    messageSpan.textContent = message;

    div.appendChild(labelSpan);
    div.appendChild(messageSpan);
    terminalWindow.appendChild(div);

    // Auto scroll to bottom
    terminalWindow.scrollTop = terminalWindow.scrollHeight;
}
