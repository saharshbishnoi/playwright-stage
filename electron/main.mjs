// The app's window. In the middle is the stage: the site under demo, in a browser view of
// its own. On either side float the two glass panels, which are an ordinary local page.
//
// The site is driven by Playwright, the same Playwright that will play the exported demo,
// so a preview behaves as the demo will. Playwright reaches the stage through the browser's
// debugging port, which is opened on this computer only, on a number chosen afresh each
// time, and closes with the app.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, shell, WebContentsView } from 'electron';
import { randomBytes } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { chromium } from 'playwright-core';
import { envFile } from '../src/env.mjs';
import { Projects } from '../src/projects.mjs';
import { Stage } from '../src/stage.mjs';
import { lengthBytes, roomForLength } from '../src/webm.mjs';

const FILES = [{ name: 'Playwright Stage demo', extensions: ['json'] }];
// The sizes a stage is commonly shown at. One press in the bar sizes the window around the
// stage, so the site is seen at exactly that size.
const SIZES = [[1024, 768], [1280, 720], [1440, 900], [1920, 1080]];
// The text of a saved demo, or nothing if the file is not there or too big to be one.
const readDemo = (file) => (existsSync(file) && statSync(file).size < 50e6 ? readFileSync(file, 'utf8') : '');
const here = (file) => fileURLToPath(new URL(file, import.meta.url));

// What was asked for on the command line: an address to open, where exports go, where
// projects are kept, and the file sign-in details are read from.
//     playwright-stage [address or saved demo] [--out <folder>] [--projects <folder>] [--env <file>]
let first = '';
let out;
let envIn = '';
// What the app keeps between starts is in a folder of its own among the computer's
// application data. (The browser's own memory is not: see the scratch folder below.)
const kept = path.join(app.getPath('appData'), 'Playwright Stage');
let projectsIn = path.join(kept, 'projects');
const args = process.argv.slice(app.isPackaged ? 1 : 2);
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) out = path.resolve(args[++i]);
    else if (args[i] === '--projects' && args[i + 1]) projectsIn = path.resolve(args[++i]);
    else if (args[i] === '--env' && args[i + 1]) envIn = path.resolve(args[++i]);
    else if (!args[i].startsWith('-') && !first) first = args[i];
}

// DEMO_USERNAME and DEMO_PASSWORD may be kept in a file named .env: in the folder the app
// was started from, or else beside the projects (see src/env.mjs).
const readEnv = envFile(envIn ? [envIn] : [path.resolve('.env'), path.join(kept, '.env')]);

// Everything the browser keeps goes in a folder made for this run and removed after it:
// the stage starts signed out and remembering nothing, exactly as the exported demo will.
// The folder's name has the number of this run in it, so a later start can tell whose it was.
const scratch = mkdtempSync(path.join(os.tmpdir(), `playwright-stage-${process.pid}-`));
app.setPath('userData', scratch);
// The browser can still be holding files in that folder at the moment the app goes (on
// Windows above all), and a file that is held cannot be removed; it also writes a few
// last things there after the folder has been removed. So removing is tried a few times
// and never stops the app with an error, and what is left behind is cleared at a later
// start, once the run it belonged to has ended.
const clear = (folder) => {
    try {
        rmSync(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 80 });
    } catch { /* still held: a later start clears it */ }
};
for (const name of readdirSync(os.tmpdir())) {
    const folder = path.join(os.tmpdir(), name);
    if (!name.startsWith('playwright-stage-') || folder === scratch) continue;
    const run = /^playwright-stage-(\d+)-/.exec(name);
    let ended = false;
    try {
        if (run) process.kill(Number(run[1]), 0);   // fails if there is no such run any more
        else ended = Date.now() - statSync(folder).mtimeMs > 864e5;   // from before runs were numbered: cleared once a day old
    } catch (error) {
        ended = error.code === 'ESRCH';
    }
    if (ended) clear(folder);
}
app.commandLine.appendSwitch('remote-debugging-port', '0');   // 0: any free port

