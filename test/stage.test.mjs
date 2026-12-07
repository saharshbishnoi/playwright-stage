// The stage without its window: use the test site as a presenter would, name stages, play
// the preview, and export. The page is an ordinary Playwright page, with no window.
//
// It needs a browser. STAGE_BROWSER names one (chrome, msedge or chromium) or gives the
// path of one; otherwise Chrome, then Edge, then Playwright's own is tried.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { Stage } from '../src/stage.mjs';
import { startSite } from './site.mjs';

let site;
let browser;
let stage;
let page;
let out;

before(async () => {
    site = await startSite();
    out = await mkdtemp(path.join(os.tmpdir(), 'stage-test-'));
    for (const named of process.env.STAGE_BROWSER ? [process.env.STAGE_BROWSER] : ['chrome', 'msedge', 'chromium']) {
        const which = /[\\/]/.test(named) ? { executablePath: named } : { channel: named === 'chromium' ? undefined : named };
        browser = await chromium.launch(which).catch(() => null);
        if (browser) break;
    }
    assert.ok(browser, 'a browser could be opened');
    const context = await browser.newContext();
    page = await context.newPage();
    // A host with no window: nothing to draw, no picture, and a browser context to clean.
    const host = {
        page, show() {}, picture: async () => '', clean: () => context.clearCookies(), focus() {}, reveal() {}, fullScreen() {},
        // In place of the computer's file windows: one remembered text.
        save: async (text) => { host.file = text; return 'kept.stage.json'; },
        open: async () => host.file || '',
        // In place of pictures and a film: a note of what was asked for.
        shots: [],
        snap: async (file) => { host.shots.push(path.relative(out, file)); },
        film: async ({ video, clips, gifs }) => {
            host.shots.push(`film ${path.relative(out, video)}${clips ? ' +clips' : ''}${gifs ? ' +gifs' : ''}`);
            let made = 0;
            return {
                clip(base) { if (base) { made++; host.shots.push(`clip ${path.relative(out, base)}`); } },
                stop: async () => { host.shots.push('cut'); return { video: 'demo.mp4', clips: clips ? made : 0, gifs: gifs ? made : 0 }; },
            };
        },
    };
    stage = new Stage({ host, out });
    await stage.attach();
    await stage.handle({ type: 'open', url: site.url });
});

after(async () => {
    stage.close();
    await browser.close();
    site.close();
    await rm(out, { recursive: true, force: true });
});

const settle = () => page.waitForTimeout(150);   // long enough for what was done to be told to the stage
const kinds = (steps) => steps.map((step) => step.do);

// Play the preview through, pressing Right Arrow whenever it waits. Says where it waited.
async function playThrough() {
    const playing = stage.play();
    const waitedAt = [];
    while (stage.mode !== 'playing') await new Promise((soon) => setTimeout(soon, 20));
    while (stage.mode === 'playing') {
        const noted = await page.locator('[data-demo="note"]').count().catch(() => 0);
        if (stage.at && stage.at.waiting && !waitedAt.includes(stage.at.stage)) waitedAt.push(stage.at.stage);
        if (noted || (stage.at && stage.at.waiting)) await page.keyboard.press('ArrowRight').catch(() => {});
        await new Promise((soon) => setTimeout(soon, 120));
    }
    await playing;
    return waitedAt;
}

test('opening an address starts recording', () => {
    assert.equal(stage.mode, 'recording');
    assert.equal(stage.url, site.url);
    assert.equal(stage.view().address, site.url);
});

test('typing is one step, and adding a stage takes the steps so far', async () => {
    await page.getByPlaceholder('What do we need?').click();
    await page.keyboard.type('milk');
    await page.keyboard.press('Enter');
    await settle();
    assert.deepEqual(kinds(stage.tail), ['fill', 'press'], 'the click into the field and four keys became one fill');
    assert.equal(stage.tail[0].text, 'milk');

    await stage.handle({ type: 'addStage', name: 'Add milk' });
    assert.equal(stage.stages[0].name, 'Add milk');
    assert.deepEqual(kinds(stage.stages[0].steps), ['fill', 'press']);
    assert.deepEqual(stage.tail, []);
});

