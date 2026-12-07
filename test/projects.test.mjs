// Projects: what is recorded is kept without being asked, and is there at the next start.
// No browser is needed: the page here goes nowhere, and says only what a test tells it to.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Projects } from '../src/projects.mjs';
import { standIn as stand } from './stand-in.mjs';

let folder;
before(async () => { folder = await mkdtemp(path.join(os.tmpdir(), 'stage-projects-')); });
after(() => rm(folder, { recursive: true, force: true }));

const standIn = (projects, confirm) => stand({ projects, out: path.join(folder, 'exports'), confirm });
const click = (text) => ({ do: 'click', target: { by: 'text', text } });

test('the folder of projects keeps, lists, reads and removes', async () => {
    const where = path.join(folder, 'store');
    const store = new Projects(where);
    assert.deepEqual(store.list(), [], 'no folder yet is no projects yet');

    const one = store.keep('', '{"name":"One","url":"http://one.test/"}', { name: 'One', url: 'http://one.test/' });
    const two = store.keep('', '{"name":"Two","url":"http://two.test/"}', { name: 'Two', url: 'http://two.test/' });
    assert.match(one, /^[0-9a-f]{12}$/);
    assert.notEqual(one, two);
    assert.equal(store.keep(one, '{"name":"One again","url":"http://one.test/"}', { name: 'One again', url: 'http://one.test/' }), one);
    assert.equal(store.list()[0].name, 'One again', 'the one kept last is first');
    assert.deepEqual((await readdir(where)).sort(), [`${one}.stage.json`, `${two}.stage.json`].sort(), 'nothing half written is left behind');

    // Another start: the same projects, read from the folder. Other files in it are left alone.
    await writeFile(path.join(where, 'notes.txt'), 'not a project');
    await writeFile(path.join(where, 'abcdefabcdef.stage.json'), 'not a demo');
    const again = new Projects(where);
    assert.deepEqual(again.list().map((p) => p.name).sort(), ['One again', 'Two']);
    assert.match(again.read(two), /"Two"/);

    // Only an id of a project is ever read or removed: a path is not one.
    assert.equal(again.read('../store/notes.txt'), '');
    again.remove('../store/notes.txt');
    again.remove(two);
    assert.deepEqual(again.list().map((p) => p.id), [one]);
    assert.deepEqual((await readdir(where)).sort(), ['abcdefabcdef.stage.json', 'notes.txt', `${one}.stage.json`].sort());
});

test('what is recorded is kept as a project, and taken up again at the next start', async () => {
    const where = path.join(folder, 'kept');
    const first = await standIn(new Projects(where));
    await first.stage.handle({ type: 'open', url: 'http://shop.test/' });
    first.stage.keep();
    assert.deepEqual(first.stage.view().projects, [], 'opening an address alone keeps nothing');

    first.did(click('Add'));
    first.did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'typed-secret' });
    await first.stage.handle({ type: 'addStage', name: 'Add one' });
    await first.stage.handle({ type: 'name', name: 'Shop' });
    await first.stage.handle({ type: 'feature', id: 'pointer', on: false });
    first.stage.close();   // closing keeps it, with no Save pressed
    const [project] = first.stage.view().projects;
    assert.equal(project.name, 'Shop');
    assert.equal(first.stage.view().project, project.id);
    const [file] = await readdir(where);
    assert.doesNotMatch(await readFile(path.join(where, file), 'utf8'), /typed-secret/, 'what was typed to sign in is not kept');

    const second = await standIn(new Projects(where));
    await second.stage.resume();
    assert.equal(second.stage.name, 'Shop');
    assert.equal(second.stage.project, project.id);
    assert.deepEqual(second.stage.stages.map((s) => [s.name, s.steps.length]), [['Add one', 2]]);
    assert.equal(second.stage.options.features.pointer, false);
    assert.deepEqual(second.page.went, ['http://shop.test/'], 'the stage shows where the demo starts');
    second.stage.close();
    assert.equal(second.stage.view().projects.length, 1, 'taking a project up again does not make another');
});

