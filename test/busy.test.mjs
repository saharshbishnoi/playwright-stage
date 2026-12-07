// Playing back on a page that makes it hard: the same button in every row, a button with
// words Playwright does not count, a part of the page that keeps itself to itself, and a
// button that does nothing until the page has heard from its server.
//
// It needs a browser, as stage.test.mjs does: STAGE_BROWSER names one or gives its path.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { anyOf } from '../src/kit.mjs';
import { Stage } from '../src/stage.mjs';
import { stepCode } from '../src/steps.mjs';
import { startSite } from './site.mjs';

let site;
let browser;
let stage;
let page;

before(async () => {
    site = await startSite();
    for (const named of process.env.STAGE_BROWSER ? [process.env.STAGE_BROWSER] : ['chrome', 'msedge', 'chromium']) {
        const which = /[\\/]/.test(named) ? { executablePath: named } : { channel: named === 'chromium' ? undefined : named };
        browser = await chromium.launch(which).catch(() => null);
        if (browser) break;
    }
    assert.ok(browser, 'a browser could be opened');
    const context = await browser.newContext();
    page = await context.newPage();
    stage = new Stage({ host: { page, show() {}, picture: async () => '', clean: () => context.clearCookies(), focus() {}, reveal() {}, fullScreen() {} } });
    await stage.attach();
    await stage.handle({ type: 'open', url: `${site.url}busy.html` });
    await page.waitForLoadState('networkidle');   // the page has heard from its server: every button works
    stage.options.settings.pace = 4;
});

after(async () => {
    stage.close();
    await browser.close();
    site.close();
});

const said = () => page.locator('#said').innerText();
// Wait until Playwright has been asked about the last thing touched, and its answer taken.
async function settled() {
    for (let tries = 0; tries < 40; tries++) {
        await page.waitForTimeout(50);
        const last = stage.tail.at(-1);
        if (last && last.target && last.target !== last.seen) return last;
    }
    return stage.tail.at(-1);
}
// Play the whole demo through, pressing Right Arrow wherever it waits.
async function playThrough() {
    const playing = stage.play();
    while (stage.mode === 'playing') {
        if (stage.at && stage.at.waiting) await page.keyboard.press('ArrowRight').catch(() => {});
        if (await page.locator('[data-demo="note"]').count().catch(() => 0)) await page.keyboard.press('ArrowRight').catch(() => {});
        await new Promise((soon) => setTimeout(soon, 100));
    }
    await playing;
}

test('one of several alike is found by the row it is in, wherever that row has gone', async () => {
    await page.getByRole('row', { name: 'Green tea' }).getByRole('button', { name: 'Edit' }).click();
    const step = await settled();
    assert.equal(await said(), 'Editing Green tea');
    // Found by its row and by nothing else: its place in the table is not kept in reserve, for the rows may move.
    assert.deepEqual(step.target, { by: 'role', text: '', role: 'button', name: 'Edit', in: { css: 'tr', has: 'Green tea' } });
    assert.equal(stepCode(step), "await page.locator('tr').filter({ hasText: 'Green tea' }).getByRole('button', { name: 'Edit', exact: true }).click();");
    assert.equal(stage.view().tail.at(-1).label, 'Click Edit (Green tea)');

    // Played with the rows in another order, it is still the Green tea row that is edited.
    await stage.handle({ type: 'record' });
    stage.tail.unshift({ id: 9001, do: 'click', target: { by: 'role', text: '', role: 'button', name: 'Sort by name' } });
    await playThrough();
    assert.deepEqual(stage.tail.map((one) => one.state), ['ok', 'ok']);
    assert.equal(await said(), 'Editing Green tea');
    assert.equal(await page.locator('tbody tr').nth(2).locator('td').first().innerText(), 'Green tea', 'the row had moved to the end');
    stage.tail.length = 0;
});

