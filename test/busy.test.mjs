// Playing back on a page that makes it hard: the same button in every row, a button with
// words Playwright does not count, a part of the page that keeps itself to itself, and a
// button that does nothing until the page has heard from its server.
//
// It needs a browser, as stage.test.mjs does: STAGE_BROWSER names one or gives its path.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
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
        if (last && last.target && (last.target.also || last.target !== last.seen)) return last;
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
    assert.deepEqual({ ...step.target, also: undefined }, { by: 'role', text: '', role: 'button', name: 'Edit', in: { css: 'tr', has: 'Green tea' }, also: undefined });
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
    // To the recorder the button is called "★ Star"; to Playwright, "Star". By that name nothing would be found.
    assert.equal(step.seen.name, '★ Star');
    assert.notEqual(step.target.by, 'role');
    assert.equal(await page.getByRole('button', { name: '★ Star', exact: true }).count(), 0);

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
