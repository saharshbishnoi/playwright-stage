// The .env file: the two sign-in details and nothing else, never over what is really set.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { envFile } from '../src/env.mjs';

let folder;
before(async () => { folder = await mkdtemp(path.join(os.tmpdir(), 'stage-env-')); });
after(() => rm(folder, { recursive: true, force: true }));

test('the user name and password are read from the file, and only those', async () => {
    const file = path.join(folder, '.env');
    await writeFile(file, [
        '# a comment',
        'DEMO_USERNAME=sam@example.com',
        'export DEMO_PASSWORD = "two words # and a hash"',
        'NODE_OPTIONS=--inspect',
        'PATH=/nowhere',
    ].join('\r\n'));
    const env = {};
    const read = envFile([path.join(folder, 'missing.env'), file], env);
    assert.equal(read(), file, 'the first file that is there is the one read');
    assert.deepEqual(env, { DEMO_USERNAME: 'sam@example.com', DEMO_PASSWORD: 'two words # and a hash' });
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
