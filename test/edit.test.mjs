// Changing a recording by hand: stages put in another order, and steps moved, changed and
// taken out. No browser is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standIn } from './stand-in.mjs';

const click = (text) => ({ do: 'click', target: { by: 'text', text } });
const names = (stage) => stage.stages.map((s) => s.name);
const labels = (steps) => steps.map((step) => step.label);

// Three stages of a click each, and two clicks since.
async function recorded() {
    const made = await standIn();
    await made.stage.handle({ type: 'open', url: 'http://shop.test/' });
    for (const name of ['One', 'Two', 'Three']) {
        made.did(click(name));
        await made.stage.handle({ type: 'addStage', name });
    }
    made.did(click('Four'));
    made.did(click('Five'));
    return made;
}

test('a stage is put before another, or last, and its steps go with it', async () => {
    const { stage } = await recorded();
    const [one, two, three] = stage.stages.map((s) => s.id);
    await stage.handle({ type: 'move', id: three, before: one });
    assert.deepEqual(names(stage), ['Three', 'One', 'Two']);
    await stage.handle({ type: 'move', id: three, before: null });
    assert.deepEqual(names(stage), ['One', 'Two', 'Three']);
    await stage.handle({ type: 'move', id: one, before: three });
    assert.deepEqual(names(stage), ['Two', 'One', 'Three']);
    assert.deepEqual(labels(stage.view().stages[1].steps), ['Click One']);

    // Onto itself, or a stage there is none of: nothing changes.
    await stage.handle({ type: 'move', id: two, before: two });
    await stage.handle({ type: 'move', id: 12345, before: one });
    assert.deepEqual(names(stage), ['Two', 'One', 'Three']);
    stage.close();
});

test('a step is moved within its stage, to another stage, and to the steps since the last', async () => {
    const { stage } = await recorded();
    const [one, two] = stage.stages;
    const [four, five] = stage.tail.map((step) => step.id);
    await stage.handle({ type: 'stepMove', id: five, to: 0, before: four });
    assert.deepEqual(labels(stage.view().tail), ['Click Five', 'Click Four']);
    await stage.handle({ type: 'stepMove', id: five, to: one.id, before: one.steps[0].id });
    assert.deepEqual(labels(stage.view().stages[0].steps), ['Click Five', 'Click One']);
    await stage.handle({ type: 'stepMove', id: four, to: two.id, before: null });
    assert.deepEqual(labels(stage.view().stages[1].steps), ['Click Two', 'Click Four']);
    await stage.handle({ type: 'stepMove', id: one.steps[1].id, to: 'nowhere' });
    assert.deepEqual(labels(stage.view().tail), ['Click One']);
    stage.close();
});

test('a step is changed by hand, checked as it is, and taken out', async () => {
    const { stage, did } = await recorded();
    did({ do: 'fill', target: { by: 'label', text: 'Name' }, text: 'milk' });
    did({ do: 'press', key: 'Enter', target: null });
    did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'typed-secret' });
    did({ do: 'click', target: { by: 'role', role: 'button', name: 'Add' } });
    const [, , fill, press, secret, add] = stage.tail.map((step) => step.id);
    assert.deepEqual(stage.view().tail.slice(2).map(({ find, value }) => [find, value]),
        [['Name', 'milk'], [null, 'Enter'], ['Password', null], ['Add', null]], 'what can be changed is told; a password is not');

    await stage.handle({ type: 'stepEdit', id: fill, find: 'Item', value: 'two eggs ' });
    await stage.handle({ type: 'stepEdit', id: press, value: 'Tab' });
    await stage.handle({ type: 'stepEdit', id: add, find: ' Save ' });
    await stage.handle({ type: 'stepEdit', id: secret, find: 'Secret', value: 'written-in' });
    assert.deepEqual(stage.tail.slice(2).map(({ id, ...step }) => step), [
        { do: 'fill', target: { by: 'label', text: 'Item' }, text: 'two eggs ' },
        { do: 'press', key: 'Tab' },
        { do: 'fill', target: { by: 'label', text: 'Secret' }, env: 'DEMO_PASSWORD', text: '' },
        { do: 'click', target: { by: 'role', text: '', role: 'button', name: 'Save' } },
    ]);
    assert.equal(stage.typed.get(secret), 'typed-secret', 'what was typed to sign in is still remembered for the preview');

    // Emptied, a step keeps what it had, but for typing: nothing may be typed.
    await stage.handle({ type: 'stepEdit', id: press, value: '  ' });
    await stage.handle({ type: 'stepEdit', id: fill, find: '', value: '' });
    assert.equal(stage.tail[3].key, 'Tab');
    assert.deepEqual(stage.tail[2], { id: fill, do: 'fill', target: { by: 'label', text: 'Item' }, text: '' });

    await stage.handle({ type: 'stepRemove', id: secret });
    await stage.handle({ type: 'stepRemove', id: 98765 });
    assert.deepEqual(labels(stage.view().tail), ['Click Four', 'Click Five', 'Type “”', 'Press Tab', 'Click Save']);
    assert.equal(stage.typed.has(secret), false);
    stage.close();
});