test('clicks are found the way Playwright finds things', async () => {
    await page.getByLabel('Urgent').check();
    await page.getByPlaceholder('What do we need?').fill('eggs');
    await page.getByRole('button', { name: 'Add' }).click();
    await settle();
    await stage.handle({ type: 'addStage', name: 'Add eggs' });
    // Each is found the plainest way that Playwright itself says holds, with the other ways that hold kept in reserve.
    for (let tries = 0; tries < 40 && !stage.stages[1].steps.every((step) => step.target.also); tries++) await page.waitForTimeout(50);
    assert.deepEqual(stage.stages[1].steps.map((s) => s.target), [
        { by: 'role', text: '', role: 'checkbox', name: 'Urgent', also: [{ by: 'css', text: '#urgent' }] },
        { by: 'placeholder', text: 'What do we need?', also: [{ by: 'role', text: '', role: 'textbox', name: 'What do we need?' }, { by: 'css', text: '#what' }] },
        { by: 'role', text: '', role: 'button', name: 'Add', also: [{ by: 'text', text: 'Add' }, { by: 'css', text: '#add' }] },
    ]);
});

test('a user name and password are kept out of the recording', async () => {
    await stage.handle({ type: 'open', url: `${site.url}signin.html` });
    await page.getByLabel('Email').fill('typed@example.com');
    await page.getByLabel('Password').fill('typed-secret');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await settle();
    assert.deepEqual(stage.tail.map((s) => [s.do, s.env || '', s.text ?? '']), [
        ['goto', '', ''], ['fill', 'DEMO_USERNAME', ''], ['fill', 'DEMO_PASSWORD', ''], ['click', '', ''],
    ]);
    assert.deepEqual(stage.view().env.map((one) => one.name), ['DEMO_USERNAME', 'DEMO_PASSWORD']);
    assert.doesNotMatch(JSON.stringify(stage.view()), /typed-secret|typed@example/, 'the panels are never told what was typed');
});

test('numbers stay within bounds, and only the ones shown can be changed', async () => {
    await stage.handle({ type: 'feature', id: 'keyBadges', on: false });
    assert.equal(stage.options.features.keyBadges, false);
    await stage.handle({ type: 'setting', key: 'rest', value: 999999 });
    assert.equal(stage.options.settings.rest, 5000);
    await stage.handle({ type: 'setting', key: 'keys', value: ['a'] });
    assert.deepEqual(stage.options.settings.keys, ['ArrowRight', 'PageDown']);
    await stage.handle({ type: 'setting', key: 'rest', value: 550 });
});

test('the preview plays every step, reads sign-in details live, and leaves the page clean', async () => {
    stage.options.settings.pace = 4;
    process.env.DEMO_USERNAME = 'from-env@example.com';   // set: used in place of what was typed
    delete process.env.DEMO_PASSWORD;                      // not set: what was typed is used
    const waitedAt = await playThrough();
    delete process.env.DEMO_USERNAME;
    assert.deepEqual(waitedAt, [0, 1, 2]);
    const steps = [...stage.stages.flatMap((s) => s.steps), ...stage.tail];
    assert.ok(steps.every((step) => step.state === 'ok'), 'every step found its target');
    assert.equal(await page.locator('#who').innerText(), 'Signed in as from-env@example.com with a password of 12 characters');
    assert.equal(await page.locator('[data-demo]').count(), 0, 'nothing of the preview is left on the page');
    assert.equal(stage.mode, 'idle');
});

test('a step that cannot find its target is marked and says why, and the preview goes on', async () => {
    const step = stage.stages[1].steps[2];
    const sure = step.target;
    step.target = { by: 'role', text: '', role: 'button', name: 'Nowhere' };   // no button of that name, and no other way to find it
    stage.options.settings.patience = 500;
    await playThrough();
    assert.equal(step.state, 'missed');
    assert.equal(stage.view().stages[1].steps[2].why, 'nothing on the page fit these words in time');
    assert.equal(stage.tail.at(-1).state, 'ok', 'the steps after it were still played');
    step.target = sure;
});

