// The .env file: the two sign-in details and nothing else, never over what is really set.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { envFile } from '../src/env.mjs';
import { standIn } from './stand-in.mjs';

let folder;
before(async () => { folder = await mkdtemp(path.join(os.tmpdir(), 'stage-env-')); });
after(() => rm(folder, { recursive: true, force: true }));

test('the user name and password are read from the file, and only those', async () => {
    const file = path.join(folder, '.env');
    await writeFile(file, [
        '# a comment',
        'DEMO_USERNAME=sam@example.com',
        'export DEMO_PASSWORD = "two words # and a hash"',
        'DEMO_USERNAME_2=alex@example.com',
        'DEMO_PASSWORD_2=another',
        'DEMO_PASSWORD_1=not a name: the first login has no number',
        'DEMO_SPEED=instant',
        'NODE_OPTIONS=--inspect',
        'PATH=/nowhere',
    ].join('\r\n'));
    const env = {};
    const read = envFile([path.join(folder, 'missing.env'), file], env);
    assert.equal(read(), file, 'the first file that is there is the one read');
    assert.deepEqual(env, {
        DEMO_USERNAME: 'sam@example.com', DEMO_PASSWORD: 'two words # and a hash',
        DEMO_USERNAME_2: 'alex@example.com', DEMO_PASSWORD_2: 'another',
    });
});

test('what is really set is left alone, and a change to the file is used at the next read', async () => {
    const file = path.join(folder, 'changing.env');
    await writeFile(file, 'DEMO_USERNAME=from-file\nDEMO_PASSWORD=first\n');
    const env = { DEMO_USERNAME: 'really-set' };
    const read = envFile([file], env);
    read();
    assert.deepEqual(env, { DEMO_USERNAME: 'really-set', DEMO_PASSWORD: 'first' });

    await writeFile(file, 'DEMO_USERNAME=from-file\nDEMO_PASSWORD=second\n');
    read();
    assert.equal(env.DEMO_PASSWORD, 'second');

    // Emptied or taken away, the file sets nothing any more; what was really set is still there.
    await writeFile(file, 'DEMO_PASSWORD=\n');
    read();
    assert.deepEqual(env, { DEMO_USERNAME: 'really-set' });
});

test('with no file yet, nothing is set and the first place looked is named', () => {
    const env = {};
    const first = path.join(folder, 'not-yet', '.env');
    assert.equal(envFile([first, path.join(folder, 'nor-here.env')], env)(), first);
    assert.deepEqual(env, {});
});

test('a demo that signs in as more than one person reads a login for each', async () => {
    const { stage, did } = await standIn();
    await stage.handle({ type: 'open', url: 'http://shop.test/' });
    const user = (text) => did({ do: 'fill', target: { by: 'label', text: 'Email' }, env: 'DEMO_USERNAME', text });
    const pass = (text) => did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text });
    const out = () => did({ do: 'click', target: { by: 'text', text: 'Sign out' } });
    const read = () => stage.tail.filter((step) => step.env).map((step) => step.env);

    // Typed key by key, as the recorder tells it: one step, one login.
    for (const typed of ['s', 'sa', 'sam']) user(typed);
    pass('one');
    out();
    user('alex');
    pass('two');
    out();
    user('sam');   // the first person again: the same login, not a third
    pass('one');
    assert.deepEqual(read(), ['DEMO_USERNAME', 'DEMO_PASSWORD', 'DEMO_USERNAME_2', 'DEMO_PASSWORD_2', 'DEMO_USERNAME', 'DEMO_PASSWORD']);
    assert.deepEqual(stage.view().env.map((one) => one.name), ['DEMO_USERNAME', 'DEMO_PASSWORD', 'DEMO_USERNAME_2', 'DEMO_PASSWORD_2']);
    assert.doesNotMatch(JSON.stringify(stage.saved()), /sam|alex|"one"|"two"/, 'none of it is kept');

    // Saved and opened again, each step still reads the login it did.
    await stage.load(JSON.stringify(stage.saved()));
    assert.deepEqual(read().slice(2, 4), ['DEMO_USERNAME_2', 'DEMO_PASSWORD_2']);
    stage.close();
});

test('a user name that is one of the logins set is noted as that login', async () => {
    Object.assign(process.env, { DEMO_USERNAME: 'sam', DEMO_USERNAME_3: 'kim' });
    try {
        const { stage, did } = await standIn();
        await stage.handle({ type: 'open', url: 'http://shop.test/' });
        did({ do: 'fill', target: { by: 'label', text: 'Email' }, env: 'DEMO_USERNAME', text: 'kim' });
        did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'x' });
        did({ do: 'click', target: { by: 'text', text: 'Sign out' } });
        // Somebody new is given the first login that is nobody's: 1 and 3 are set, so 2.
        did({ do: 'fill', target: { by: 'label', text: 'Email' }, env: 'DEMO_USERNAME', text: 'new' });
        did({ do: 'fill', target: { by: 'label', text: 'Password' }, env: 'DEMO_PASSWORD', text: 'y' });
        assert.deepEqual(stage.tail.filter((step) => step.env).map((step) => step.env),
            ['DEMO_USERNAME_3', 'DEMO_PASSWORD_3', 'DEMO_USERNAME_2', 'DEMO_PASSWORD_2']);
        stage.close();
    } finally {
        delete process.env.DEMO_USERNAME;
        delete process.env.DEMO_USERNAME_3;
    }
});
