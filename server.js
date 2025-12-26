const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Setup explicit PATH for GUI apps (Finder doesn't load .zshrc/.bashrc)
const shellPath = process.env.SHELL || '/bin/bash';
// Common paths for Homebrew (Apple Silicon & Intel) and standard user installs
const commonPaths = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin'
];
// Prepend to existing PATH
process.env.PATH = `${commonPaths.join(':')}:${process.env.PATH || ''}`;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    },
    transports: ['websocket', 'polling']
});

const PORT = 3000;

// Serve static files from 'public' directory
app.use(express.static(path.join(__dirname, 'public')));

// Store active downloads to allow cancellation (optional feature)
const activeDownloads = new Map();

io.on('connection', (socket) => {
    console.log('A user connected');

    // Check for dependencies
    const checkDependency = (command, name, versionFlag = '--version') => {
        return new Promise((resolve) => {
            const proc = spawn(command, [versionFlag]);

            proc.on('error', (err) => {
                socket.emit('log', { type: 'error', message: `错误: 未检测到 ${name} (Error: ${name} not found)` });
                socket.emit('log', { type: 'error', message: `详细信息 (Details): ${err.message}` });
                socket.emit('log', { type: 'info', message: `请安装 ${name} 以确保功能正常 (Please install ${name})` });
                socket.emit('log', { type: 'debug', message: `Current PATH: ${process.env.PATH}` });
                resolve(false);
            });

            proc.on('close', (code) => {
                if (code === 0) {
                    socket.emit('log', { type: 'success', message: `检测到 ${name} (Detected ${name})` });
                    resolve(true);
                } else {
                    socket.emit('log', { type: 'error', message: `错误: ${name} check failed (Exit Code: ${code})` });
                    resolve(false);
                }
            });
        });
    };

    (async () => {
        socket.emit('log', { type: 'info', message: '正在检查系统依赖... (Checking dependencies...)' });
        await checkDependency('yt-dlp', 'yt-dlp', '--version');
        await checkDependency('ffmpeg', 'ffmpeg', '-version');
    })();

    socket.on('select-folder', () => {
        // Use AppleScript to open a folder selection dialog
        // "choose folder" returns a Finder-style path, usually alias "Macintosh HD:Users:..."
        // "POSIX path of" converts it to /Users/...
        const appleScriptCommand = 'POSIX path of (choose folder with prompt "Select Download Destination")';

        const process = spawn('osascript', ['-e', appleScriptCommand]);

        let output = '';
        let errorOutput = '';

        process.stdout.on('data', (data) => {
            output += data.toString();
        });

        process.stderr.on('data', (data) => {
            errorOutput += data.toString();
        });

        process.on('close', (code) => {
            if (code === 0) {
                // Success, send path back to client
                // trim() removes the trailing newline
                const selectedPath = output.trim();
                socket.emit('folder-selected', selectedPath);
            } else {
                // User likely cancelled or an error occurred
                // AppleScript returns non-zero if user hits Cancel
                console.log('Folder selection cancelled or failed');
            }
        });
    });

    socket.on('start-download', (data) => {
        const { url, downloadPath } = data;

        if (!url) {
            socket.emit('log', { type: 'error', message: '错误: 未提供 URL' });
            return;
        }

        // Use user provided path or default to Downloads folder
        const targetPath = downloadPath ? downloadPath : path.join(os.homedir(), 'Downloads');

        // Verify path exists
        if (!fs.existsSync(targetPath)) {
            socket.emit('log', { type: 'error', message: `错误: 目录不存在: ${targetPath}` });
            return;
        }

        socket.emit('log', { type: 'info', message: `开始下载...` });
        socket.emit('log', { type: 'info', message: `目标: ${url}` });
        socket.emit('log', { type: 'info', message: `目录: ${targetPath}` });

        // Spawn yt-dlp process
        // -P sets the download path
        // Build yt-dlp arguments
        const args = ['-P', targetPath];

        // 1. Cookies
        if (data.cookies && data.cookies !== 'none') {
            args.push('--cookies-from-browser', data.cookies);
        }

        // 2. Format & Quality
        if (data.format === 'audio') {
            args.push('-x', '--audio-format', 'mp3');
        } else {
            // Video mode
            const quality = data.quality || 'best';
            let formatString = 'bv+ba/b'; // default best

            if (quality !== 'best') {
                // Try to get selected height, fallback to best if not available
                formatString = `bv*[height<=${quality}]+ba/b[height<=${quality}] / best[height<=${quality}]`;
            }
            args.push('-f', formatString);

            // Merge into MKV or MP4 to ensure Audio+Video are combined
            args.push('--merge-output-format', 'mp4');

            // 3. Subtitles (Video mode only)
            if (data.subtitles && data.subtitles.enabled) {
                args.push('--write-subs');
                args.push('--write-auto-subs');
                args.push('--sub-langs', data.subtitles.langs || 'all');
                args.push('--sub-format', 'best');
                args.push('--embed-subs');
                // MP4 conversion usually needs specific flags or fallback formats
                args.push('--convert-subs', 'srt');
            }
        }

        args.push(url);

        const ytDlp = spawn('yt-dlp', args);

        activeDownloads.set(socket.id, ytDlp);

        ytDlp.stdout.on('data', (chunk) => {
            const lines = chunk.toString().split('\n').filter(line => line.trim() !== '');
            lines.forEach(line => {
                socket.emit('log', { type: 'stdout', message: line });
            });
        });

        ytDlp.stderr.on('data', (chunk) => {
            const lines = chunk.toString().split('\n').filter(line => line.trim() !== '');
            lines.forEach(line => {
                // yt-dlp often prints progress to stderr
                socket.emit('log', { type: 'stderr', message: line });
            });
        });

        ytDlp.on('close', (code) => {
            if (code === 0) {
                socket.emit('log', { type: 'success', message: '下载成功完成！' });
                socket.emit('status', 'completed');
            } else {
                socket.emit('log', { type: 'error', message: `进程退出，代码 ${code}` });
                socket.emit('status', 'error');
            }
            activeDownloads.delete(socket.id);
        });

        ytDlp.on('error', (err) => {
            socket.emit('log', { type: 'error', message: `启动 yt-dlp 失败: ${err.message}` });
            activeDownloads.delete(socket.id);
        });
    });

    socket.on('disconnect', () => {
        // Optional: Kill process on disconnect if desired, but maybe user wants it to continue in bg
        console.log('User disconnected');
    });
});

server.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});