test('a stage played alone plays just its steps, on the site as it is', async () => {
    await page.goto(site.url);   // somewhere the second stage can be played: the list is empty
    await stage.handle({ type: 'play', id: stage.stages[1].id });
    assert.equal(stage.at.stage, 1, 'from the first moment, it is this stage that is marked as playing, not the first');
    while (stage.mode === 'playing') await new Promise((soon) => setTimeout(soon, 50));   // nothing is pressed: it ends by itself
    const states = (steps) => steps.map((step) => step.state);
    assert.ok(states(stage.stages[0].steps).every((state) => state === ''), 'the stage before it was not played');
    assert.ok(states(stage.stages[1].steps).every((state) => state === 'ok'), 'the stage itself was');
    assert.ok(states(stage.tail).every((state) => state === ''), 'nor was what comes after it');
    assert.deepEqual(await page.locator('li').allInnerTexts(), ['eggs (urgent)'], 'the site has only what this stage did to it');
    assert.equal(page.url(), site.url, 'and was not taken back to the start');
    assert.equal(await page.locator('[data-demo]').count(), 0, 'nothing of the preview is left on the page');

    // Played again, it goes on from where the site now is.
    await stage.handle({ type: 'play', id: stage.stages[1].id });
    while (stage.mode === 'playing') await new Promise((soon) => setTimeout(soon, 50));
    assert.equal(await page.locator('li').count(), 2);

    // A stage that is not there plays nothing: never the whole demo by mistake.
    await stage.handle({ type: 'play', id: 987654 });
    assert.equal(stage.mode, 'idle');
});

test('with Instant switched on, the preview plays through with nobody at the keys', async () => {
    await stage.handle({ type: 'feature', id: 'instant', on: true });
    await stage.play();   // nothing is pressed: it does not wait at any stage, nor at the end
    await stage.handle({ type: 'feature', id: 'instant', on: false });
    const steps = [...stage.stages.flatMap((s) => s.steps), ...stage.tail];
    assert.ok(steps.every((step) => step.state === 'ok'), 'every step was played');
    assert.equal(stage.mode, 'idle');
    assert.equal(await page.locator('[data-demo]').count(), 0, 'nothing of the preview is left on the page');
});

test('pictures and a video are made in one run through, with nobody at the keys', async () => {
    await stage.handle({ type: 'name', name: 'Shopping' });
    stage.options.settings.pace = 4;
    await stage.film();   // nothing is pressed: each stage is held a moment, not waited at
    assert.deepEqual(stage.host.shots, [
        `film ${path.join('Shopping', 'demo')} +clips +gifs`,
        `clip ${path.join('Shopping', 'clips', '01 Add milk')}`,
        path.join('Shopping', 'pictures', '01 Add milk.png'),
        `clip ${path.join('Shopping', 'clips', '02 Add eggs')}`,
        path.join('Shopping', 'pictures', '02 Add eggs.png'),
        `clip ${path.join('Shopping', 'clips', '03 The end')}`,
        path.join('Shopping', 'pictures', '03 The end.png'),
        'cut',
    ]);
    assert.match(stage.say, /^Saved 3 pictures, demo\.mp4, 3 clips and 3 GIFs to /);

    // Without a video or a GIF of each stage: the pictures and the video of it all.
    stage.host.shots.length = 0;
    await stage.film({ clips: false, gifs: false });
    assert.equal(stage.host.shots[0], `film ${path.join('Shopping', 'demo')}`);
    assert.match(stage.say, /^Saved 3 pictures and demo\.mp4 to /);
    const steps = [...stage.stages.flatMap((s) => s.steps), ...stage.tail];
    assert.ok(steps.every((step) => step.state === 'ok'), 'every step was played');
    assert.equal(stage.mode, 'idle');
});

