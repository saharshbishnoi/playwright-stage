// Export: turn what is on the stage into a folder that plays the demo with plain Playwright.
//
// The folder holds the recording (demo.spec.ts), the helper with only the chosen features
// (demo-helper.ts), and the few small files Playwright needs to run them, plus a README.
import { readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { envPart } from './env.mjs';
import { FEATURES, helperSource } from './kit.mjs';
import { keyWords, quote, randomKey, stepCode } from './steps.mjs';

// The version of Playwright the export asks for: the one this app is built on.
const PLAYWRIGHT = '1.65.2';

// A demo's name as a folder name: letters, digits, spaces and . _ - only.
export function folderName(name) {
    return String(name).replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'My demo';
}

// The recording: every step in order, with a pause at the end of each stage.
// The environment variables a demo reads as it runs: the user name and password of each
// login, the first login first and each user name before its password.
export function envNames({ stages, tail }) {
    const place = (name) => { const part = envPart(name); return part ? part.login * 2 + (part.what === 'PASSWORD' ? 1 : 0) : 0; };
    return [...new Set([...stages.flatMap((s) => s.steps), ...tail].map((step) => step.env).filter(Boolean))].sort((a, b) => place(a) - place(b));
}

// Whether anything in a demo has more than one way to be found, and so needs `oneOf`.
const severalWays = ({ stages, tail }) => [...stages.flatMap((s) => s.steps), ...tail].some((step) => step.target && step.target.also && step.target.also.length > 0);

function recording({ name, url, stages, tail }) {
    const env = envNames({ stages, tail });
    // The random keys the demo types, each made once at the start of a run: key1, key2 and so on.
    const keys = new Map();
    for (const step of [...stages.flatMap((s) => s.steps), ...tail]) {
        if (step.random && !keys.has(step.random.id)) keys.set(step.random.id, { ...step.random, name: `key${keys.size + 1}` });
    }
    const keyName = (key) => keys.get(key.id).name;
    const ways = severalWays({ stages, tail });
    const lines = [
        `// ${name}: recorded with Playwright Stage.`,
        '// Each `await page.pause();` ends a stage: the demo waits there until you press Right Arrow.',
        ...(env.length ? [`// ${env.join(' and ')} are not written here: they are read as the demo runs (see README.md).`] : []),
        ...(ways ? ['// `oneOf(…)` is a thing with more than one way to find it: whichever finds it is used.'] : []),
        `import { test${ways ? ', oneOf' : ''} } from './demo-helper';`,
        '',
        ...(keys.size ? [
            ...commentAbove(randomKey),
            `${randomKey.toString().replace('(kind, length)', '(kind: string, length: number)')}`,
            '',
        ] : []),
        `test(${quote(name)}, async ({ page }) => {`,
        ...(keys.size ? [
            '    // Made afresh each run, so the demo never meets what an earlier run left behind.',
            ...[...keys.values()].map((key) => `    const ${key.name} = randomKey(${quote(key.kind)}, ${key.length});   // ${keyWords(key)}`),
        ] : []),
        ...(env.length ? [
            `    for (const name of [${env.map(quote).join(', ')}]) {`,
            '        if (!process.env[name]) throw new Error(`Set ${name} before running the demo: see README.md`);',
            '    }',
        ] : []),
        `    ${stepCode({ do: 'goto', url })}`,
    ];
    stages.forEach((stage, i) => {
        lines.push('', `    // Stage ${i + 1}: ${stage.name}`);
        for (const step of stage.steps) lines.push(`    ${stepCode(step, { keyName })}`);
        lines.push('    await page.pause();');
    });
    lines.push('', '    // The end: the last screen stays until you press Right Arrow.');
    for (const step of tail) lines.push(`    ${stepCode(step, { keyName })}`);
    lines.push('    await page.pause();', '});', '');
    return lines.join('\n');
}

// The comment written above a function in steps.mjs, to go with it into the recording.
function commentAbove(fn) {
    const text = readFileSync(new URL('./steps.mjs', import.meta.url), 'utf8');
    const above = text.slice(0, text.indexOf(`export ${fn.toString().split('\n')[0]}`)).trimEnd().split('\n');
    const lines = [];
    while (above.length && above.at(-1).startsWith('//')) lines.unshift(above.pop());
    return lines;
}

const CONFIG = `// How Playwright runs the demo: one browser, one at a time, with no time limit,
// because a demo lasts as long as you talk.
import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: '.',
    timeout: 0,
    workers: 1,
    reporter: 'list',
    use: {
        browserName: 'chromium',
        // Set DEMO_BROWSER to chrome or msedge to use a browser you already have,
        // instead of the one Playwright downloads.
        channel: process.env.DEMO_BROWSER || undefined,
    },
});
`;

function readme({ name, stages, tail, options }) {
    const on = (id) => options.features[id];
    const env = envNames({ stages, tail });
    const has = FEATURES.filter((f) => on(f.id)).map((f) => `- **${f.name}.** ${f.hint}.`);
    const stageList = stages.map((s, i) => `${i + 1}. ${s.name}`);
    const moveOn = on('arrowKeys')
        ? 'At each stage the demo waits. Press **Right Arrow** (or Page Down, so a slide clicker works) to move on.'
        : 'Arrow key stages are switched off in this export, so at each stage Playwright opens its Inspector; press Resume there to move on.';
    return `# ${name}

A demo recorded with Playwright Stage. It plays in a real browser while you talk.

## Set up, once

You need [Node.js](https://nodejs.org) 20 or newer. In PowerShell, in this folder:

\`\`\`powershell
npm install
npx playwright install chromium
\`\`\`

To use Edge or Chrome, which you already have, skip the second line and run this instead
before the commands below:

\`\`\`powershell
$env:DEMO_BROWSER = 'msedge'      # or 'chrome'
\`\`\`

If PowerShell says that running scripts is disabled, type \`npm.cmd\` and \`npx.cmd\` in place of \`npm\` and \`npx\`.
${env.length ? `
## Signing in

This demo signs in. The user name and password are not saved in these files: they are read
from the environment each time the demo runs, so set them first, in the same PowerShell window:

\`\`\`powershell
${env.map((name) => `$env:${name} = 'your ${name.includes('PASSWORD') ? 'password' : 'user name'}'`).join('\n')}
\`\`\`

On a Mac or Linux: ${env.map((name) => `\`export ${name}='...'\``).join(' and ')}. If one is missing, the demo says so and stops before it starts.
` : ''}
## Present

\`\`\`powershell
npm run demo
\`\`\`

${moveOn}
${on('fullScreen') ? 'To stop, press Alt + F4 (Cmd + Q on a Mac).' : 'To stop, close the browser window.'}

## Check it still works

\`\`\`powershell
npm run check
\`\`\`

This plays the whole demo instantly, without showing it, and says whether every step
found its target. Do it before the day, on the same data you will present with.

## Speed

| Before the command | What it does |
|---|---|
| nothing | \`npm run demo\` plays at the presenting pace; \`npm run check\` plays instantly |
| \`$env:DEMO_SPEED = '0.5'\` | half as fast |
| \`$env:DEMO_SPEED = '2'\` | twice as fast |
| \`$env:DEMO_SPEED = 'instant'\` | no waiting at all, in an ordinary window |
| \`Remove-Item Env:DEMO_SPEED\` | back to normal |

On a Mac or Linux, put the setting in front of the command instead: \`DEMO_SPEED=0.5 npm run demo\`.

## What this demo has

${has.join('\n') || '- Nothing switched on: it plays as Playwright plays any recording.'}

The numbers behind these (how long the pointer rests, how fast it types, the colour of the
ring) are at the top of \`demo-helper.ts\`, under \`FEEL\`, each with a note.

## The stages

${stageList.join('\n') || 'No stages yet: the demo plays straight through and holds the last screen.'}

## The files

| File | What it is |
|---|---|
| \`demo.spec.ts\` | The recording: every click and keystroke, with a pause at the end of each stage |
| \`demo-helper.ts\` | The features above, and nothing that was switched off |
| \`playwright.config.ts\`, \`package.json\` | What Playwright needs to run it |

## Good to know

- It starts in a fresh browser each time: nobody is signed in, nothing is remembered.
- The recording finds things by their words. If the app's wording or data changes, record that part again, or change the line in \`demo.spec.ts\`.${on('failSoftly') ? `
- If a step cannot find its target while you present, it is skipped and a small note says which. Do it by hand, press Right Arrow, and the demo carries on.` : ''}
- You can add to the recording with Playwright's own recorder: \`npx playwright codegen\`, then paste its lines into \`demo.spec.ts\`.
`;
}

// Every file of the export, by name. The model is { name, url, stages, tail, options }.
export function demoFiles(model) {
    const pack = {
        name: folderName(model.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'demo',
        private: true,
        description: `${model.name}: a demo recorded with Playwright Stage`,
        scripts: {
            demo: 'playwright test --headed',
            check: 'playwright test',
        },
        devDependencies: { '@playwright/test': PLAYWRIGHT },
    };
    return {
        'demo.spec.ts': recording(model),
        'demo-helper.ts': helperSource(model.options, { credit: 'Made by Playwright Stage, with only the features chosen there.', ways: severalWays(model) }),
        'playwright.config.ts': CONFIG,
        'package.json': `${JSON.stringify(pack, null, 4)}\n`,
        '.npmrc': '# Packages may not run their own scripts while installing.\nignore-scripts=true\n',
        '.gitignore': 'node_modules/\ntest-results/\nplaywright-report/\n',
        'README.md': readme(model),
    };
}

// Write the export into `folder` and say which files were written.
export async function exportDemo(model, folder) {
    const files = demoFiles(model);
    await mkdir(folder, { recursive: true });
    for (const [name, text] of Object.entries(files)) await writeFile(path.join(folder, name), text);
    return Object.keys(files);
}