let stage = null;

async function start() {
    Menu.setApplicationMenu(null);   // the window is the whole interface
    const win = new BrowserWindow({
        width: 1500, height: 940, minWidth: 1080, minHeight: 640,
        title: 'Playwright Stage',
        backgroundColor: '#e8eaee',
        icon: here('../assets/icon.png'),
        webPreferences: { preload: here('preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // The panels' page never goes anywhere else, and opens no windows.
    win.webContents.on('will-navigate', (event) => event.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    // The stage: a browser view with nothing of the app inside it, and a memory of its own.
    const view = new WebContentsView({
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'stage' },
    });
    view.setBorderRadius(12);
    view.setVisible(false);   // until there is a site to show
    win.contentView.addChildView(view);
    // A link that would open a new window opens on the stage instead.
    view.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/i.test(url)) view.webContents.loadURL(url);
        return { action: 'deny' };
    });
    // The site may not ask for the camera, the microphone, the location and the like.
    view.webContents.session.setPermissionRequestHandler((contents, permission, answer) => answer(false));

    // Find the stage among the browser's pages by a mark only this run knows.
    const mark = `stage-${randomBytes(8).toString('hex')}`;
    await view.webContents.loadURL(`about:blank#${mark}`);
    let port = '';
    for (let tries = 0; tries < 100 && !port; tries++) {
        try {
            port = readFileSync(path.join(scratch, 'DevToolsActivePort'), 'utf8').split('\n')[0];
        } catch {
            await new Promise((again) => setTimeout(again, 50));
        }
    }
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const page = browser.contexts().flatMap((context) => context.pages()).find((one) => one.url().endsWith(`#${mark}`));
    if (!page) throw new Error('The stage could not be reached.');

    const alive = () => !win.isDestroyed();

    // The size of the stage as the panels' page last laid it out, and what the window has
    // around it: the panels, the bar, and the window's own frame.
    // (Some desktops give a window a size that is not a whole number, so neither are these,
    // and a stage within a point of a size is at that size.)
    let laid = { width: 0, height: 0 };
    let around = null;
    const near = (a, b) => Math.abs(a - b) < 1;
    // The common sizes, and whether the screen the window is on has room for each.
    const sizes = () => {
        const room = screen.getDisplayMatching(win.getBounds()).workAreaSize;
        return SIZES.map(([width, height]) => ({
            width, height, fits: !around || (width + around.width <= room.width && height + around.height <= room.height),
        }));
    };
    // Size the window so the stage is exactly this size. The frame of a window that was
    // filling the screen can differ from the one it has after, so it is measured again and
    // put right if the first try comes out a little off.
    const fit = async ([width, height]) => {
        if (win.isMaximized()) win.unmaximize();
        for (let tries = 0; tries < 3 && alive() && around; tries++) {
            if (near(laid.width, width) && near(laid.height, height)) break;
            win.setSize(Math.round(width + around.width), Math.round(height + around.height));
            await new Promise((settled) => setTimeout(settled, 200));
        }
        if (!alive()) return;
        // Keep the whole window on the screen.
        const room = screen.getDisplayMatching(win.getBounds()).workArea;
        const now = win.getBounds();
        const x = Math.max(room.x, Math.min(now.x, room.x + room.width - now.width));
        const y = Math.max(room.y, Math.min(now.y, room.y + room.height - now.height));
        if (x !== now.x || y !== now.y) win.setPosition(x, y);
    };

    // A picture of the stage as it is now. A picture asked for sometimes never comes: seen
    // on a computer that draws the screen without a graphics card, for the first seconds
    // after the app starts. So one is not waited for long. The stage is told to draw itself
    // and is asked again, now and then Playwright is asked instead (it has its own way to
    // the stage), and only after a good while is it given up.
    const once = (wait) => Promise.race([
        view.webContents.capturePage().catch(() => null),
        new Promise((late) => setTimeout(late, wait, null)),
    ]).then((shot) => (shot && !shot.isEmpty() ? shot : null));
    const picture = async () => {
        for (let tries = 1; tries <= 12 && alive(); tries++) {
            const shot = await once(1200);
            if (shot) return shot;
            view.webContents.invalidate();
            if (tries % 3 === 0) {
                const taken = await page.screenshot({ type: 'png', timeout: 3000 }).catch(() => null);
                if (taken) return nativeImage.createFromBuffer(taken);
            }
        }
        throw new Error('No picture of the stage could be taken.');
    };

    // Filming. A picture of the stage is taken many times a second and handed to the
    // panels' page, where the browser makes video of the pictures as they come: a browser
    // can, and this program has no way of its own. The video comes back in pieces (see
    // 'filmed' below), which are written to their file as they arrive.
    //
    // There is one video of the whole demo and, if asked for, one of each stage besides.
    // Each is a reel with a number: 0 for the whole, 1 and up for the stages. A GIF of each
    // stage, if asked for, is made of the same pictures by a worker beside the app.
    let filming = null;   // { reels, finished } while a film is being made
    const film = async ({ video, clips, gifs }) => {
        const reels = new Map();   // number -> { base, file, to, length, ms }
        let finished = () => {};
        const done = new Promise((over) => { finished = over; });
        filming = { reels, finished };
        reels.set(0, { base: video, file: '', to: null, length: null, ms: 0 });
        win.webContents.send('film', { start: true });

        let count = 0;      // how many stages have had a reel
        let current = 0;    // the reel of the stage being played, or 0
        let gif = null;     // the GIF of the stage being played: { file, width, height }
        let gifsMade = 0;
        let sent = 0;       // pictures sent to the worker, and how many of them it has dealt with
        let took = 0;
        let quit = () => {};
        const worker = gifs ? new Worker(new URL('../src/gif-worker.mjs', import.meta.url)) : null;
        if (worker) {
            worker.on('message', (said) => { if (said.took) took++; if (said.quit) quit(); });
            worker.on('error', () => quit());
        }

        let busy = false;
        const each = setInterval(async () => {
            if (busy || !alive()) return;   // a picture still being taken is not waited for: that moment is missed
            busy = true;
            try {
                let shot = await once(600);
                if (!shot) {
                    view.webContents.invalidate();   // none came: the stage is told to draw itself for the next
                } else if (alive() && filming) {
                    // A very large stage is filmed smaller: video has its limits.
                    if (shot.getSize().width > 1920) shot = shot.resize({ width: 1920, quality: 'good' });
                    win.webContents.send('film', { frame: shot.toJPEG(90) });
                    // The GIF takes the first picture of its stage and every third after, smaller,
                    // and none while the worker is behind.
                    if (gif && gif.turns++ % 3 === 0 && sent - took < 3) {
                        if (!gif.width) {
                            const size = shot.getSize();
                            gif.width = Math.min(800, size.width);
                            gif.height = Math.max(1, Math.round(size.height * gif.width / size.width));
                            worker.postMessage({ open: gif.file, width: gif.width, height: gif.height });
                        }
                        const pixels = shot.resize({ width: gif.width, height: gif.height, quality: 'good' }).toBitmap();
                        if (pixels.length === gif.width * gif.height * 4) {
                            const own = pixels.buffer.slice(pixels.byteOffset, pixels.byteOffset + pixels.length);
                            worker.postMessage({ pixels: own, when: Date.now() }, [own]);
                            sent++;
                        }
                    }
                }
            } catch { /* the window has gone */ }
            busy = false;
        }, 40);

        return {
            // The stage that begins now has this name for its files (no name: none of its own).
            // Whatever was being made for the stage before is complete.
            clip(base) {
                if (current && alive()) win.webContents.send('film', { close: current });
                current = 0;
                if (gif && gif.width) {
                    worker.postMessage({ end: true, when: Date.now() });
                    gifsMade++;
                }
                gif = null;
                if (!base) return;
                if (clips) {
                    current = ++count;
                    reels.set(current, { base, file: '', to: null, length: null, ms: 0 });
                    if (alive()) win.webContents.send('film', { open: current });
                }
                if (gifs) gif = { file: `${base}.gif`, width: 0, height: 0, turns: 0 };
            },
            // Stop filming. Says what was made: { video, clips, gifs }.
            async stop() {
                clearInterval(each);
                this.clip('');
                if (alive()) win.webContents.send('film', { stop: true });
                // The panels' page says when the last piece has been sent; it is not waited for for ever.
                await Promise.race([done, new Promise((late) => setTimeout(late, 15000))]);
                filming = null;
                const made = { video: '', clips: 0, gifs: gifsMade };
                for (const [number, reel] of reels) {
                    if (!reel.to) continue;
                    await new Promise((closed) => reel.to.end(closed));
                    // Now that it is known, a WebM video is told how long it is (see src/webm.mjs).
                    if (reel.length && reel.length.at >= 0 && reel.ms > 0) {
                        const again = openSync(reel.file, 'r+');
                        try { writeSync(again, lengthBytes(reel.ms, reel.length.scale), 0, 8, reel.length.at); } finally { closeSync(again); }
                    }
                    if (number === 0) made.video = path.basename(reel.file); else made.clips++;
                }
                if (worker) {
                    // The worker answers when its last GIF is written out, and is then let go.
                    const answered = new Promise((yes) => { quit = yes; });
                    worker.postMessage({ quit: true });
                    await Promise.race([answered, new Promise((late) => setTimeout(late, 30000))]);
                    await worker.terminate();
                }
                return made;
            },
        };
    };

    stage = new Stage({
        out,
        projects: new Projects(projectsIn),
        host: {
            page,
            show(shown) {
                if (!alive()) return;
                view.setVisible(Boolean(shown.url));
                view.setBorderRadius(shown.presenting ? 0 : 12);
                win.webContents.send('view', { ...shown, sizes: sizes(), version: app.getVersion() });
            },
            async picture() {
                const shot = await picture();
                return `data:image/jpeg;base64,${shot.resize({ width: 400, quality: 'good' }).toJPEG(72).toString('base64')}`;
            },
            clean: () => view.webContents.session.clearStorageData(),
            focus: () => { if (alive()) view.webContents.focus(); },
            reveal: (folder) => shell.openPath(folder),
            env: readEnv,
            snap: async (file) => writeFileSync(file, (await picture()).toPNG()),
            film,
            fullScreen: (on) => { if (alive()) win.setFullScreen(on); },
            // Before a lot is taken out at once, the person at the keyboard is asked, in a
            // window of the computer's own that nothing else can be pressed past. Enter and
            // Esc both say no.
            async confirm({ question, detail, yes }) {
                if (!alive()) return false;
                const buttons = process.platform === 'win32' ? [yes, 'Cancel'] : ['Cancel', yes];   // in the order each desktop puts them
                const { response } = await dialog.showMessageBox(win, {
                    type: 'warning', title: 'Playwright Stage', message: question, detail,
                    buttons, defaultId: buttons.indexOf('Cancel'), cancelId: buttons.indexOf('Cancel'), noLink: true,
                });
                return buttons[response] === yes;
            },
            // Saving and opening go through the computer's own file windows, so it is the
            // person at the keyboard, never a page, who says which file.
            async save(text, name) {
                const { canceled, filePath } = await dialog.showSaveDialog(win, {
                    title: 'Save demo', defaultPath: path.join(app.getPath('documents'), `${name}.stage.json`), filters: FILES,
                });
                if (canceled || !filePath) return '';
                writeFileSync(filePath, text);
                return filePath;
            },
            async open() {
                const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Open demo', properties: ['openFile'], filters: FILES });
                return canceled || !filePaths[0] ? '' : readDemo(filePaths[0]);
            },
        },
    });
    await stage.attach();

    // Messages from the panels, and only from the panels.
    ipcMain.on('stage', (event, message) => {
        if (!alive() || event.sender !== win.webContents || !message || typeof message !== 'object') return;
        if (message.type === 'bounds') {
            // Where the stage sits in the window, as the panels' page has laid it out.
            const at = ['x', 'y', 'width', 'height'].map((key) => Math.max(0, Math.round(Number(message[key]) || 0)));
            view.setBounds({ x: at[0], y: at[1], width: at[2], height: at[3] });
            laid = { width: Number(message.width) || 0, height: Number(message.height) || 0 };
            // While presenting, the stage is the whole screen and there is nothing around it to measure.
            if (laid.width && laid.height && !stage.presenting && !win.isFullScreen()) {
                const [width, height] = win.getSize();
                const next = { width: width - laid.width, height: height - laid.height };
                const changed = !around || !near(around.width, next.width) || !near(around.height, next.height);
                around = next;
                if (changed) stage.push();   // which sizes fit may have changed
            }
        } else if (message.type === 'size') {
            const size = SIZES.find(([width, height]) => width === message.width && height === message.height);
            if (size && !stage.presenting) fit(size);
        } else if (message.type === 'filmed') {
            // A piece of a video being made, word that a reel has ended, or that all have.
            // It is written only while a film is being made, and only to that reel's file.
            if (!filming) return;
            if (message.done) return filming.finished();
            const reel = filming.reels.get(message.reel);
            if (!reel) return;
            if (message.chunk instanceof ArrayBuffer || ArrayBuffer.isView(message.chunk)) {
                let piece = Buffer.from(message.chunk.buffer || message.chunk, message.chunk.byteOffset || 0, message.chunk.byteLength);
                if (!reel.to) {
                    // The first piece: the file is named for the kind of video the browser makes.
                    const kind = message.kind === 'mp4' ? 'mp4' : 'webm';
                    reel.file = `${reel.base}.${kind}`;
                    reel.to = createWriteStream(reel.file);
                    reel.written = 0;
                    // It is the top of the file: in a WebM, room is made in it for the video's length.
                    if (kind === 'webm') {
                        reel.length = roomForLength(piece);
                        piece = reel.length.bytes;
                    }
                }
                reel.written += piece.length;
                if (reel.written < 8e9) reel.to.write(piece);
            }
            if (message.end) reel.ms = Math.min(Number(message.ms) || 0, 864e5);
        } else if (message.type === 'devtools') {
            view.webContents.openDevTools({ mode: 'detach' });   // the browser's own tools, for the site on the stage
        } else {
            stage.handle(message);
        }
    });

    // Insert (or Alt + S, for keyboards without it) on the stage adds a stage: the key is
    // kept from the site, and the panels are asked to take a name.
    view.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        if (input.key === 'Escape' && stage.presenting) {
            event.preventDefault();   // Esc ends a presentation
            stage.stop();
            return;
        }
        if (input.key === 'Insert' || (input.alt && input.code === 'KeyS')) {
            event.preventDefault();
            if (stage.mode !== 'playing') {
                win.webContents.focus();
                win.webContents.send('ask');
            }
        }
    });

    win.on('closed', () => {
        stage.close();
        app.quit();
    });
    await win.loadFile(here('../app/index.html'));
    // A saved demo named on the command line (or dropped on the app) is opened; anything else
    // is an address. With neither, the project that was used last is taken up again.
    if (/\.json$/i.test(first) && existsSync(first)) stage.load(readDemo(first));
    else if (first) stage.handle({ type: 'open', url: first });
    else stage.resume();
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => clear(scratch));
process.on('exit', () => clear(scratch));   // once more at the very end, when the browser has let go
// Note: no waiting at the top of this file. Electron holds back "ready" until the file
// has been read to its end, so the start is asked for here and done when ready comes.
app.whenReady().then(start).catch((error) => {
    console.error(String(error.stack || error));
    app.exit(1);
});
