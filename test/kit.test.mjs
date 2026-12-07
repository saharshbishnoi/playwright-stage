// The helper that is exported: its defaults, and that it holds only what was chosen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FEATURES, defaults, helperSource } from '../src/kit.mjs';

test('the defaults are the ones the script has always used', () => {
    const { features, settings } = defaults();
    assert.deepEqual(Object.keys(features).filter((id) => !features[id]), ['instant'], 'every feature starts switched on, but for playing instantly');
    assert.deepEqual(
        { glide: settings.glide, rest: settings.rest, keyDelay: settings.keyDelay, ring: settings.ring, keys: settings.keys, pace: settings.pace },
        { glide: 0.45, rest: 550, keyDelay: 90, ring: '#2EAD33', keys: ['ArrowRight', 'PageDown'], pace: 1 },
    );
});

test('a helper with everything on has every feature, its numbers and its comments', () => {
    const text = helperSource(defaults());
    for (const feature of FEATURES.filter((f) => !['fullScreen', 'instant'].includes(f.id))) {
        assert.match(text, new RegExp(`await ${feature.id}\\(page, s`), `${feature.id} is put on the page`);
        assert.match(text, new RegExp(`async function ${feature.id}\\(`), `${feature.id} is written out`);
    }
    assert.match(text, /'--kiosk'/);
    assert.match(text, /speedOf\(headless, FEEL\.pace\)/);
    assert.match(text, /rest: 550,\s+\/\/ milliseconds the pointer rests/);
    assert.match(text, /\/\/ Fail softly: a step that cannot find its target does not end the demo\./);
    assert.doesNotMatch(text, /\bRUN\b|\bdress\b|__stage/, 'nothing of the app leaks into the helper');
});

test('a feature switched off leaves nothing of itself behind', () => {
    const options = defaults();
    Object.assign(options.features, { keyBadges: false, smoothScroll: false, failSoftly: false, fullScreen: false, clickEffect: false });
    const text = helperSource(options);
    assert.doesNotMatch(text, /keyBadges|smoothScroll|failSoftly|clickEffect|--kiosk|patience|badge:|scroll:|ring:/);
    assert.match(text, /async function slowHands\(/);
    assert.match(text, /async function holdForKey\(/, 'arrow keys still need to wait for a key');

    // With no feature that changes the hands or waits for a key, neither is written.
    for (const id of Object.keys(options.features)) options.features[id] = id === 'pointer';
    const bare = helperSource(options);
    assert.doesNotMatch(bare, /takeHands|holdForKey|keys:/);
    assert.match(bare, /async function pointer\(/);
});

test('waiting for the app is written into the helper with its limit, and left out when switched off', () => {
    const text = helperSource(defaults());
    assert.match(text, /settle: 3000,\s+\/\/ milliseconds, at most, to wait before a step/);
    assert.match(text, /\/\/ Wait for the app: before the hands touch anything/);
    const options = defaults();
    options.features.steady = false;
    assert.doesNotMatch(helperSource(options), /steady|settle:/);
});

test('with Instant switched on, the helper plays at once unless DEMO_SPEED says otherwise', () => {
    const options = defaults();
    options.features.instant = true;
    const text = helperSource(options);
    assert.match(text, /speedOf\(headless, 0\)/);
    assert.match(text, /\/\/     Instant: everything at once/);
});

test('changed numbers are written into the helper', () => {
    const options = defaults();
    Object.assign(options.settings, { rest: 900, ring: '#FF0066', pace: 1.5 });
    const text = helperSource(options);
    assert.match(text, /rest: 900,/);
    assert.match(text, /ring: '#FF0066',/);
    assert.match(text, /pace: 1\.5,/);
});
