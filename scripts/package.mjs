#!/usr/bin/env node
// Make the app standalone: one folder that holds everything it needs, started by double
// click, with no Node.js, no npm and no terminal on the computer it runs on.
//
//     node scripts/package.mjs [win32|linux|darwin] [x64|arm64]
//
// With nothing named, it packages for the computer it is run on. The result is a folder in
// dist/, to zip and hand over.
//
// How: Electron publishes its program for each system as a zip. This fetches that zip with
// Electron's own downloader, checks it against the checksums that came with the electron
// package, unpacks it, and puts this app and Playwright's core inside, where Electron looks
// for the app to run. Nothing else is added, and no packaging tool is needed.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('..', import.meta.url));
const NAME = 'Playwright Stage';
const SYSTEMS = { win32: 'Windows', linux: 'Linux', darwin: 'Mac' };

const platform = process.argv[2] || process.platform;
const arch = process.argv[3] || process.arch;
if (!SYSTEMS[platform] || !['x64', 'arm64'].includes(arch)) {
    console.error('Usage: node scripts/package.mjs [win32|linux|darwin] [x64|arm64]');
    process.exit(1);
}

// These two come with the electron package: they are what its own installer uses.
const { downloadArtifact } = require('@electron/get');
const { extract } = require('@electron-internal/extract-zip');
const electron = require('electron/package.json');
const mine = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

console.log(`Fetching Electron ${electron.version} for ${SYSTEMS[platform]} (${arch})`);
const zip = await downloadArtifact({
    version: electron.version, artifactName: 'electron', platform, arch,
    checksums: require('electron/checksums.json'),
});

const out = path.join(root, 'dist', `${NAME}-${SYSTEMS[platform]}-${arch}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
await extract(zip, { dir: out });

// Give the program the app's name, and find where Electron looks for the app.
let resources = path.join(out, 'resources');
let start = '';
if (platform === 'win32') {
    start = `${NAME}.exe`;
    renameSync(path.join(out, 'electron.exe'), path.join(out, start));
} else if (platform === 'linux') {
    start = 'playwright-stage';
    renameSync(path.join(out, 'electron'), path.join(out, start));
} else {
    start = `${NAME}.app`;
    renameSync(path.join(out, 'Electron.app'), path.join(out, start));
    resources = path.join(out, start, 'Contents', 'Resources');
    // The name shown in the menu bar and the Dock.
    const plist = path.join(out, start, 'Contents', 'Info.plist');
    const text = readFileSync(plist, 'utf8');
    if (text.startsWith('<?xml')) {
        const named = (key, value) => new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);
        writeFileSync(plist, text
            .replace(named('CFBundleName'), `$1${NAME}$2`)
            .replace(named('CFBundleDisplayName'), `$1${NAME}$2`)
            .replace(named('CFBundleIdentifier'), '$1local.playwright-stage$2'));
    }
}

// Electron's own welcome app goes; this app takes its place.
rmSync(path.join(resources, 'default_app.asar'), { force: true });
const app = path.join(resources, 'app');
for (const folder of ['electron', 'app', 'src', 'assets']) cpSync(path.join(root, folder), path.join(app, folder), { recursive: true });
cpSync(path.join(root, 'node_modules', 'playwright-core'), path.join(app, 'node_modules', 'playwright-core'), { recursive: true });
cpSync(path.join(root, 'LICENSE'), path.join(app, 'LICENSE'));
writeFileSync(path.join(app, 'package.json'), `${JSON.stringify({
    name: mine.name, productName: NAME, version: mine.version, description: mine.description, license: mine.license,
    type: 'module', main: mine.main,
    dependencies: { 'playwright-core': mine.dependencies['playwright-core'] },
}, null, 4)}\n`);

if (!existsSync(path.join(app, mine.main))) throw new Error('The app did not get into the package.');
console.log(`Made ${out}`);
console.log(`Start it with: ${start}`);
