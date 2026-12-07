// Steps: what a recording is made of, and the three things done with a step.
// It is shown in the stages panel (a label), played on the stage (run), and written into
// the exported recording (code).
//
// A step is a small object:
//
//     { do: 'goto', url }
//     { do: 'click' | 'dblclick' | 'check' | 'uncheck', target }
//     { do: 'fill', target, text }            or `env: 'DEMO_PASSWORD'` in place of the text:
//                                             a user name or password, read when the demo runs
//     { do: 'back' | 'forward' | 'reload' }   the buttons of the browser bar
//     { do: 'select', target, value }
//     { do: 'press', key, target? }           no target means "wherever the keyboard is"
//     { do: 'hover', target }                 rest the mouse on a thing, to open what opens under it
//     { do: 'drag', target, to, from?, at? }  pick a thing up and put it down on another; `from` and
//                                             `at` are where on each, in pixels from its corner
//     { do: 'handover', note }                something only the presenter can do by hand
//
// What is typed may hold a random key, made afresh each time the demo runs so that it
// never meets what an earlier run left behind:
//
//     { do: 'fill', target, text: 'order-{key}', random: { kind: 'digits' | 'letters', length, id } }
//
// The key stands where `{key}` is in the text. Steps whose keys have the same id get the same key in
// one run: made once, typed wherever it is needed again.
//
// A target says how to find a thing on the page, the way Playwright likes to be told:
//
//     { by: 'role', role, name } | { by: 'label' | 'placeholder' | 'text' | 'title' | 'alt', text }
//     { by: 'testid', text } | { by: 'css', text }
//
// A thing that is one of several alike is found by what it is in, as well:
//
//     { by: 'role', role: 'button', name: 'Edit', in: { css: 'tr', has: 'Green tea' } }
//     { ..., in: { testid: 'order-17' } }
//
// A thing in a frame within the page says which, outermost first:
//
//     { by: 'label', text: 'Card number', frame: ['iframe[name="pay"]'] }
//
// And a target may carry other ways to find the same thing, in `also`: when the first no
// longer finds one thing and one only, the preview tries those (see `pick`).

// A random key: digits only, or small letters and digits. It never begins with 0 (so it
// reads the same as a number) nor, with letters, with a digit.
export function randomKey(kind, length) {
    const all = kind === 'digits' ? '0123456789' : 'abcdefghijklmnopqrstuvwxyz0123456789';
    const first = kind === 'digits' ? '123456789' : 'abcdefghijklmnopqrstuvwxyz';
    const pick = (from) => from[Math.floor(Math.random() * from.length)];
    return Array.from({ length }, (unused, i) => pick(i ? all : first)).join('');
}

// A key in a few words: "6 digits", "8 letters and digits".
export const keyWords = (key) => `${key.length} ${key.kind === 'digits' ? 'digits' : 'letters and digits'}`;

