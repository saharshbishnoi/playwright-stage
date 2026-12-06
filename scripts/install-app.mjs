#!/usr/bin/env node
// Put Playwright Stage where apps live on this computer, so it can be started
// like any other app:
//
//   macOS     ~/Applications/Playwright Stage.app
//   Linux     an entry in the applications menu
//   Windows   a shortcut in the Start menu
//
//   node scripts/install-app.mjs            add it
//   node scripts/install-app.mjs --remove   take it away again
//
// Nothing is copied: what is added is a small pointer to this folder, so the
// app is always the code that is here. Move the folder and run this again.
//
// The pointer names Electron, the program that shows the app's window, by its
// full path, so no terminal window is involved in starting the app.

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = 'Playwright Stage';
const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');
const fetched = existsSync(join(ROOT, 'node_modules', 'electron', 'path.txt'));
const ELECTRON = fetched ? createRequire(import.meta.url)('electron') : '';
const remove = process.argv.includes('--remove');

/** Write a file, making the folders above it. */
function write(file, content, executable = false) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    if (executable) chmodSync(file, 0o755);
}

/** A string safe inside single quotes in a POSIX shell. */
const sh = (value) => `'${value.replace(/'/g, `'\\''`)}'`;

const installers = {
    /** macOS: an app is a folder with a set layout; ours holds one small script. */
    darwin() {
        const app = join(homedir(), 'Applications', `${NAME}.app`);
        if (remove) {
            rmSync(app, { recursive: true, force: true });
            return `Removed ${app}`;
        }
        write(join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>${NAME}</string>
    <key>CFBundleDisplayName</key><string>${NAME}</string>
    <key>CFBundleIdentifier</key><string>local.playwright-stage</string>
    <key>CFBundleExecutable</key><string>playwright-stage</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict>
</plist>
`);
        write(join(app, 'Contents', 'MacOS', 'playwright-stage'),
            `#!/bin/sh\ncd ${sh(ROOT)} || exit 1\nexec ${sh(ELECTRON)} ${sh(ROOT)}\n`, true);
        return `Added ${app}. Open it from Finder, Launchpad or Spotlight.`;
    },

    /** Linux: a desktop entry, the file every desktop's applications menu reads. */
    linux() {
        const entry = join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'applications', 'playwright-stage.desktop');
        if (remove) {
            rmSync(entry, { force: true });
            return `Removed ${entry}`;
        }
        // In a desktop entry, a path with spaces is quoted and a literal % is doubled.
        const quoted = (value) => `"${value.replace(/(["\\`$])/g, '\\$1').replace(/%/g, '%%')}"`;
        write(entry, `[Desktop Entry]
Type=Application
Name=${NAME}
Comment=Record a web app demo as named stages, preview it and export it
Exec=${quoted(ELECTRON)} ${quoted(ROOT)}
Path=${ROOT}
Icon=${join(ROOT, 'assets', 'icon.png')}
Terminal=false
Categories=Development;
StartupWMClass=playwright-stage
`);
        return `Added ${entry}. Look for ${NAME} in the applications menu.`;
    },

    /** Windows: a shortcut in the Start menu, made by Windows' own scripting. */
    win32() {
        const link = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${NAME}.lnk`);
        if (remove) {
            rmSync(link, { force: true });
            return `Removed ${link}`;
        }
        // A string safe inside single quotes in PowerShell.
        const ps = (value) => `'${value.replace(/'/g, "''")}'`;
        const made = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
            '$shell = New-Object -ComObject WScript.Shell',
            `$link = $shell.CreateShortcut(${ps(link)})`,
            `$link.TargetPath = ${ps(ELECTRON)}`,
            `$link.Arguments = ${ps(`"${ROOT}"`)}`,
            `$link.WorkingDirectory = ${ps(ROOT)}`,
            `$link.Description = ${ps('Record, preview and export a web app demo')}`,
            '$link.Save()',
        ].join('; ')], { encoding: 'utf8' });
        if (made.status !== 0 || !existsSync(link)) {
            throw new Error(`Windows did not make the shortcut. ${String(made.stderr || '').trim()} You can still start the app with: npm start`);
        }
        return `Added ${link}. Look for ${NAME} in the Start menu.`;
    },
};

try {
    const install = installers[process.platform];
    if (!install) throw new Error(`There is no installer for ${process.platform} yet. Start the app with: npm start`);
    if (!remove && !fetched) {
        throw new Error('Start the app once with npm install and npm start, so that Electron is fetched; then run this again.');
    }
    console.log(install());
} catch (error) {
    console.error(String(error.message || error));
    process.exitCode = 1;
}