test('Playwright is asked which ways hold: words it does not count are not relied on', async () => {
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    await stage.handle({ type: 'record' });
    await page.locator('#star').click();
    const step = await settled();
    // Reading the page from inside, the button is called "★ Star"; to Playwright it is "Star", and by the
    // first name nothing would be found. Playwright's own name for it is the one kept.
    assert.equal(step.seen.name, '★ Star');
    assert.equal(await page.getByRole('button', { name: '★ Star', exact: true }).count(), 0);
    assert.deepEqual({ by: step.target.by, role: step.target.role, name: step.target.name }, { by: 'role', role: 'button', name: 'Star' });
    assert.equal(stage.view().tail.at(-1).label, 'Click Star');

    // Inside a part of the page that keeps itself to itself, where only Playwright can see.
    await page.getByRole('button', { name: 'Inside' }).click();
    const inside = await settled();
    assert.equal(await said(), 'Inside pressed');
    assert.deepEqual({ by: inside.target.by, role: inside.target.role, name: inside.target.name }, { by: 'role', role: 'button', name: 'Inside' });

    await stage.handle({ type: 'record' });
    await playThrough();
    assert.deepEqual(stage.tail.map((one) => one.state), ['ok', 'ok']);
    assert.equal(await said(), 'Inside pressed');
});

test('when the first way stops holding another is used, and a step that misses says why', async () => {
    const [star] = stage.tail;
    assert.ok(star.target.also.length >= 1, 'there are other ways to find it');
    const first = { ...star.target };
    Object.assign(star.target, { by: 'text', text: 'No such words' });
    stage.options.settings.patience = 2500;
    await playThrough();
    assert.equal(star.state, 'ok', 'found another way');
    assert.equal(await said(), 'Inside pressed');

    // With no way left, and with a way that fits three things: each says what went wrong.
    stage.options.settings.patience = 600;
    star.target = { by: 'text', text: 'No such words' };
    stage.tail[1].target = { by: 'role', text: '', role: 'button', name: 'Edit' };
    await playThrough();
    assert.deepEqual(stage.view().tail.map((one) => [one.state, one.why]), [
        ['missed', 'nothing on the page fit these words in time'],
        ['missed', '3 things on the page fit these words: it has to be one'],
    ]);
    assert.doesNotMatch(JSON.stringify(stage.saved()), /"why"|"seen"|"mark"|"state"/, 'none of that is kept with the demo');
    star.target = first;
    stage.tail.length = 0;
});

test('with Wait for the app, a step waits until the app has heard from its server', async () => {
    // Late does nothing until the page has its answer, which takes most of a second.
    stage.tail.push({ id: 9002, do: 'click', target: { by: 'role', text: '', role: 'button', name: 'Late' } });
    stage.options.settings.patience = 5000;
    stage.options.features.steady = false;
    await playThrough();
    assert.equal(stage.tail[0].state, 'ok');
    assert.equal(await said(), 'Nothing yet', 'pressed too soon, it did nothing: the step went through, the demo did not');

    stage.options.features.steady = true;
    await playThrough();
    assert.equal(await said(), 'Late pressed');

    // Played again and again, nothing of the waiting is left listening on the page.
    const listening = page.listenerCount('request');
    await playThrough();
    assert.equal(page.listenerCount('request'), listening);
});

test('things are found by what they say of themselves, not by where they stand', async () => {
    stage.tail.length = 0;
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    if (stage.mode !== 'recording') await stage.handle({ type: 'record' });

    // Fields with no label of their own, in a form that Enter sends.
    await page.locator('#who input[type="text"]').click();
    await page.keyboard.type('sam');
    await page.locator('#who input[type="password"]').click();
    await page.keyboard.type('typed-secret');
    await page.keyboard.press('Enter');
    await settled();
    // Enter sends the form by pressing its button for you: the key is a step, the press it made is not.
    assert.deepEqual(stage.tail.map((step) => [step.do, step.target.text]), [
        ['fill', 'input[type="text"]'], ['fill', 'input[type="password"]'], ['press', 'input[type="password"]'],
    ]);

    // A card that is one big link with far too many words to go by: found by the heading that was pressed.
    await page.getByRole('heading', { name: 'Kitchen orders' }).click();
    const card = await settled();
    assert.deepEqual({ by: card.target.by, role: card.target.role, name: card.target.name }, { by: 'role', role: 'heading', name: 'Kitchen orders' });
    assert.ok(card.target.also.some((way) => way.text === 'a[href="#kitchen"]'), 'and, in reserve, by where the link goes');

    // A link with a count in it for the eye only: by the name Playwright gives it, which the count is not part of.
    await page.locator('#check').click();
    const check = await settled();
    assert.deepEqual({ by: check.target.by, role: check.target.role, name: check.target.name }, { by: 'role', role: 'link', name: '2 Check' });

    // A list with no label: by its first choice.
    await page.locator('#kind').selectOption('table');
    const kind = await settled();
    assert.deepEqual({ by: kind.target.by, text: kind.target.text, in: kind.target.in }, { by: 'css', text: ':scope', in: { css: 'select', has: 'Any kind' } });
    assert.equal(stage.view().tail.at(-1).label, 'Choose table in Any kind');

    // One of two links of the same name: by where it goes.
    await page.getByRole('link', { name: 'Reports' }).nth(1).click();
    const reports = await settled();
    assert.equal(reports.target.text, 'a[href="#reports-mine"]');

    // None of it is by position, and played back it all does what it did.
    const byPlace = stage.tail.filter((step) => step.target.by === 'css' && /nth-of-type|>/.test(step.target.text));
    assert.deepEqual(byPlace.map((step) => step.target.text), []);
    await stage.handle({ type: 'record' });
    stage.options.settings.patience = 5000;
    await playThrough();
    assert.deepEqual(stage.tail.map((step) => step.state), Array(stage.tail.length).fill('ok'));
    assert.deepEqual(await page.evaluate(() => window.heard), ['Signed in as sam', 'Went to #kitchen', 'Went to #check', 'kind: table', 'Went to #reports-mine']);
    assert.doesNotMatch(JSON.stringify(stage.saved()), /typed-secret/);
});

