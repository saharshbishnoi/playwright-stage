// The app's window. In the middle is the stage: the site under demo, in a browser view of
// its own. On either side float the two glass panels, which are an ordinary local page.
//
// The site is driven by Playwright, the same Playwright that will play the exported demo,
// so a preview behaves as the demo will. Playwright reaches the stage through the browser's
// debugging port, which is opened on this computer only, on a number chosen afresh each
// time, and closes with the app.
import { app, BrowserWindow, ipcMain, Menu, shell, WebContentsView } from 'electron';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { Stage } from '../src/stage.mjs';

const here = (file) => fileURLToPath(new URL(file, import.meta.url));

// What was asked for on the command line: an address to open, and where exports go.
//     playwright-stage [address] [--out <folder>]
let first = '';
let out;
const args = process.argv.slice(app.isPackaged ? 1 : 2);
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) out = path.resolve(args[++i]);
    else if (!args[i].startsWith('-') && !first) first = args[i];
}

// Everything the browser keeps goes in a folder made for this run and removed after it:
// the stage starts signed out and remembering nothing, exactly as the exported demo will.
const scratch = mkdtempSync(path.join(os.tmpdir(), 'playwright-stage-'));
app.setPath('userData', scratch);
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
    stage = new Stage({
        out,
        host: {
            page,
            show(shown) {
                if (!alive()) return;
                view.setVisible(Boolean(shown.url));
                win.webContents.send('view', shown);
            },
            async picture() {
                const shot = await view.webContents.capturePage();
                return `data:image/jpeg;base64,${shot.resize({ width: 400, quality: 'good' }).toJPEG(72).toString('base64')}`;
            },
            clean: () => view.webContents.session.clearStorageData(),
            focus: () => { if (alive()) view.webContents.focus(); },
            reveal: (folder) => shell.openPath(folder),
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
    if (first) stage.handle({ type: 'open', url: first });
}

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => rmSync(scratch, { recursive: true, force: true }));
// Note: no waiting at the top of this file. Electron holds back "ready" until the file
// has been read to its end, so the start is asked for here and done when ready comes.
app.whenReady().then(start).catch((error) => {
    console.error(String(error.stack || error));
    app.exit(1);
});
