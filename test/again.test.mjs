// Recording again: a step, or a whole stage, done again on the stage takes the place of
// what was there, where it stood. No browser is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { standIn } from './stand-in.mjs';

const click = (text) => ({ do: 'click', target: { by: 'text', text } });
const field = { by: 'label', text: 'Name' };
const type = (text) => ({ do: 'fill', target: field, text });
const labels = (steps) => steps.map((step) => step.label);

// Two stages, and a click since: [Click One, Type "milk", Click Add], [Click Two], then Click Three.
async function recorded() {
    const made = await standIn();
    await made.stage.handle({ type: 'open', url: 'http://shop.test/' });
    made.did(click('One'));
    made.did(type('milk'));
    made.did(click('Add'));
    await made.stage.handle({ type: 'addStage', name: 'First' });
    made.did(click('Two'));
    await made.stage.handle({ type: 'addStage', name: 'Second' });
    made.did(click('Three'));
    await made.stage.handle({ type: 'record' });   // recording is paused, as after a preview
    assert.equal(made.stage.mode, 'idle');
    return made;
}

test('a step done again takes its place, and nothing else moves', async () => {
    const { stage, did } = await recorded();
    const first = stage.stages[0];
    await stage.handle({ type: 'stepRecord', id: first.steps[1].id });
    assert.equal(stage.mode, 'recording', 'it records, though recording was paused');
    assert.deepEqual(stage.view().redo, { stage: first.id, whole: false, began: false, steps: [first.steps[1].id] });

    // Done as it is done by hand: a click into the field, then typing key by key. One step.
    did({ do: 'click', target: field });
    did(type('e'));
    did(type('eggs'));
    assert.deepEqual(labels(stage.view().stages[0].steps), ['Click One', 'Type “eggs”', 'Click Add']);
    assert.equal(stage.view().redo.began, true);
    assert.deepEqual(stage.view().redo.steps, [first.steps[1].id]);

    await stage.handle({ type: 'redoDone' });
    assert.equal(stage.view().redo, null);
    assert.equal(stage.mode, 'idle', 'recording is paused again, as it was');
    did(click('Later'));
    assert.deepEqual(labels(stage.view().tail), ['Click Three'], 'what is done after it is not recorded');
    assert.deepEqual(labels(stage.view().stages[1].steps), ['Click Two']);
    stage.close();
});

test('more than one thing may be done in the place of a step, and cancelling puts back what was there', async () => {
    const { stage, did } = await recorded();
    const first = stage.stages[0];
    const was = labels(stage.view().stages[0].steps);
    await stage.handle({ type: 'stepRecord', id: first.steps[2].id });
    did(click('Urgent'));
    did(click('Save'));
    assert.deepEqual(labels(stage.view().stages[0].steps), ['Click One', 'Type “milk”', 'Click Urgent', 'Click Save']);
    await stage.handle({ type: 'redoCancel' });
    assert.deepEqual(labels(stage.view().stages[0].steps), was);
    assert.equal(stage.mode, 'idle');

    // Cancelled before anything is done, or done with nothing done: as it was, too.
    await stage.handle({ type: 'stepRecord', id: first.steps[0].id });
    await stage.handle({ type: 'redoCancel' });
    await stage.handle({ type: 'stepRecord', id: first.steps[0].id });
    await stage.handle({ type: 'redoDone' });
    assert.deepEqual(labels(stage.view().stages[0].steps), was);
    stage.close();
});

test('a whole stage done again keeps its name and place, and Insert says it is done', async () => {
    const { stage, did } = await recorded();
    const [first, second] = stage.stages;
    await stage.handle({ type: 'stageRecord', id: first.id });
    assert.deepEqual(stage.view().redo, { stage: first.id, whole: true, began: false, steps: first.steps.map((step) => step.id) });
    did(click('Basket'));
    did(type('tea'));
    did(click('Add'));
    assert.deepEqual(labels(stage.view().stages[0].steps), ['Click Basket', 'Type “tea”', 'Click Add']);
    await stage.handle({ type: 'addStage', name: 'Not a new stage' });
    assert.deepEqual(stage.stages.map((s) => s.name), ['First', 'Second'], 'no stage was added: the one being done again was finished');
    assert.equal(stage.view().redo, null);
    assert.deepEqual(labels(stage.view().stages[1].steps), ['Click Two']);
    assert.deepEqual(labels(stage.view().tail), ['Click Three']);
    assert.equal(stage.stages[1], second);
    stage.close();
});

test('if recording was on, it stays on, and what follows goes to the end as usual', async () => {
    const { stage, did } = await recorded();
    await stage.handle({ type: 'record' });
    assert.equal(stage.mode, 'recording');
    await stage.handle({ type: 'stepRecord', id: stage.tail[0].id });   // a step not yet in a stage
    assert.equal(stage.view().redo.stage, 0);
    did(click('Third'));
    await stage.handle({ type: 'record' });   // the Record button, while recording again, says it is done
    assert.equal(stage.mode, 'recording');
    did(click('Four'));
    assert.deepEqual(labels(stage.view().tail), ['Click Third', 'Click Four']);
    stage.close();
});

test('changing the recording by hand ends it, keeping what was done; and a login keeps its number', async () => {
    const { stage, did } = await recorded();
    const first = stage.stages[0];
    await stage.handle({ type: 'stepRecord', id: first.steps[0].id });
    did(click('Uno'));
    await stage.handle({ type: 'stepRemove', id: first.steps[2].id });
    assert.equal(stage.view().redo, null);
    assert.deepEqual(labels(stage.view().stages[0].steps), ['Click Uno', 'Type “milk”']);

    // A user name done again is still the first login: the one it replaces is not counted against it.
    await stage.handle({ type: 'record' });
    did({ do: 'fill', target: { by: 'label', text: 'Email' }, env: 'DEMO_USERNAME', text: 'sam' });
    did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'one' });
    const user = stage.tail.at(-2);
    assert.equal(user.env, 'DEMO_USERNAME');
    await stage.handle({ type: 'stepRecord', id: user.id });
    for (const typed of ['s', 'sa', 'sam2']) did({ do: 'fill', target: { by: 'label', text: 'Email' }, env: 'DEMO_USERNAME', text: typed });
    await stage.handle({ type: 'redoDone' });
    assert.deepEqual(stage.tail.slice(-2).map((step) => step.env), ['DEMO_USERNAME', 'DEMO_PASSWORD']);
    assert.equal(stage.typed.get(stage.tail.at(-2).id), 'sam2');
    assert.equal(stage.typed.has(user.id), false, 'what was typed for the step that is gone is forgotten');
    assert.doesNotMatch(JSON.stringify(stage.view()), /sam2/);
    stage.close();
});