// A piece of text as it is written in code: in single quotes.
export function quote(text) {
    return `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

// The Playwright call that finds a target, without the leading `page.`.
export function targetCode(target) {
    const text = quote(target.text ?? '');
    // What it is in comes first: the frame, then the row or card, and then the thing within it.
    const frames = (target.frame || []).map((frame) => `frameLocator(${quote(frame)}).`).join('');
    const within = frames + (!target.in ? '' : target.in.testid ? `getByTestId(${quote(target.in.testid)}).`
        : `locator(${quote(target.in.css)}).filter({ hasText: ${quote(target.in.has)} }).`);
    switch (target.by) {
        case 'role': return `${within}getByRole(${quote(target.role)}, { name: ${quote(target.name)}, exact: true })`;
        case 'label': return `${within}getByLabel(${text}, { exact: true })`;
        case 'placeholder': return `${within}getByPlaceholder(${text}, { exact: true })`;
        case 'text': return `${within}getByText(${text}, { exact: true })`;
        case 'title': return `${within}getByTitle(${text}, { exact: true })`;
        case 'alt': return `${within}getByAltText(${text}, { exact: true })`;
        case 'testid': return `${within}getByTestId(${text})`;
        default: return `${within}locator(${text})`;
    }
}

// The same target as a live Playwright locator on a page.
export function locate(page, target) {
    const exact = { exact: true };
    const frame = (target.frame || []).reduce((root, css) => root.frameLocator(css), page);
    const within = !target.in ? frame : target.in.testid ? frame.getByTestId(target.in.testid)
        : frame.locator(target.in.css).filter({ hasText: target.in.has });
    switch (target.by) {
        case 'role': return within.getByRole(target.role, { name: target.name, exact: true });
        case 'label': return within.getByLabel(target.text, exact);
        case 'placeholder': return within.getByPlaceholder(target.text, exact);
        case 'text': return within.getByText(target.text, exact);
        case 'title': return within.getByTitle(target.text, exact);
        case 'alt': return within.getByAltText(target.text, exact);
        case 'testid': return within.getByTestId(target.text);
        default: return within.locator(target.text);
    }
}

// The thing a step acts on, for a preview. With other ways to find it in reserve, the first
// way is given a moment to itself, and then whichever way finds one thing and one only is
// taken. If none does in the time allowed, what comes back is marked `missed`, with why,
// so the preview can say so at once instead of waiting all over again.
export async function pick(page, target, wait) {
    const first = locate(page, target);
    if (!target.also || !target.also.length) return first;
    const ways = [first, ...target.also.map((way) => locate(page, way))];
    const began = Date.now();
    let count = 0;
    for (;;) {
        const waited = Date.now() - began;
        // The reserve is not called on at once: a page still loading may fit a poorer way before the best one.
        for (const way of waited < Math.min(1500, wait / 3) ? [first] : ways) {
            const fits = await way.count().catch(() => 0);
            if (way === first) count = fits;
            if (fits === 1) return way;
        }
        if (waited > wait) break;
        await new Promise((soon) => setTimeout(soon, 120));
    }
    first.missed = new Error(count > 1
        ? `strict mode violation: ${targetCode(target)} resolved to ${count} elements`
        : `Timeout ${wait}ms exceeded waiting for ${targetCode(target)}`);
    return first;
}

// Two targets are the same thing if they are found the same way.
export const sameTarget = (a, b) => Boolean(a && b) && targetCode(a) === targetCode(b);

// A few words for a target, for the stages panel.
function targetName(target) {
    // A thing known only by what is in it (a list by its first choice) goes by that.
    if (target.by === 'css' && target.text === ':scope' && target.in) return target.in.has || target.in.testid;
    const name = target.by === 'role' ? target.name : target.text;
    const short = name.length > 28 ? `${name.slice(0, 27)}…` : name;
    // One of several alike is named with what it is in: "Edit (Green tea)".
    const box = target.in && (target.in.has || target.in.testid);
    return box ? `${short} (${box.length > 20 ? `${box.slice(0, 19)}…` : box})` : short;
}

// A step in a few words, for the stages panel.
export function stepLabel(step) {
    switch (step.do) {
        case 'goto': return `Open ${step.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
        case 'click': return `Click ${targetName(step.target)}`;
        case 'dblclick': return `Double-click ${targetName(step.target)}`;
        case 'check': return `Tick ${targetName(step.target)}`;
        case 'uncheck': return `Untick ${targetName(step.target)}`;
        case 'fill': {
            if (step.env) return `Type ${step.env} into ${targetName(step.target)}`;
            if (step.random) return `Type “${step.text.split('{key}').join(`‹${keyWords(step.random)}›`)}”`;
            return `Type “${step.text.length > 18 ? `${step.text.slice(0, 17)}…` : step.text}”`;
        }
        case 'select': return `Choose ${step.value} in ${targetName(step.target)}`;
        case 'hover': return `Point at ${targetName(step.target)}`;
        case 'drag': return `Drag ${targetName(step.target)} to ${targetName(step.to)}`;
        case 'press': return `Press ${step.key.replace(/\+/g, ' + ')}`;
        case 'handover': return `By hand: ${step.note}`;
        case 'back': return 'Go back';
        case 'forward': return 'Go forward';
        case 'reload': return 'Reload the page';
        default: return step.do;
    }
}