test('the exported demo chooses among the ways to a thing as the preview does', async () => {
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    // The first way finds nothing, the second three things, the third the one thing meant.
    await anyOf([page.getByText('No such words'), page.getByRole('button', { name: 'Edit' }), page.locator('#star')], 2400).click();
    assert.equal(await said(), 'Starred');
    // The first way is taken at once when it holds, and typing, choosing and the rest go the same way.
    const began = Date.now();
    await anyOf([page.locator('#kind'), page.locator('#origin')], 5000).selectOption('file');
    assert.equal(await said(), 'kind: file');
    assert.ok(Date.now() - began < 1000, 'no waiting when the first way holds');
    // With no way that holds, the first says so as Playwright would.
    await assert.rejects(anyOf([page.getByText('No such words'), page.getByText('Nor these')], 300).click({ timeout: 300 }), /Timeout 300ms exceeded/);
});

test('pointing that opens a menu, dragging, and what is done in a frame are recorded and played', async () => {
    stage.tail.length = 0;
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    if (stage.mode !== 'recording') await stage.handle({ type: 'record' });
    const last = () => stage.tail.at(-1);
    const told = () => stage.tail.map((step) => step.do);

    // A menu shown by a style only while the mouse is on it: the pointing is a step before the press.
    await page.getByRole('button', { name: 'File' }).hover();
    await page.getByRole('button', { name: 'Export as CSV' }).click();
    await settled();
    assert.deepEqual(stage.view().tail.map((step) => step.label), ['Point at File', 'Click Export as CSV']);
    // And one opened by the page's own script.
    await page.getByRole('button', { name: 'Tools' }).hover();
    await page.getByRole('button', { name: 'Clear the cache' }).click();
    await settled();
    assert.deepEqual(stage.view().tail.slice(2).map((step) => step.label), ['Point at Tools', 'Click Clear the cache']);
    // Pressing a thing that needed no pointing adds none.
    await page.locator('#star').click();
    await settled();
    assert.deepEqual(told(), ['hover', 'click', 'hover', 'click', 'click']);

    // Dragged the browser's own way, and by a knob that follows the mouse.
    await page.locator('#fruit li', { hasText: 'Plums' }).dragTo(page.locator('#fruit li', { hasText: 'Apples' }));
    await settled();
    assert.equal(await said(), 'Moved Plums before Apples');
    assert.equal(stage.view().tail.at(-1).label, 'Drag Plums to Apples');
    await page.locator('#knob').scrollIntoViewIfNeeded();
    const knob = await page.locator('#knob').boundingBox();
    await page.mouse.move(knob.x + 10, knob.y + 10);
    await page.mouse.down();
    await page.mouse.move(knob.x + 80, knob.y + 10, { steps: 4 });
    await page.mouse.move(knob.x + 142, knob.y + 10, { steps: 4 });
    await page.mouse.up();
    await settled();
    assert.equal(await said(), 'Slid to 60');
    assert.equal(last().do, 'drag');
    assert.deepEqual(told().slice(5), ['drag', 'drag'], 'the press that ends a drag is not a step of its own');
    // Picking out words with the mouse is not dragging.
    await page.locator('h1').scrollIntoViewIfNeeded();
    const heading = await page.locator('h1').boundingBox();
    await page.mouse.move(heading.x + 2, heading.y + 10);
    await page.mouse.down();
    await page.mouse.move(heading.x + 90, heading.y + 10, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    assert.equal(told().filter((did) => did === 'drag').length, 2, 'no drag was told of');
    await page.mouse.click(5, 5);
    await page.waitForTimeout(150);
    stage.tail.length = 7;   // the presses that picked the words out and let them go are not part of this

    // In a frame within the page: found through the frame, by its name.
    const frame = page.frameLocator('iframe[name="inner"]');
    await frame.getByLabel('Note').click();
    await page.keyboard.type('hello');
    await frame.getByRole('button', { name: 'Send the note' }).click();
    for (let tries = 0; tries < 40 && told().length < 9; tries++) await page.waitForTimeout(50);
    await settled();
    assert.equal(await said(), 'The frame said: Note: hello');
    assert.deepEqual(told().slice(7), ['fill', 'click']);
    assert.deepEqual(stage.tail.slice(7).map((step) => step.target.frame), [['iframe[name="inner"]'], ['iframe[name="inner"]']]);
    assert.match(stepCode(last()), /page\.frameLocator\('iframe\[name="inner"\]'\)\.getByRole\('button', \{ name: 'Send the note', exact: true \}\)/);

    // Played back, it all does what it did.
    await stage.handle({ type: 'record' });
    stage.options.settings.patience = 5000;
    await playThrough();
    assert.deepEqual(stage.view().tail.map((step) => [step.label, step.state, step.why]).filter((one) => one[1] !== 'ok'), []);
    assert.deepEqual(await page.evaluate(() => window.heard), [
        'Chose Export as CSV', 'Chose Clear the cache', 'Starred', 'Moved Plums before Apples', 'Slid to 60', 'The frame said: Note: hello',
    ]);
    // And it is kept, opened again and exported as it is.
    const kept = stage.saved();
    await stage.load(JSON.stringify(kept));
    assert.deepEqual(stage.saved().tail, kept.tail);
});

test('a click that swaps a field for another is kept, so the field is there to type into', async () => {
    stage.tail.length = 0;
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    if (stage.mode !== 'recording') await stage.handle({ type: 'record' });

    // Pressed, the search box becomes another, with suggestions; the typing goes into that one.
    await page.locator('#look input').click();
    await page.getByRole('combobox', { name: 'Search the shop' }).waitFor();
    await page.keyboard.type('tea');
    const typed = await settled();
    assert.deepEqual(stage.tail.map((step) => step.do), ['click', 'fill'], 'the click is not folded into the typing');
    assert.deepEqual({ by: typed.target.by, role: typed.target.role, name: typed.target.name }, { by: 'role', role: 'combobox', name: 'Search the shop' }, 'the box typed into is the new one');

    // Typing begun before the page has made the swap starts in the first box and goes on in the
    // second: it is one press and one typing all the same.
    stage.tail.length = 0;
    await page.goto(`${site.url}busy.html`);
    await page.waitForLoadState('networkidle');
    await page.locator('#look input').click();
    await page.keyboard.type('t');
    await page.getByRole('combobox', { name: 'Search the shop' }).waitFor();
    await page.keyboard.type('ea');
    await settled();
    assert.deepEqual(stage.tail.map((step) => [step.do, step.text]), [['click', undefined], ['fill', 'tea']]);

    // In a field that stays as it is, the click is still folded into the typing.
    await page.locator('#who input[type="text"]').click();
    await page.keyboard.type('sam');
    await settled();
    assert.deepEqual(stage.tail.map((step) => step.do), ['click', 'fill', 'fill']);

    // Played from a page where nothing has been pressed yet, it all finds its target.
    await stage.handle({ type: 'record' });
    await playThrough();
    assert.deepEqual(stage.tail.map((step) => step.state), ['ok', 'ok', 'ok']);
    assert.equal(await page.evaluate(() => window.heard.filter((words) => words.startsWith('Looking')).at(-1)), 'Looking for tea');
});
