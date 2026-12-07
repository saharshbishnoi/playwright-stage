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
            { do: 'fill', target: { by: 'label', text: 'Email' }, text: '', env: 'DEMO_USERNAME' },
            { do: 'fill', target: { by: 'label', text: 'Note' }, text: "it's Sam" },
            { do: 'fill', target: { by: 'label', text: 'Password' }, text: '', env: 'DEMO_PASSWORD' },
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
    assert.match(spec, /page\.getByLabel\('Note', \{ exact: true \}\)\.fill\('it\\'s Sam'\);/);
    assert.match(spec, /getByRole\('button', \{ name: 'Sign in', exact: true \}\)\.click\(\);\n    await page\.pause\(\);/);
    assert.match(spec, /\/\/ Stage 2: Search\n    await page\.keyboard\.press\('Control\+K'\);/);
    assert.match(spec, /page\.locator\('#basket > a'\)\.click\(\);\n    await page\.pause\(\);\n\}\);/);
    assert.equal(spec.match(/^    await page\.pause\(\);$/gm).length, 3);
});

test('the user name and password are read from the environment when the demo runs', () => {
    const files = demoFiles(model);
    const spec = files['demo.spec.ts'];
    assert.match(spec, /getByLabel\('Email', \{ exact: true \}\)\.fill\(process\.env\.DEMO_USERNAME \|\| ''\);/);
    assert.match(spec, /getByLabel\('Password', \{ exact: true \}\)\.fill\(process\.env\.DEMO_PASSWORD \|\| ''\);/);
    assert.match(spec, /for \(const name of \['DEMO_USERNAME', 'DEMO_PASSWORD'\]\)/, 'a missing one is reported before the demo starts');
    assert.match(files['README.md'], /\$env:DEMO_USERNAME = 'your user name'\n\$env:DEMO_PASSWORD = 'your password'/);
    assert.equal(stepLabel(model.stages[0].steps[2]), 'Type DEMO_PASSWORD into Password');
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

test('a random key is made at the start of each run and typed wherever it stands', () => {
    const order = { kind: 'digits', length: 6, id: 7 };
    const spec = demoFiles({
        name: 'Keys', url: 'http://shop.test/', options: defaults(),
        stages: [{ name: 'Order', steps: [
            { do: 'fill', target: { by: 'label', text: 'Order' }, text: 'order-{key}', random: order },
            { do: 'fill', target: { by: 'label', text: 'Email' }, text: '{key}@example.com', random: { kind: 'letters', length: 8, id: 9 } },
        ] }],
        tail: [{ do: 'fill', target: { by: 'label', text: 'Find' }, text: '{key}', random: order }],
    })['demo.spec.ts'];
    assert.match(spec, /function randomKey\(kind: string, length: number\) \{/);
    assert.match(spec, /\/\/ A random key: digits only, or small letters and digits\./, 'its comment comes with it');
    assert.match(spec, /const key1 = randomKey\('digits', 6\);   \/\/ 6 digits\n    const key2 = randomKey\('letters', 8\);/);
    assert.match(spec, /getByLabel\('Order', \{ exact: true \}\)\.fill\(`order-\$\{key1\}`\);/);
    assert.match(spec, /getByLabel\('Email', \{ exact: true \}\)\.fill\(`\$\{key2\}@example\.com`\);/);
    assert.match(spec, /getByLabel\('Find', \{ exact: true \}\)\.fill\(`\$\{key1\}`\);/, 'the same key again, not another');
    assert.equal(stepLabel({ do: 'fill', target: { by: 'label', text: 'Order' }, text: 'order-{key}', random: order }), 'Type “order-‹6 digits›”');
    assert.doesNotMatch(demoFiles(model)['demo.spec.ts'], /randomKey/, 'a demo with no key has nothing of keys in it');
});

test('a thing with more than one way to find it is exported with them all, for the helper to choose among', () => {
    const several = {
        name: 'Ways', url: 'http://shop.test/', options: defaults(), stages: [],
        tail: [
            { do: 'click', target: { by: 'role', text: '', role: 'button', name: 'Add', also: [{ by: 'text', text: 'Add' }, { by: 'css', text: '#add' }] } },
            { do: 'fill', target: { by: 'label', text: 'Name', also: [{ by: 'css', text: 'input[name="n"]' }] }, text: 'tea' },
            { do: 'click', target: { by: 'text', text: 'Only one way' } },
        ],
    };
    const files = demoFiles(several);
    const spec = files['demo.spec.ts'];
    assert.match(spec, /import \{ test, oneOf \} from '\.\/demo-helper';/);
    assert.ok(spec.includes("await oneOf(page.getByRole('button', { name: 'Add', exact: true }), page.getByText('Add', { exact: true }), page.locator('#add')).click();"));
    assert.ok(spec.includes("await oneOf(page.getByLabel('Name', { exact: true }), page.locator('input[name=\"n\"]')).fill('tea');"));
    assert.ok(spec.includes("await page.getByText('Only one way', { exact: true }).click();"), 'a thing with one way is written plainly');
    assert.match(files['demo-helper.ts'], /export const oneOf = \(\.\.\.ways\) => anyOf\(ways, FEEL\.patience\);/);
    assert.match(files['demo-helper.ts'], /\/\/ One thing, by whichever of several ways finds it and nothing else\./);
    assert.match(files['demo-helper.ts'], /function anyOf\(ways, wait\) \{/);

    // Without failing softly there is no patience to go by, and a demo with one way to everything has none of this.
    several.options.features.failSoftly = false;
    assert.match(demoFiles(several)['demo-helper.ts'], /anyOf\(ways, 8000\)/);
    const plain = demoFiles(model);
    assert.doesNotMatch(plain['demo.spec.ts'] + plain['demo-helper.ts'], /oneOf|anyOf/);
});
