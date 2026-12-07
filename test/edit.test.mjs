// Changing a recording by hand: stages put in another order, and steps moved, changed and
// taken out. No browser is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standIn } from './stand-in.mjs';

const click = (text) => ({ do: 'click', target: { by: 'text', text } });
const names = (stage) => stage.stages.map((s) => s.name);
const labels = (steps) => steps.map((step) => step.label);

// Three stages of a click each, and two clicks since.
async function recorded(host) {
    const made = await standIn(host);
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

test('Clear takes out only the steps that are not yet a stage, and can be undone until something new is recorded', async () => {
    const { stage, did } = await recorded();
    did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'typed-secret' });
    const secret = stage.tail.at(-1).id;
    // A password typed in a stage too: it is none of what Clear takes.
    await stage.handle({ type: 'stepMove', id: secret, to: stage.stages[0].id, before: null });
    did({ do: 'fill', target: { by: 'label', text: 'Again' }, env: 'DEMO_PASSWORD', text: 'typed-again' });
    const again = stage.tail.at(-1).id;
    const before = stage.saved();
    assert.equal(stage.view().cleared, false);

    await stage.handle({ type: 'clear' });
    assert.deepEqual(names(stage), ['One', 'Two', 'Three'], 'the stages stay');
    assert.deepEqual(stage.saved().stages, before.stages, 'as they were');
    assert.deepEqual(stage.tail, []);
    assert.deepEqual([stage.typed.get(secret), stage.typed.has(again)], ['typed-secret', false]);
    assert.equal(stage.view().cleared, true);
    assert.equal(stage.say, 'Cleared 3 steps that were not yet a stage.');
    await stage.handle({ type: 'clear' });   // with nothing to clear, it does not forget what can be undone
    assert.equal(stage.view().cleared, true);

    await stage.handle({ type: 'unclear' });
    assert.deepEqual(stage.saved(), before);
    assert.equal(stage.typed.get(again), 'typed-again', 'what was typed to sign in comes back with it');
    assert.equal(stage.view().cleared, false);

    // Cleared again, and something new recorded: the old steps can no longer come back over it.
    await stage.handle({ type: 'clear' });
    did(click('New'));
    assert.equal(stage.view().cleared, false);
    await stage.handle({ type: 'unclear' });
    assert.deepEqual(labels(stage.view().tail), ['Click New']);
    stage.close();
});

test('Start over takes out everything recorded, and can be undone until something new is recorded', async () => {
    const { stage, did } = await recorded();
    did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'typed-secret' });
    const secret = stage.tail.at(-1).id;
    const before = stage.saved();

    await stage.handle({ type: 'startOver' });
    assert.deepEqual([stage.stages.length, stage.tail.length], [0, 0]);
    assert.equal(stage.url, 'http://shop.test/', 'where the demo starts is kept');
    assert.equal(stage.view().cleared, true);
    await stage.handle({ type: 'startOver' });   // with nothing to take out, it does not forget what can be undone
    assert.equal(stage.view().cleared, true);

    await stage.handle({ type: 'unclear' });
    assert.deepEqual(stage.saved(), before);
    assert.equal(stage.typed.get(secret), 'typed-secret');
    assert.equal(stage.view().cleared, false);

    // Started over again, and a stage recorded: the old recording can no longer come back over it.
    await stage.handle({ type: 'startOver' });
    did(click('New'));
    await stage.handle({ type: 'addStage', name: 'New' });
    assert.equal(stage.view().cleared, false);
    await stage.handle({ type: 'unclear' });
    assert.deepEqual(names(stage), ['New']);
    stage.close();
});

test('taking out a lot at once is asked about first, and nothing is touched unless the answer is yes', async () => {
    const asked = [];
    let answer = false;
    const { stage, did } = await recorded({ confirm: async (ask) => { asked.push(ask); return answer; } });
    const [one] = stage.stages;
    did(click('One more'));
    await stage.handle({ type: 'stepMove', id: stage.tail.at(-1).id, to: one.id, before: null });
    const before = stage.saved();

    // No: everything is as it was, and a stage being recorded again is still being recorded again.
    await stage.handle({ type: 'stageRecord', id: one.id });
    for (const type of ['clear', 'startOver']) await stage.handle({ type });
    await stage.handle({ type: 'remove', id: one.id });
    assert.equal(stage.view().redo.stage, one.id);
    await stage.handle({ type: 'redoCancel' });
    assert.deepEqual(stage.saved(), before);
    assert.equal(stage.view().cleared, false);
    assert.deepEqual(asked, [
        { question: 'Clear the 2 steps that are not yet a stage?', detail: 'The stages stay as they are. Undo brings them back, until you record something new.', yes: 'Clear' },
        { question: 'Start “My demo” over?', detail: 'Everything recorded is taken out: 3 stages and 6 steps in all. Undo brings them back, until you record something new.', yes: 'Start over' },
        { question: 'Remove the stage “One”?', detail: 'Its 2 steps go with it. This cannot be undone.', yes: 'Remove' },
    ]);

    // What is small, or can be put back, is not asked about; nor is what has nothing to take out.
    asked.length = 0;
    await stage.handle({ type: 'stepRemove', id: stage.tail[0].id });
    await stage.handle({ type: 'undo' });
    await stage.handle({ type: 'clear' });
    await stage.handle({ type: 'remove', id: 12345 });
    await stage.handle({ type: 'join', id: stage.stages[2].id });
    assert.deepEqual(asked, []);
    assert.deepEqual([names(stage), labels(stage.view().tail)], [['One', 'Two'], ['Click Three']]);

    // While one question waits, another thing is not taken out behind it.
    let say = null;
    stage.host.confirm = (ask) => new Promise((said) => { asked.push(ask); say = said; });
    const waiting = stage.handle({ type: 'remove', id: one.id });
    await stage.handle({ type: 'startOver' });
    assert.deepEqual(asked.map((ask) => ask.yes), ['Remove']);
    assert.deepEqual(names(stage), ['One', 'Two']);

    // Yes: it is done.
    say(true);
    await waiting;
    assert.deepEqual(names(stage), ['Two']);
    answer = true;
    stage.host.confirm = async (ask) => { asked.push(ask); return answer; };
    await stage.handle({ type: 'clear' });
    assert.equal(asked.at(-1).question, 'Clear the 1 step that is not yet a stage?');
    assert.equal(asked.at(-1).detail, 'The stages stay as they are. Undo brings it back, until you record something new.');
    assert.deepEqual([names(stage), stage.tail], [['Two'], []]);
    await stage.handle({ type: 'startOver' });
    assert.deepEqual(names(stage), []);

    // A host that cannot ask, because its window is going, is a no.
    await stage.handle({ type: 'unclear' });
    stage.host.confirm = async () => { throw new Error('the window has gone'); };
    await stage.handle({ type: 'remove', id: stage.stages[0].id });
    assert.deepEqual(names(stage), ['Two']);
    stage.close();
});