// The line of code for a step, as it stands in the exported recording.
// `keyName(key)` says what a random key is called in the recording (see export.mjs).
// A thing with other ways to find it is written with them all, for `oneOf` in the helper to choose among.
export function stepCode(step, { keyName = () => 'key' } = {}) {
    const way = (target) => `page.${targetCode(target)}`;
    const on = !step.target ? 'page'
        : step.target.also && step.target.also.length ? `oneOf(${[step.target, ...step.target.also].map(way).join(', ')})` : way(step.target);
    if (step.do === 'fill' && step.random) {
        // The text around the key, written so that the key can stand in the middle of it.
        const around = step.text.split('{key}').map((part) => part.replace(/[\\`]/g, '\\$&').replace(/\$\{/g, '\\${').replace(/\n/g, '\\n'));
        return `await ${on}.fill(\`${around.join(`\${${keyName(step.random)}}`)}\`);`;
    }
    switch (step.do) {
        case 'goto': return `await page.goto(${quote(step.url)});`;
        case 'click': case 'dblclick': case 'check': case 'uncheck': return `await ${on}.${step.do}();`;
        // A user name or password is never written down: it is read from the environment as the demo runs.
        case 'fill': return step.env ? `await ${on}.fill(process.env.${step.env} || '');`
            : `await ${on}.fill(${quote(step.text)});`;
        case 'select': return `await ${on}.selectOption(${quote(step.value)});`;
        case 'hover': return `await ${on}.hover();`;
        case 'drag': {
            // Picked up and put down by the first way to each: where on each is part of the doing.
            const where = [step.from && `sourcePosition: { x: ${step.from.x}, y: ${step.from.y} }`, step.at && `targetPosition: { x: ${step.at.x}, y: ${step.at.y} }`].filter(Boolean);
            return `await ${way(step.target)}.dragTo(${way(step.to)}${where.length ? `, { ${where.join(', ')} }` : ''});`;
        }
        case 'press': return step.target ? `await ${on}.press(${quote(step.key)});`
            : `await page.keyboard.press(${quote(step.key)});`;
        case 'handover': return `await page.pause();   // by hand: ${step.note}, then press Right Arrow`;
        case 'back': return 'await page.goBack();';
        case 'forward': return 'await page.goForward();';
        case 'reload': return 'await page.reload();';
        default: return `// ${step.do}`;
    }
}

// Why a step did not go through, in a few words, from what Playwright said of it. This is
// what tells a recording that needs another way to find a thing from an app that was not
// ready, or a thing that was covered.
export function whyMissed(error) {
    const said = String((error && error.message) || error || '');
    const many = /resolved to (\d+) elements/.exec(said);
    if (many) return `${many[1]} things on the page fit these words: it has to be one`;
    if (/intercepts pointer events/.test(said)) return 'it was found, but something else was in front of it';
    if (/element is not visible/.test(said)) return 'it was found, but could not be seen';
    if (/element is not enabled/.test(said)) return 'it was found, but was switched off';
    if (/element is not stable/.test(said)) return 'it was found, but would not stay still';
    if (/outside of the viewport/.test(said)) return 'it was found, but off the screen';
    if (/Timeout \d+ms exceeded|waiting for/.test(said)) {
        return /locator resolved to/.test(said) ? 'it was found, but could not be used in time' : 'nothing on the page fit these words in time';
    }
    return said.split('\n')[0].replace(/^[\w.]+: /, '').slice(0, 140) || 'it did not go through';
}

// Play a step on a page. `typed` is what was typed while recording into a field whose text
// comes from the environment: it is used only if that variable is not set.
// `hold` waits for the presenter at a handover. `keyFor(key)` gives this run's random key.
// `wait` is how long a thing is looked for when there is more than one way to find it.
export async function runStep(page, step, { typed = '', hold, keyFor = (key) => randomKey(key.kind, key.length), wait = 8000 } = {}) {
    const on = step.target ? await pick(page, step.target, wait) : null;
    switch (step.do) {
        case 'goto': return page.goto(step.url);
        case 'click': case 'dblclick': case 'check': case 'uncheck': return on[step.do]();
        case 'fill':
            if (step.random) return on.fill(step.text.split('{key}').join(keyFor(step.random)));
            return on.fill(step.env ? (process.env[step.env] ?? typed) : step.text);
        case 'select': return on.selectOption(step.value);
        case 'hover': return on.hover();
        case 'drag': return on.dragTo(await pick(page, step.to, wait), { ...(step.from ? { sourcePosition: step.from } : {}), ...(step.at ? { targetPosition: step.at } : {}) });
        case 'press': return on ? on.press(step.key) : page.keyboard.press(step.key);
        case 'handover': return hold ? hold(step.note) : undefined;
        case 'back': return page.goBack();
        case 'forward': return page.goForward();
        case 'reload': return page.reload();
        default: return undefined;
    }
}
