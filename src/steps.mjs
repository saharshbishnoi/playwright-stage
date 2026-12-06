// Steps: what a recording is made of, and the three things done with a step.
// It is shown in the stages panel (a label), played on the stage (run), and written into
// the exported recording (code).
//
// A step is a small object:
//
//     { do: 'goto', url }
//     { do: 'click' | 'dblclick' | 'check' | 'uncheck', target }
//     { do: 'fill', target, text }            with `secret: true` for a password
//     { do: 'select', target, value }
//     { do: 'press', key, target? }           no target means "wherever the keyboard is"
//     { do: 'handover', note }                something only the presenter can do by hand
//
// A target says how to find a thing on the page, the way Playwright likes to be told:
//
//     { by: 'role', role, name } | { by: 'label' | 'placeholder' | 'text' | 'title' | 'alt', text }
//     { by: 'testid', text } | { by: 'css', text }

// A piece of text as it is written in code: in single quotes.
export function quote(text) {
    return `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}

// The Playwright call that finds a target, without the leading `page.`.
export function targetCode(target) {
    const text = quote(target.text ?? '');
    switch (target.by) {
        case 'role': return `getByRole(${quote(target.role)}, { name: ${quote(target.name)}, exact: true })`;
        case 'label': return `getByLabel(${text}, { exact: true })`;
        case 'placeholder': return `getByPlaceholder(${text}, { exact: true })`;
        case 'text': return `getByText(${text}, { exact: true })`;
        case 'title': return `getByTitle(${text}, { exact: true })`;
        case 'alt': return `getByAltText(${text}, { exact: true })`;
        case 'testid': return `getByTestId(${text})`;
        default: return `locator(${text})`;
    }
}

// The same target as a live Playwright locator on a page.
export function locate(page, target) {
    const exact = { exact: true };
    switch (target.by) {
        case 'role': return page.getByRole(target.role, { name: target.name, exact: true });
        case 'label': return page.getByLabel(target.text, exact);
        case 'placeholder': return page.getByPlaceholder(target.text, exact);
        case 'text': return page.getByText(target.text, exact);
        case 'title': return page.getByTitle(target.text, exact);
        case 'alt': return page.getByAltText(target.text, exact);
        case 'testid': return page.getByTestId(target.text);
        default: return page.locator(target.text);
    }
}

// Two targets are the same thing if they are found the same way.
export const sameTarget = (a, b) => Boolean(a && b) && targetCode(a) === targetCode(b);

// A few words for a target, for the stages panel.
function targetName(target) {
    const name = target.by === 'role' ? target.name : target.text;
    return name.length > 28 ? `${name.slice(0, 27)}…` : name;
}

// A step in a few words, for the stages panel.
export function stepLabel(step) {
    switch (step.do) {
        case 'goto': return `Open ${step.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
        case 'click': return `Click ${targetName(step.target)}`;
        case 'dblclick': return `Double-click ${targetName(step.target)}`;
        case 'check': return `Tick ${targetName(step.target)}`;
        case 'uncheck': return `Untick ${targetName(step.target)}`;
        case 'fill': return step.secret ? `Type a password into ${targetName(step.target)}`
            : `Type “${step.text.length > 18 ? `${step.text.slice(0, 17)}…` : step.text}”`;
        case 'select': return `Choose ${step.value} in ${targetName(step.target)}`;
        case 'press': return `Press ${step.key.replace(/\+/g, ' + ')}`;
        case 'handover': return `By hand: ${step.note}`;
        default: return step.do;
    }
}

// The line of code for a step, as it stands in the exported recording.
export function stepCode(step) {
    const on = step.target ? `page.${targetCode(step.target)}` : 'page';
    switch (step.do) {
        case 'goto': return `await page.goto(${quote(step.url)});`;
        case 'click': case 'dblclick': case 'check': case 'uncheck': return `await ${on}.${step.do}();`;
        // A password is never written down: the recording reads it from DEMO_PASSWORD.
        case 'fill': return step.secret ? `await ${on}.fill(process.env.DEMO_PASSWORD || '');`
            : `await ${on}.fill(${quote(step.text)});`;
        case 'select': return `await ${on}.selectOption(${quote(step.value)});`;
        case 'press': return step.target ? `await ${on}.press(${quote(step.key)});`
            : `await page.keyboard.press(${quote(step.key)});`;
        case 'handover': return `await page.pause();   // by hand: ${step.note}, then press Right Arrow`;
        default: return `// ${step.do}`;
    }
}

// Play a step on a page. `secret` is the password typed while recording, if this step has one;
// `hold` waits for the presenter at a handover.
export async function runStep(page, step, { secret = '', hold } = {}) {
    const on = step.target ? locate(page, step.target) : null;
    switch (step.do) {
        case 'goto': return page.goto(step.url);
        case 'click': case 'dblclick': case 'check': case 'uncheck': return on[step.do]();
        case 'fill': return on.fill(step.secret ? secret : step.text);
        case 'select': return on.selectOption(step.value);
        case 'press': return on ? on.press(step.key) : page.keyboard.press(step.key);
        case 'handover': return hold ? hold(step.note) : undefined;
        default: return undefined;
    }
}
