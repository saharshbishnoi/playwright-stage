// The exported folder: the recording reads as plain Playwright, and no password is written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoFiles, folderName } from '../src/export.mjs';
import { defaults } from '../src/kit.mjs';
import { stepCode, stepLabel } from '../src/steps.mjs';
import { wholeAddress } from '../src/stage.mjs';

const model = {
    name: "Sam's shop",
    url: 'https://shop.example/',
    stages: [
        { name: 'Sign in', steps: [
            { do: 'fill', target: { by: 'label', text: 'Email' }, text: "sam.o'neil@example.com" },
            { do: 'fill', target: { by: 'label', text: 'Password' }, text: '', secret: true },
            { do: 'click', target: { by: 'role', role: 'button', name: 'Sign in' } },
        ] },
        { name: 'Search', steps: [{ do: 'press', key: 'Control+K' }] },
    ],
    tail: [{ do: 'click', target: { by: 'css', text: '#basket > a' } }],
    options: defaults(),
};

test('the recording has every step in order and a pause at the end of each stage', () => {
    const files = demoFiles(model);
    assert.deepEqual(Object.keys(files).sort(),
        ['.gitignore', '.npmrc', 'README.md', 'demo-helper.ts', 'demo.spec.ts', 'package.json', 'playwright.config.ts']);
    const spec = files['demo.spec.ts'];
    assert.match(spec, /import \{ test \} from '\.\/demo-helper';/);
    assert.match(spec, /test\('Sam\\'s shop', async/);
    assert.match(spec, /page\.getByLabel\('Email', \{ exact: true \}\)\.fill\('sam\.o\\'neil@example\.com'\);/);
    assert.match(spec, /getByRole\('button', \{ name: 'Sign in', exact: true \}\)\.click\(\);\n    await page\.pause\(\);/);
    assert.match(spec, /\/\/ Stage 2: Search\n    await page\.keyboard\.press\('Control\+K'\);/);
    assert.match(spec, /page\.locator\('#basket > a'\)\.click\(\);\n    await page\.pause\(\);\n\}\);/);
    assert.equal(spec.match(/^    await page\.pause\(\);$/gm).length, 3);
});

test('a password is asked for when run, never written down', () => {
    const files = demoFiles(model);
    assert.match(files['demo.spec.ts'], /fill\(process\.env\.DEMO_PASSWORD \|\| ''\);/);
    assert.match(files['README.md'], /\$env:DEMO_PASSWORD/);
    assert.equal(stepLabel(model.stages[0].steps[1]), 'Type a password into Password');
});

test('the export asks for one pinned package and nothing else', () => {
    const pack = JSON.parse(demoFiles(model)['package.json']);
    assert.deepEqual(pack.devDependencies, { '@playwright/test': '1.65.2' });
    assert.equal(pack.dependencies, undefined);
    assert.equal(pack.name, 'sam-s-shop');
});

test('names and addresses are made safe and whole', () => {
    assert.equal(folderName('Q4: plan & "review" / final'), 'Q4 plan review final');
    assert.equal(folderName('///'), 'My demo');
    assert.equal(wholeAddress('example.com/shop'), 'https://example.com/shop');
    assert.equal(wholeAddress('localhost:3000'), 'http://localhost:3000');
    assert.equal(wholeAddress('http://intranet/app'), 'http://intranet/app');
    assert.equal(stepCode({ do: 'handover', note: 'choose the file plan.pdf' }),
        'await page.pause();   // by hand: choose the file plan.pdf, then press Right Arrow');
});