test('a project is taken out only once the question has been answered yes', async () => {
    const where = path.join(folder, 'asked');
    const asked = [];
    let answer = false;
    const { stage, did } = await standIn(new Projects(where), async (ask) => { asked.push(ask); return answer; });
    await stage.handle({ type: 'open', url: 'http://one.test/' });
    did(click('One'));
    await stage.handle({ type: 'name', name: 'One' });
    stage.keep();
    const one = stage.project;

    await stage.handle({ type: 'removeProject', id: one });
    assert.deepEqual(asked, [{ question: 'Remove the project “One”?', detail: 'Everything recorded in it is taken out for good. This cannot be undone.', yes: 'Remove' }]);
    assert.deepEqual([stage.project, stage.url, stage.tail.length], [one, 'http://one.test/', 1], 'no: it is still on the stage');
    assert.deepEqual(await readdir(where), [`${one}.stage.json`]);

    await stage.handle({ type: 'removeProject', id: 'none-such' });   // nothing to take out: nothing is asked
    assert.equal(asked.length, 1);

    answer = true;
    await stage.handle({ type: 'removeProject', id: one });
    assert.equal(asked.length, 2);
    assert.deepEqual([stage.project, stage.url], ['', '']);
    stage.close();
    assert.deepEqual(await readdir(where), []);
});

test('a new project, going between projects, and removing one', async () => {
    const where = path.join(folder, 'several');
    const { stage, page, did } = await standIn(new Projects(where));
    await stage.handle({ type: 'open', url: 'http://one.test/' });
    did(click('One'));
    await stage.handle({ type: 'name', name: 'One' });

    await stage.handle({ type: 'newProject' });
    assert.equal(stage.url, '');
    assert.deepEqual(stage.tail, []);
    assert.equal(page.went.at(-1), 'about:blank');
    assert.deepEqual(stage.view().projects.map((p) => p.name), ['One'], 'the one that was on the stage was kept first');

    await stage.handle({ type: 'open', url: 'http://two.test/' });
    did(click('Two'));
    did(click('Two again'));
    await stage.handle({ type: 'name', name: 'Two' });
    const one = stage.view().projects.find((p) => p.name === 'One').id;
    await stage.handle({ type: 'project', id: one });
    assert.equal(stage.name, 'One');
    assert.equal(stage.tail.length, 1);
    assert.equal(page.went.at(-1), 'http://one.test/');
    const two = stage.view().projects.find((p) => p.name === 'Two').id;

    // A demo opened from a file becomes a project of its own, and the one on the stage stays as it was.
    await stage.load(JSON.stringify({ app: 'playwright-stage', url: 'http://three.test/', name: 'Three', tail: [click('Three')] }));
    stage.keep();
    assert.deepEqual(stage.view().projects.map((p) => p.name).sort(), ['One', 'Three', 'Two']);

    // Removing the one on the stage leaves the stage empty; removing another leaves the stage alone.
    await stage.handle({ type: 'removeProject', id: stage.project });
    assert.equal(stage.url, '');
    assert.equal(stage.project, '');
    await stage.handle({ type: 'project', id: two });
    await stage.handle({ type: 'removeProject', id: one });
    assert.equal(stage.name, 'Two');
    assert.equal(stage.tail.length, 2);
    stage.close();
    assert.deepEqual(stage.view().projects.map((p) => p.name), ['Two']);
    assert.deepEqual(await readdir(where), [`${two}.stage.json`]);
});

test('without somewhere to keep projects, nothing is kept and nothing is listed', async () => {
    const { stage, did } = await standIn(null);
    await stage.handle({ type: 'open', url: 'http://one.test/' });
    did(click('One'));
    await stage.handle({ type: 'newProject' });
    assert.equal(stage.url, 'http://one.test/', 'a message about projects does nothing');
    assert.equal(stage.view().projects, null);
    stage.close();
});