test('the export has only what was chosen, and nothing that was typed to sign in', async () => {
    await stage.handle({ type: 'name', name: 'Shopping' });
    const folder = await stage.export();
    assert.equal(folder, path.join(out, 'Shopping'));
    const spec = await readFile(path.join(folder, 'demo.spec.ts'), 'utf8');
    assert.match(spec, /\/\/ Stage 1: Add milk/);
    assert.match(spec, /getByLabel\('Email', \{ exact: true \}\)[^\n]*\.fill\(process\.env\.DEMO_USERNAME \|\| ''\);/);
    const helper = await readFile(path.join(folder, 'demo-helper.ts'), 'utf8');
    assert.doesNotMatch(helper, /keyBadges/, 'key badges were switched off');
    assert.match(helper, /async function smoothScroll\(/);
    const written = (await readdir(folder, { withFileTypes: true })).filter((one) => one.isFile()).map((one) => one.name);   // not the folder of pictures
    for (const file of written) {
        assert.doesNotMatch(await readFile(path.join(folder, file), 'utf8'), /typed-secret|typed@example/, `${file} holds no sign-in details`);
    }
});

test('a saved demo opens again as it was, without what was typed to sign in', async () => {
    await stage.handle({ type: 'save' });
    const file = stage.host.file;
    assert.doesNotMatch(file, /typed-secret|typed@example/);
    const before = stage.saved();

    await stage.handle({ type: 'startOver' });
    assert.equal(stage.stages.length, 0);
    await stage.handle({ type: 'load' });
    assert.deepEqual(stage.saved(), before);
    assert.equal(stage.mode, 'idle');
    assert.equal(page.url(), site.url, 'the stage shows where the demo starts');
});

test('a file that is not a demo, or has things in it that are not steps, does no harm', async () => {
    const before = stage.saved();
    await stage.load('not a demo at all');
    assert.match(stage.say, /not a Playwright Stage demo/);
    assert.deepEqual(stage.saved(), before);

    await stage.load(JSON.stringify({ app: 'playwright-stage', url: site.url, name: 'Odd', stages: [{ name: 'One', thumb: 'javascript:alert(1)', steps: [
        { do: 'click', target: { by: 'css', text: '#add' }, extra: 'dropped' },
        { do: 'run', command: 'anything' },
        { do: 'click' },
    ] }], options: { features: { pointer: 'yes' }, settings: { rest: 1e9, keys: ['a'] } } }));
    assert.deepEqual(stage.stages[0].steps.map(({ id, ...step }) => step), [{ do: 'click', target: { by: 'css', text: '#add' } }]);
    assert.equal(stage.stages[0].thumb, '');
    assert.equal(stage.options.features.pointer, true);
    assert.equal(stage.options.settings.rest, 5000);
    assert.deepEqual(stage.options.settings.keys, ['ArrowRight', 'PageDown']);
});

test('a random key is typed while recording, and a new one each time the demo plays', async () => {
    await stage.handle({ type: 'startOver' });
    await stage.handle({ type: 'record' });
    assert.equal(stage.mode, 'recording');
    await page.goto(site.url);

    // With the keyboard in no field, nothing is recorded and the panel says what to do.
    await stage.handle({ type: 'key', kind: 'digits', length: 6 });
    assert.match(stage.say, /Click into a field/);
    assert.deepEqual(stage.tail, []);
    assert.equal(stage.view().keyAgain, false);

    await page.getByPlaceholder('What do we need?').click();
    await page.keyboard.type('box ');
    await stage.handle({ type: 'key', kind: 'digits', length: 6 });
    const typed = await page.getByPlaceholder('What do we need?').inputValue();
    assert.match(typed, /^box [1-9]\d{5}$/, 'the key is typed on the stage, after what was there');
    await page.getByRole('button', { name: 'Add' }).click();
    await page.getByPlaceholder('What do we need?').click();
    await stage.handle({ type: 'key', again: true });
    assert.equal(await page.getByPlaceholder('What do we need?').inputValue(), typed.slice(4), 'the same key again');
    await page.getByRole('button', { name: 'Add' }).click();
    await settle();

    const [first, , again] = stage.tail;
    assert.deepEqual(kinds(stage.tail), ['fill', 'click', 'fill', 'click']);
    assert.equal(first.text, 'box {key}');
    assert.deepEqual({ kind: first.random.kind, length: first.random.length }, { kind: 'digits', length: 6 });
    assert.equal(again.text, '{key}');
    assert.equal(again.random.id, first.random.id, 'both steps type the one key');
    assert.equal(stage.view().tail[0].label, 'Type “box ‹6 digits›”');
    assert.doesNotMatch(JSON.stringify(stage.saved()), new RegExp(typed.slice(4)), 'the key itself is not kept: each run makes its own');
    await stage.handle({ type: 'addStage', name: 'Add a box' });

    // Played, the two steps type one new key between them.
    stage.options.settings.pace = 4;
    await playThrough();
    const [box, alone] = await page.locator('li').allInnerTexts();
    assert.match(alone, /^[1-9]\d{5}$/);
    assert.equal(box, `box ${alone}`);
    assert.notEqual(alone, typed.slice(4), 'not the key that was typed while recording');

    // Saved and opened again, the key is still a key; letters and digits are another kind.
    await stage.load(JSON.stringify(stage.saved()));
    assert.deepEqual(stage.stages[0].steps[0].random, first.random);
    await stage.handle({ type: 'record' });
    await page.getByPlaceholder('What do we need?').click();
    await stage.handle({ type: 'key', kind: 'letters', length: 99 });
    assert.match(await page.getByPlaceholder('What do we need?').inputValue(), /^[a-z][a-z0-9]{31}$/, 'never longer than 32');
    await settle();
    assert.ok(stage.tail.at(-1).random.id > first.random.id, 'a new key is not taken for one the demo came with');
});
