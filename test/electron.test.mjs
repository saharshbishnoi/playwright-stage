// The app in its real window: Electron is started, the test site is used on the stage with
// real mouse and key events, Insert names a stage, the preview plays and the demo exports.
//
// It is skipped where there is no screen to open a window on, or before Electron has been
// fetched (which the first `npm start` does).
//
// To test a standalone build instead of this folder, name its program in STAGE_APP:
//     STAGE_APP="dist/Playwright Stage-Linux-x64/playwright-stage" npm test
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { _electron } from 'playwright-core';
import { startSite } from './site.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fetched = existsSync(path.join(root, 'node_modules', 'electron', 'path.txt'));
const screen = process.platform !== 'linux' || Boolean(process.env.DISPLAY);
const packaged = process.env.STAGE_APP ? path.resolve(process.env.STAGE_APP) : '';
const skip = !screen ? 'there is no screen' : !packaged && !fetched ? 'Electron has not been fetched yet' : false;

test('record, name a stage with Insert, preview and export, in the real window', { skip }, async () => {
    const site = await startSite();
    const out = await mkdtemp(path.join(os.tmpdir(), 'stage-electron-'));
    // As root (in a container) the browser's sandbox cannot start; nowhere else is it turned off.
    // Projects are kept in a folder of the test's own, never among the real ones, and no
    // sign-in details are read from a file of yours.
    const always = [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '--out', out, '--projects', path.join(out, 'projects'), '--env', path.join(out, 'none.env')];
    const launch = (args) => _electron.launch(packaged ? { executablePath: packaged, args } : { args: [root, ...args] });
    let app = await launch([...always, site.url]);
    try {
        await app.firstWindow();
        const find = async (start) => {
            for (let tries = 0; tries < 150; tries++) {
                const found = app.windows().find((one) => one.url().startsWith(start));
                if (found) return found;
                await new Promise((again) => setTimeout(again, 100));
            }
            throw new Error(`no window showing ${start}`);
        };
        const panels = await find('file:');
        const onStage = await find(site.url);
        await panels.getByText('Use the site as you would').waitFor();
        await panels.waitForFunction((url) => document.getElementById('address').value === url, site.url);   // the bar shows where the stage is

        // Real input on the stage, sent through Electron as the mouse and keyboard send it.
        const input = (events) => app.evaluate(async ({ BrowserWindow }, list) => {
            const view = BrowserWindow.getAllWindows()[0].contentView.children[0];
            for (const event of list) {
                view.webContents.sendInputEvent(event);
                await new Promise((next) => setTimeout(next, 40));
            }
        }, events);
        const field = await onStage.getByPlaceholder('What do we need?').boundingBox();
        const at = { x: Math.round(field.x + 30), y: Math.round(field.y + 10), button: 'left', clickCount: 1 };
        await input([{ type: 'mouseDown', ...at }, { type: 'mouseUp', ...at }, ...[...'milk'].map((keyCode) => ({ type: 'char', keyCode }))]);
        await input([{ type: 'keyDown', keyCode: 'Enter' }, { type: 'char', keyCode: '\r' }, { type: 'keyUp', keyCode: 'Enter' }]);
        await panels.getByText('Press Enter').waitFor();

        // Insert on the stage: the key is kept from the site, and the name box opens in the panel.
        await input([{ type: 'keyDown', keyCode: 'Insert' }, { type: 'keyUp', keyCode: 'Insert' }]);
        await panels.locator('#ask.on').waitFor();
        await panels.locator('#ask').fill('Add milk');
        await panels.locator('#ask').press('Enter');
        await panels.locator('.card .name', { hasText: 'Add milk' }).waitFor();
        await panels.locator('.thumb img').waitFor();   // the card has a picture of the stage

        // A step is pressed to change it by hand: what it types becomes something else.
        await panels.locator('.thumb').click();
        await panels.locator('.card li', { hasText: 'Type “milk”' }).click();
        await panels.locator('.edit input').nth(1).fill('oat milk');
        await panels.locator('.edit input').nth(1).press('Enter');
        await panels.locator('.card li', { hasText: 'Type “oat milk”' }).waitFor();

        // Or it is done again on the stage: what is typed there next takes the step's place.
        await panels.locator('.card li', { hasText: 'Type “oat milk”' }).click();
        await panels.locator('.edit .act', { hasText: 'Record again' }).click();
        await panels.locator('.again-bar').waitFor();
        await onStage.getByPlaceholder('What do we need?').click();
        await onStage.keyboard.type('soy milk');
        await panels.locator('.card li.again', { hasText: 'Type “soy milk”' }).waitFor();
        await panels.locator('.again-bar .act', { hasText: 'Done' }).click();
        await panels.locator('.again-bar').waitFor({ state: 'detached' });
        assert.deepEqual(await panels.locator('.card li').allInnerTexts(), ['Type “soy milk”', 'Press Enter'], 'the step is in its place, and nothing was added after it');
        await panels.locator('.thumb').click();
        await panels.locator('.card li').first().waitFor({ state: 'detached' });

        // Preview: it waits at the stage, then at the end, for Right Arrow.
        await panels.locator('#play').click();
        await panels.locator('.card.now .count', { hasText: 'press' }).waitFor({ timeout: 30000 });
        // The stage being played is marked, and does not open by itself; opened, its steps show how they went.
        assert.equal(await panels.locator('.card.now li').count(), 0);
        await panels.locator('.card.now .thumb').click();
        await panels.locator('.card.now li').first().waitFor();
        assert.deepEqual(await panels.locator('.card.now li').evaluateAll((items) => items.map((li) => li.className)), ['ok', 'ok']);
        await panels.locator('.card.now .thumb').click();
        await panels.locator('.card.now li').first().waitFor({ state: 'detached' });
        await panels.keyboard.press('ArrowRight');
        await panels.getByText('The end').waitFor();
        await panels.keyboard.press('ArrowRight');
        await panels.locator('#play:not([disabled])').waitFor();

        // One stage alone. Picked with the right mouse button and played with its own button, it
        // plays from where the site is and does not wait at its end: the site still has what the
        // whole preview left, so now there are two of the thing the stage adds.
        assert.equal(await panels.locator('#play-one').isDisabled(), true, 'no stage is picked yet');
        await panels.locator('.card', { hasText: 'Add milk' }).click({ button: 'right' });
        await panels.locator('.card.picked').waitFor();
        await panels.locator('#play-one').click();
        await panels.locator('#stop:not([disabled])').waitFor();
        await panels.locator('#play:not([disabled])').waitFor({ timeout: 30000 });   // nothing was pressed: it ended by itself
        assert.equal(await onStage.locator('li').count(), 2);
        await panels.locator('.card', { hasText: 'Add milk' }).click({ button: 'right' });
        assert.equal(await panels.locator('.card.picked').count(), 0, 'picked again, it is let go');

        // A double-click on a stage's picture plays it alone too, and picks it.
        await panels.locator('.thumb').dblclick();
        await panels.locator('#stop:not([disabled])').waitFor();
        await panels.locator('#play:not([disabled])').waitFor({ timeout: 30000 });
        assert.equal(await onStage.locator('li').count(), 3);
        assert.equal(await panels.locator('.card.picked').count(), 1);
        assert.equal(await panels.locator('.card li').count(), 0, 'the two presses did not open its steps');

        await panels.locator('#export').click();
        await panels.getByText('Saved to').waitFor();
        const spec = await readFile(path.join(out, 'My demo', 'demo.spec.ts'), 'utf8');
        assert.match(spec, /getByPlaceholder\('What do we need\?', \{ exact: true \}\)[^\n]*\.fill\('soy milk'\);/);
        assert.match(spec, /\/\/ Stage 1: Add milk/);

        // Pictures and video: the demo plays once through, and a picture of the stage, a video of
        // the whole, and a video and a GIF of the stage by itself are written.
        await panels.locator('.tab', { hasText: 'Demo' }).click();
        await panels.getByText('Export pictures and video').click();
        await panels.getByText(/Saved \d+ picture/).waitFor({ timeout: 90000 });
        assert.match(await panels.locator('#say').innerText(), /^Saved 1 picture, demo\.(mp4|webm), 1 clip and 1 GIF to /);
        const made = path.join(out, 'My demo');
        assert.deepEqual(await readdir(path.join(made, 'pictures')), ['01 Add milk.png']);
        assert.equal((await readFile(path.join(made, 'pictures', '01 Add milk.png'))).subarray(1, 4).toString(), 'PNG');
        const kind = (await readdir(made)).includes('demo.mp4') ? 'mp4' : 'webm';
        assert.deepEqual((await readdir(path.join(made, 'clips'))).sort(), ['01 Add milk.gif', `01 Add milk.${kind}`]);
        for (const file of [`demo.${kind}`, path.join('clips', `01 Add milk.${kind}`)]) {
            const video = await readFile(path.join(made, file));
            assert.ok(video.length > 2000, `${file} has something in it`);
            if (kind === 'mp4') assert.equal(video.subarray(4, 8).toString(), 'ftyp', `${file} is an MP4`);
            else assert.ok(video.readUInt32BE(0) === 0x1a45dfa3 && video.includes(Buffer.from([0x44, 0x89, 0x88])), `${file} is a WebM that says how long it is`);
        }
        const gif = await readFile(path.join(made, 'clips', '01 Add milk.gif'));
        assert.ok(gif.subarray(0, 6).toString() === 'GIF89a' && gif.at(-1) === 0x3b && gif.length > 2000, 'the GIF is complete');

        // One press on a common size makes the stage exactly that size, where the screen has room for it.
        const size = panels.locator('.size:not([disabled])').first();
        if (await size.count()) {
            const [width, height] = (await size.innerText()).split('\u00d7').map(Number);
            await size.click();
            await panels.waitForFunction(([w, h]) => {
                const box = document.getElementById('screen').getBoundingClientRect();
                return Math.abs(box.width - w) < 1 && Math.abs(box.height - h) < 1;
            }, [width, height]);
            assert.equal(await panels.locator('.size.on').innerText(), `${width}\u00d7${height}`, 'the size the stage is at is marked');
        }

        // Present: nothing but the stage, played from the start; Esc ends it.
        await panels.locator('#present').click();
        await panels.locator('body.presenting').waitFor();
        assert.equal(await panels.locator('.panel').first().isVisible(), false, 'the panels are out of sight');
        await panels.keyboard.press('Escape');
        await panels.locator('body:not(.presenting)').waitFor({ timeout: 15000 });

        // Taking out a lot at once is asked about first, in a window of the computer's own.
        // Here the test answers in the person's place, and notes what was asked.
        const answer = (yes) => app.evaluate(({ dialog }, say) => {
            dialog.showMessageBox = async (win, options) => {
                globalThis.asked = options;
                return { response: options.buttons.findIndex((button) => (button !== 'Cancel') === say) };
            };
        }, yes);
        const asked = async (question) => {
            for (let tries = 0; tries < 50; tries++) {
                const { message, buttons, defaultId, cancelId } = await app.evaluate(() => globalThis.asked || {});
                if (message && question.test(message)) {
                    assert.deepEqual([buttons[defaultId], buttons[cancelId]], ['Cancel', 'Cancel'], 'Enter and Esc both say no');
                    return app.evaluate(() => { globalThis.asked = null; });
                }
                await new Promise((again) => setTimeout(again, 100));
            }
            throw new Error(`was not asked ${question}`);
        };
        // No: the stage, the recording and the project all stay.
        await answer(false);
        await panels.locator('.card .act', { hasText: 'Remove' }).click();
        await asked(/^Remove the stage “Add milk”\?$/);
        await panels.locator('.act', { hasText: 'Start over' }).click();
        await asked(/^Start “My demo” over\?$/);
        await panels.locator('.project .act', { hasText: 'Remove' }).click();
        await asked(/^Remove the project “My demo”\?$/);
        await panels.locator('.project.now .name', { hasText: 'My demo' }).waitFor();
        await panels.locator('.card .name', { hasText: 'Add milk' }).waitFor();

        // Clear is for the steps that are not yet a stage: with none, there is nothing for it to do.
        assert.equal(await panels.locator('#clear').isDisabled(), true);
        await panels.locator('#record').click();
        await panels.locator('#record.live').waitFor();
        await onStage.getByPlaceholder('What do we need?').click();
        await onStage.keyboard.type('tea');
        await panels.locator('.card.tail li', { hasText: 'Type “tea”' }).waitFor();
        await panels.locator('#clear').click();
        await asked(/^Clear the \d+ steps? that (is|are) not yet a stage\?$/);
        assert.equal(await panels.locator('.card.tail').count(), 1, 'no: they stay');
        // Yes: they go and the stage stays; Undo brings them back.
        await answer(true);
        await panels.locator('#clear').click();
        await panels.locator('.card.tail').waitFor({ state: 'detached' });
        await asked(/^Clear the /);
        assert.deepEqual(await panels.locator('.card .name').allInnerTexts(), ['Add milk']);
        assert.match(await panels.locator('#say').innerText(), /^Cleared \d+ steps? that (was|were) not yet a stage\. Undo$/);
        await panels.locator('#say a', { hasText: 'Undo' }).click();
        await panels.locator('.card.tail li', { hasText: 'Type “tea”' }).waitFor();

        // Close the app and start it again with no address: the project is there as it was left.
        await app.close();
        app = await launch(always);
        await app.firstWindow();
        const again = await find('file:');
        await again.locator('.card .name', { hasText: 'Add milk' }).waitFor();
        await again.locator('.thumb img').waitFor();
        await again.locator('.tab', { hasText: 'Demo' }).click();
        await again.locator('.project.now .name', { hasText: 'My demo' }).waitFor();
    } catch (error) {
        // What the panels showed when it went wrong, so the error alone says what happened.
        const panels = app.windows().find((one) => one.url().startsWith('file:'));
        const seen = panels && await Promise.race([
            panels.evaluate(() => JSON.stringify({
                stages: document.getElementById('list').innerText,
                says: document.getElementById('say').innerText,
                body: document.body.className,
                changing: [...document.querySelectorAll('.edit input')].map((input) => input.value),
                keyboard: document.activeElement ? `${document.activeElement.tagName} ${document.activeElement.id || document.activeElement.className}` : '',
            })),
            new Promise((late) => setTimeout(late, 5000, 'nothing in five seconds')),
        ]).catch((gone) => `nothing: ${gone.message.split('\n')[0]}`);
        error.message += `\nThe panels showed: ${seen || 'no window'}`;
        throw error;
    } finally {
        await app.close();
        site.close();
        await rm(out, { recursive: true, force: true });
    }
});
