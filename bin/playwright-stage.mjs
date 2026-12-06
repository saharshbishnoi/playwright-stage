#!/usr/bin/env node
// Start Playwright Stage.
//
//     playwright-stage [address] [--out <folder>]
//
// address   the web app to open; leave it out and type it in the app instead
// --out     where "Export demo" puts its folders (default: "Playwright Stage" in your home folder)
//
// The app's window is shown by Electron. Packages may not run their own scripts while
// installing here (see .npmrc), so Electron's program has not been fetched by npm install:
// it is fetched the first time the app starts, by Electron's own installer, which checks
// what it downloads against the checksums published with that version.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const electronFolder = path.join(root, 'node_modules', 'electron');

if (!existsSync(electronFolder)) {
    console.error('Run npm install in this folder first.');
    process.exit(1);
}
if (!existsSync(path.join(electronFolder, 'path.txt'))) {
    console.log('Fetching Electron. This happens once and takes a minute.');
    const fetched = spawnSync(process.execPath, [path.join(electronFolder, 'install.js')], { stdio: 'inherit' });
    if (fetched.status !== 0) process.exit(fetched.status ?? 1);
}

// Asking for the electron package gives the path of its program.
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, [root, ...process.argv.slice(2)], { stdio: 'inherit' });
app.on('exit', (code) => process.exit(code ?? 0));
