// The whole app, without a window: use the test site as a presenter would, name stages
// with the Insert key, play the preview, and export.
//
// It needs a browser. STAGE_BROWSER names one (chrome, msedge or chromium); otherwise the
// app looks for Chrome, then Edge, then Playwright's own.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Stage } from '../src/stage.mjs';
import { startSite } from './site.mjs';

let site;
let stage;
let page;
let out;

before(async () => {
    site = await startSite();
    out = await mkdtemp(path.join(os.tmpdir(), 'stage-test-'));
    stage = new Stage({ url: site.url, out, channel: process.env.STAGE_BROWSER || '', headless: true });
    await stage.open();
    page = stage.page;
});

after(async () => {
    await stage.close();
    site.close();
    await rm(out, { recursive: true, force: true });
});

const settle = () => page.waitForTimeout(150);   // long enough for what was done to be told to the app
const kinds = (steps) => steps.map((step) => step.do);

test('opening an address starts recording and shows both panels', async () => {
    assert.equal(stage.mode, 'recording');
    assert.equal(stage.url, site.url);
    await assert.doesNotReject(page.frameLocator('#stage-left').getByText('Stages').waitFor());
    await assert.doesNotReject(page.frameLocator('#stage-right').getByRole('button', { name: 'Export demo' }).waitFor());
});

test('typing is one step, and Insert names a stage', async () => {
    await page.getByPlaceholder('What do we need?').click();
    await page.keyboard.type('milk');
    await page.keyboard.press('Enter');
    await settle();
    assert.deepEqual(kinds(stage.tail), ['fill', 'press'], 'the click into the field and four keys became one fill');
    assert.equal(stage.tail[0].text, 'milk');

    await page.keyboard.press('Insert');
    const box = page.frameLocator('#stage-left').getByLabel('Name this stage');
    await box.fill('Add milk');
    await box.press('Enter');
    await settle();
    assert.equal(stage.stages.length, 1);
    assert.equal(stage.stages[0].name, 'Add milk');
    assert.deepEqual(kinds(stage.stages[0].steps), ['fill', 'press']);
    assert.deepEqual(stage.tail, []);
    assert.match(stage.stages[0].thumb, /^data:image\/jpeg/, 'the stage card has a picture of the screen');
});

test('what is typed into a panel is not recorded, and never reaches the site', async () => {
    const right = page.frameLocator('#stage-right');
    await right.getByRole('tab', { name: 'Demo' }).click();
    await right.getByLabel('Name').fill('Shopping');
    await right.getByLabel('Name').press('Enter');
    await settle();
    assert.equal(stage.name, 'Shopping');
    assert.deepEqual(stage.tail, []);
});

test('clicks are found the way Playwright finds things', async () => {
    await page.getByLabel('Urgent').check();
    await page.getByPlaceholder('What do we need?').fill('eggs');
    await page.getByRole('button', { name: 'Add' }).click();
    await settle();
    await stage.handle({ type: 'addStage', name: 'Add eggs' });
    await page.getByRole('link', { name: 'About this list' }).click();
    await page.waitForURL('**/about.html');
    await settle();
    assert.deepEqual(stage.stages[1].steps.map((s) => s.target), [
        { by: 'role', text: '', role: 'checkbox', name: 'Urgent' },
        { by: 'placeholder', text: 'What do we need?' },
        { by: 'role', text: '', role: 'button', name: 'Add' },
    ]);
    assert.deepEqual(stage.tail.map((s) => s.target.name), ['About this list']);
});

test('switches and numbers in the right panel change the options, within bounds', async () => {
    const right = page.frameLocator('#stage-right');
    await right.getByRole('tab', { name: 'Look' }).click();
    await right.getByRole('switch', { name: 'Key badges' }).click();
    await settle();
    assert.equal(stage.options.features.keyBadges, false);
    await stage.handle({ type: 'setting', key: 'rest', value: 999999 });
    assert.equal(stage.options.settings.rest, 5000);
    await stage.handle({ type: 'setting', key: 'keys', value: ['a'] });
    assert.deepEqual(stage.options.settings.keys, ['ArrowRight', 'PageDown'], 'only the numbers shown can be changed');
    await stage.handle({ type: 'setting', key: 'rest', value: 550 });
});

test('the preview plays every step, waits at each stage, and leaves the page clean', async () => {
    stage.options.settings.pace = 4;
    const playing = stage.play();
    const waitedAt = [];
    while (stage.mode !== 'playing') await new Promise((soon) => setTimeout(soon, 20));
    while (stage.mode === 'playing') {
        if (stage.at && stage.at.waiting && !waitedAt.includes(stage.at.stage)) {
            waitedAt.push(stage.at.stage);
            if (stage.at.stage === 0) assert.equal(await page.locator('[data-demo="pointer"]').count(), 1, 'the pointer is on the stage');
            await page.waitForTimeout(100);
            await page.keyboard.press('ArrowRight');
        }
        await new Promise((soon) => setTimeout(soon, 30));
    }
    await playing;
    assert.deepEqual(waitedAt, [0, 1, 2]);
    const steps = [...stage.stages.flatMap((s) => s.steps), ...stage.tail];
    assert.ok(steps.every((step) => step.state === 'ok'), 'every step found its target');
    assert.match(page.url(), /about\.html$/);
    assert.equal(await page.locator('[data-demo]').count(), 0, 'nothing of the preview is left on the page');
    assert.equal(stage.mode, 'idle');
});

test('a step that cannot find its target is marked, and the preview goes on', async () => {
    stage.stages[1].steps[2].target.name = 'Nowhere';
    stage.options.settings.patience = 500;
    const playing = stage.play();
    while (stage.mode !== 'playing') await new Promise((soon) => setTimeout(soon, 20));
    while (stage.mode === 'playing') {
        // Right Arrow moves on from a stage, and from the note about the skipped step.
        const noted = await page.locator('[data-demo="note"]').count().catch(() => 0);
        if (noted || (stage.at && stage.at.waiting)) await page.keyboard.press('ArrowRight').catch(() => {});
        await new Promise((soon) => setTimeout(soon, 120));
    }
    await playing;
    assert.equal(stage.stages[1].steps[2].state, 'missed');
    assert.equal(stage.tail[0].state, 'ok', 'the steps after it were still played');
    stage.stages[1].steps[2].target.name = 'Add';
});

test('Export demo writes a folder that only has what was chosen', async () => {
    await page.frameLocator('#stage-right').getByRole('button', { name: 'Export demo' }).click();
    await settle();
    const folder = path.join(out, 'Shopping');
    assert.equal(stage.exported, folder);
    const spec = await readFile(path.join(folder, 'demo.spec.ts'), 'utf8');
    assert.match(spec, /\/\/ Stage 1: Add milk/);
    assert.match(spec, /getByPlaceholder\('What do we need\?', \{ exact: true \}\)\.fill\('milk'\);/);
    const helper = await readFile(path.join(folder, 'demo-helper.ts'), 'utf8');
    assert.doesNotMatch(helper, /keyBadges/, 'key badges were switched off');
    assert.match(helper, /async function smoothScroll\(/);
});
