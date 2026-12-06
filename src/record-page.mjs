// The recorder: runs inside the page on the stage and tells the app what the presenter does.
// It only watches. Clicks, typing and keys reach the page exactly as they would without it.
//
// For each thing touched it works out a target (see steps.mjs): the plainest way to find
// that thing which, on the page as it is now, finds it and nothing else.

export function recordPage(bindingName) {
    if (window !== window.top) return;   // only the page itself, not frames inside it
    const tell = (event) => { try { window[bindingName](event); } catch { /* the app has gone */ } };

    const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();
    const seen = (el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const all = (selector) => [...document.querySelectorAll(selector)].filter(seen);
    const only = (list) => list.length === 1;

    // The fields text can be typed into.
    const TYPED = ['text', 'search', 'email', 'url', 'tel', 'password', 'number', 'date', 'time',
        'datetime-local', 'month', 'week', 'color', 'range', ''];
    const isField = (el) => el.matches('textarea, select')
        || (el.matches('input') && TYPED.includes((el.getAttribute('type') || '').toLowerCase()));
    const isTextBox = (el) => (isField(el) && !el.matches('select')) || el.isContentEditable;

    // Sign-in fields. What is typed into them is not part of the recording: the demo reads
    // it from DEMO_USERNAME and DEMO_PASSWORD each time it runs.
    function envOf(el) {
        if (!el.matches('input')) return '';
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'password') return 'DEMO_PASSWORD';
        if (!['text', 'email', 'tel'].includes(type)) return '';
        if (/\busername\b/.test(el.autocomplete || '')) return 'DEMO_USERNAME';
        // The first field of a form that also asks for a password is the user name.
        if (el.form && el.form.querySelector('input[type="password"]')) {
            const first = el.form.querySelector('input[type="text"], input[type="email"], input[type="tel"], input:not([type])');
            if (first === el) return 'DEMO_USERNAME';
        }
        // Sign-in spread over two pages: the user name is asked for on its own.
        return /^(user(name)?|login|userid|user_id|identifier)$/i.test(el.name || el.id || '') ? 'DEMO_USERNAME' : '';
    }

    // The role a thing plays, where it is one Playwright can ask for by name.
    function roleOf(el) {
        const given = el.getAttribute('role');
        if (given) return given;
        const type = (el.getAttribute('type') || '').toLowerCase();
        if (el.matches('a[href]')) return 'link';
        if (el.matches('button, summary') || ['button', 'submit', 'reset'].includes(type)) return el.matches('summary') ? '' : 'button';
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (el.matches('h1, h2, h3, h4, h5, h6')) return 'heading';
        return '';
    }
    const ROLE_SELECTOR = {
        link: 'a[href], [role="link"]',
        button: 'button, input[type="button"], input[type="submit"], input[type="reset"], [role="button"]',
        checkbox: 'input[type="checkbox"], [role="checkbox"]',
        radio: 'input[type="radio"], [role="radio"]',
        heading: 'h1, h2, h3, h4, h5, h6, [role="heading"]',
    };

    // The name a thing goes by: what a screen reader would call it, near enough.
    function labelOf(el) {
        if (el.getAttribute('aria-label')) return clean(el.getAttribute('aria-label'));
        if (el.labels && el.labels.length) return clean(el.labels[0].textContent);
        return '';
    }
    function nameOf(el) {
        const label = labelOf(el);
        if (label) return label;
        if (el.matches('input')) return clean(el.value);
        const picture = el.querySelector('img[alt]');
        return clean(el.textContent) || (picture ? clean(picture.alt) : '') || clean(el.getAttribute('title'));
    }

    // The shortest CSS path that finds this thing and nothing else.
    function cssOf(el) {
        const plainId = (id) => id && !/\d{3,}|[:.]/.test(id);   // ids with long numbers are made up afresh each visit
        const parts = [];
        for (let at = el; at && at.nodeType === 1 && at !== document.documentElement; at = at.parentElement) {
            if (plainId(at.id)) {
                parts.unshift(`#${CSS.escape(at.id)}`);
            } else {
                const twins = [...at.parentElement.children].filter((c) => c.tagName === at.tagName);
                const nth = twins.length > 1 ? `:nth-of-type(${twins.indexOf(at) + 1})` : '';
                parts.unshift(at.tagName.toLowerCase() + nth);
            }
            const path = parts.join(' > ');
            if (document.querySelectorAll(path).length === 1) return path;
        }
        return parts.join(' > ');
    }

    // How to find a thing: the first way that finds it alone.
    function targetOf(el) {
        const testId = el.getAttribute('data-testid');
        if (testId && only(all(`[data-testid="${CSS.escape(testId)}"]`))) return { by: 'testid', text: testId };

        if (isField(el)) {
            const label = labelOf(el);
            if (label && only(all('input, textarea, select').filter((f) => labelOf(f) === label))) return { by: 'label', text: label };
            const hint = el.getAttribute('placeholder');
            if (hint && only(all('input, textarea').filter((f) => f.getAttribute('placeholder') === hint))) return { by: 'placeholder', text: hint };
        }

        const role = roleOf(el);
        const name = nameOf(el);
        if (ROLE_SELECTOR[role] && name && name.length <= 80
            && only(all(ROLE_SELECTOR[role]).filter((twin) => nameOf(twin) === name))) return { by: 'role', role, name };

        // Its words, if no other thing says exactly the same. A thing whose child says the
        // same words does not count twice: Playwright looks at the innermost one.
        const words = clean(el.textContent);
        if (words && words.length <= 60 && !el.matches('input, textarea, select')) {
            const twins = all('body *').filter((twin) => clean(twin.textContent) === words
                && ![...twin.children].some((child) => clean(child.textContent) === words));
            if (only(twins) && (twins[0] === el || el.contains(twins[0]))) return { by: 'text', text: words };
        }

        const title = el.getAttribute('title');
        if (title && only(all(`[title="${CSS.escape(title)}"]`))) return { by: 'title', text: title };
        const alt = el.getAttribute('alt');
        if (alt && only(all(`[alt="${CSS.escape(alt)}"]`))) return { by: 'alt', text: alt };
        return { by: 'css', text: cssOf(el) };
    }

    // The thing a click is meant for: the button or link around whatever was hit.
    const meant = (el) => el.closest('button, a[href], input, select, textarea, summary, label, [role="button"], '
        + '[role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"]') || el;

    let lastLabel = null;   // a click on a label is passed on to its field: note it, to count the two as one
    addEventListener('click', (e) => {
        if (!(e.target instanceof Element)) return;
        const el = meant(e.target);
        if (lastLabel && lastLabel.control === el && performance.now() - lastLabel.at < 80) return;
        lastLabel = el.matches('label') && el.control ? { control: el.control, at: performance.now() } : null;
        // Choosing in a list is told by the choice itself, below.
        if (el.matches('select, option')) return;
        if (el.matches('input[type="file"]')) return;
        tell({ do: 'click', target: targetOf(el) });
    }, true);

    addEventListener('dblclick', (e) => {
        if (e.target instanceof Element) tell({ do: 'dblclick', target: targetOf(meant(e.target)) });
    }, true);

    // Typing: each change tells the whole text so far; the app keeps the last.
    addEventListener('input', (e) => {
        const el = e.target;
        if (!(el instanceof Element)) return;
        if (el.matches('select')) {
            tell({ do: 'select', target: targetOf(el), value: el.value });
        } else if (isTextBox(el)) {
            const text = el.isContentEditable ? el.innerText : el.value;
            tell({ do: 'fill', target: targetOf(el), text, env: envOf(el) });
        }
    }, true);

    // A file is chosen in a window of the computer's own, which a demo cannot work: hand over.
    addEventListener('change', (e) => {
        const el = e.target;
        if (el instanceof Element && el.matches('input[type="file"]') && el.files.length) {
            tell({ do: 'handover', note: `choose the file ${el.files[0].name}` });
        }
    }, true);

    // Keys worth telling: named ones and shortcuts. Letters are told as typing, above.
    const NAMED = ['Enter', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
        'PageUp', 'PageDown', 'Home', 'End'];
    addEventListener('keydown', (e) => {
        if (['Control', 'Meta', 'Alt', 'Shift', 'Insert'].includes(e.key) || e.repeat) return;
        const held = e.ctrlKey || e.metaKey || e.altKey;
        if (!held && !NAMED.includes(e.key) && !/^F\d+$/.test(e.key)) return;
        // Copying and pasting use whatever is on the clipboard on the day: the typing is told instead.
        if ((e.ctrlKey || e.metaKey) && 'cvxaz'.includes(e.key.toLowerCase())) return;
        // Moving about inside a text with the arrows is not part of the story.
        const el = document.activeElement;
        const typing = el && el !== document.body && (isTextBox(el));
        if (typing && !held && /^(Arrow(Left|Right)|Home|End)$/.test(e.key)) return;

        const key = [e.ctrlKey && 'Control', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift',
            e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');
        const onThing = el && el !== document.body && el !== document.documentElement;
        tell({ do: 'press', key, target: onThing ? targetOf(el) : null });
    }, true);
}
