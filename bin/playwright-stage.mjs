#!/usr/bin/env node
// Start Playwright Stage.
//
//     playwright-stage [address] [--out <folder>] [--browser chrome|msedge|chromium]
//
// address    the web app to open; leave it out and type it in the app instead
// --out      where "Export demo" puts its folders (default: "Playwright Stage" in your home folder)
// --browser  the browser to show the stage in (default: Chrome, then Edge, then Playwright's own)
import { Stage } from '../src/stage.mjs';

const args = process.argv.slice(2);
const options = {};
for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
        console.log('Usage: playwright-stage [address] [--out <folder>] [--browser chrome|msedge|chromium]');
        process.exit(0);
    } else if (arg === '--out' && args[i + 1]) {
        options.out = args[++i];
    } else if (arg === '--browser' && ['chrome', 'msedge', 'chromium'].includes(args[i + 1])) {
        options.channel = args[++i];
    } else if (!arg.startsWith('-') && !options.url) {
        options.url = arg;
    } else {
        console.error(`Not understood: ${arg}. Try --help.`);
        process.exit(1);
    }
}

const stage = new Stage(options);
try {
    await stage.open();
    console.log('Playwright Stage is open. Close its window to finish.');
    // Ctrl + C in the terminal closes the window too, and tidies up after it.
    process.on('SIGINT', () => stage.close());
    await stage.closed;
} catch (error) {
    console.error(String(error.message || error));
    console.error('If no browser is installed, run: npx playwright install chromium');
    await stage.close();
    process.exitCode = 1;
}
