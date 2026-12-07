// The recorder: runs inside the page on the stage and tells the app what the presenter does.
// It only watches. Clicks, typing and keys reach the page exactly as they would without it.
//
// For each thing touched it works out the ways of finding it (see steps.mjs), plainest
// first: each finds that thing and nothing else, as far as can be told from in here. The
// app then asks Playwright itself which of them hold (see `#refine` in stage.mjs), keeps
// the first that does as the target and the rest in reserve.

//
// It runs in the page and in every frame inside it: a thing in a frame is told from its
// own frame, and the app adds which frame that is.

export function recordPage(bindingName) {
    const tell = (event) => { try { window[bindingName](event); } catch { /* the app has gone */ } };

    const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();
    const seen = (el) => {
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const all = (selector) => [...document.querySelectorAll(selector)].filter(seen);
    const only = (list) => list.length === 1;

    // The things touched are numbered, so the app can ask after one by its number.
    const marked = new Map();
    const numbers = new WeakMap();
    let lastNumber = Math.floor(Math.random() * 1e9);   // never a number another page has used
    function markOf(el) {
        let number = numbers.get(el);
        if (!number) {
            number = ++lastNumber;
            numbers.set(el, number);
        }
        marked.delete(number);
        marked.set(number, el);
        if (marked.size > 40) marked.delete(marked.keys().next().value);   // the oldest is forgotten
        return number;
    }
    window[`${bindingName}Marked`] = (number) => marked.get(number) || null;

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

    const plainId = (id) => id && !/\d{3,}|[:.]/.test(id);   // ids with long numbers are made up afresh each visit
    // A thing by something it says of itself that does not depend on where it stands: its id,
    // its name, where a link goes, what kind of field it is. Nothing, if none of those finds it alone.
    function ownCss(el) {
        const tag = el.tagName.toLowerCase();
        const tries = plainId(el.id) ? [`#${CSS.escape(el.id)}`] : [];
        for (const says of ['name', 'href', 'aria-label', 'type', 'for', 'data-test', 'data-cy', 'data-id', 'value']) {
            const value = el.getAttribute(says);
            if (says === 'value' && !el.matches('input[type="radio"], input[type="checkbox"], option, button')) continue;
            if (value && value.length <= 150) tries.push(`${tag}[${says}="${value.replace(/["\\]/g, '\\$&')}"]`);
        }
        return tries.find((css) => { try { return document.querySelectorAll(css).length === 1; } catch { return false; } }) || '';
    }

    // The shortest CSS path that finds this thing and nothing else.
    function cssOf(el) {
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

    // What a thing may be one of several of: a row, a card, an item of a list, a part of the page.
    const BOXES = 'tr, li, article, section, fieldset, form, dialog, details, [role="row"], [role="listitem"], [role="article"], '
        + '[role="group"], [role="dialog"], [role="region"], [role="tabpanel"], [role="menu"], [role="listbox"], [data-testid]';
    // A thing that is one of several alike (the Edit button of every row) is found by what it
    // is in: the row or card around it, told from its like by words of its own.
    // `inner` finds the thing; `fits(el)` says whether another thing would be found by it too.
    function insideOf(el, inner, fits) {
        for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
            if (!box.matches(BOXES)) continue;
            if (!only([...box.querySelectorAll('*')].filter(seen).filter(fits))) continue;   // not the only one in it: look further out
            const testId = box.getAttribute('data-testid');
            if (testId && only(all(`[data-testid="${CSS.escape(testId)}"]`))) return { ...inner, in: { testid: testId } };
            const role = box.getAttribute('role');
            const kind = role && /^[a-z]+$/.test(role) ? `[role="${role}"]` : box.tagName.toLowerCase();
            const alike = all(kind);
            // Words in this box that are in none of its like. The thing's own words would not tell them apart.
            const own = clean(el.textContent).toLowerCase();
            const said = [...box.querySelectorAll('*')].filter((part) => !part.children.length && seen(part) && !el.contains(part))
                .map((part) => clean(part.textContent)).filter((words) => words && words.length <= 60 && words.toLowerCase() !== own);
            const words = said.find((text) => only(alike.filter((one) => clean(one.textContent).toLowerCase().includes(text.toLowerCase()))));
            if (words) return { ...inner, in: { css: kind, has: words } };
        }
        return null;
    }

    // The ways to find a thing, plainest first. From inside a part of the page that keeps
    // itself to itself (a shadow root) nothing can be counted from here, so the ways are
    // given as they are and Playwright, which sees in, is left to say which hold.
    // `hit` is what was really pressed, when that is something inside the thing meant: the
    // heading inside a card that is one big link, the words inside a button. Its own name and
    // words are ways to the same press, and often plainer ones.
    function waysOf(el, hit) {
        const apart = el.getRootNode() !== document;
        const alone = (list) => apart || only(list);
        const ways = [];
        const testId = el.getAttribute('data-testid');
        if (testId && alone(all(`[data-testid="${CSS.escape(testId)}"]`))) ways.push({ by: 'testid', text: testId });

        if (isField(el)) {
            const label = labelOf(el);
            if (label && alone(all('input, textarea, select').filter((f) => labelOf(f) === label))) ways.push({ by: 'label', text: label });
            const hint = el.getAttribute('placeholder');
            if (hint && alone(all('input, textarea').filter((f) => f.getAttribute('placeholder') === hint))) ways.push({ by: 'placeholder', text: hint });
        }

        // A list to choose from that has no label is known by its first choice ("Any kind"),
        // if no other list on the page offers the same.
        if (el.matches('select') && !apart && el.options.length) {
            const first = clean(el.options[0].textContent);
            if (first && first.length <= 60 && only(all('select').filter((list) => clean(list.textContent).toLowerCase().includes(first.toLowerCase())))) {
                ways.push({ by: 'css', text: ':scope', in: { css: 'select', has: first } });
            }
        }

        const role = roleOf(el);
        const name = nameOf(el);
        const named = ROLE_SELECTOR[role] && name && name.length <= 80;
        const sameName = (twin) => twin.matches(ROLE_SELECTOR[role]) && nameOf(twin) === name;
        if (named && alone(all(ROLE_SELECTOR[role]).filter(sameName))) ways.push({ by: 'role', role, name });

        // Its words, if no other thing says exactly the same. A thing whose child says the
        // same words does not count twice: Playwright looks at the innermost one.
        const words = clean(el.textContent);
        const worded = words && words.length <= 60 && !el.matches('input, textarea, select');
        const sameWords = (twin) => clean(twin.textContent) === words && ![...twin.children].some((child) => clean(child.textContent) === words);
        if (worded) {
            const twins = all('body *').filter(sameWords);
            if (apart || (only(twins) && (twins[0] === el || el.contains(twins[0])))) ways.push({ by: 'text', text: words });
        }

        const title = el.getAttribute('title');
        if (title && alone(all(`[title="${CSS.escape(title)}"]`))) ways.push({ by: 'title', text: title });
        const alt = el.getAttribute('alt');
        if (alt && alone(all(`[alt="${CSS.escape(alt)}"]`))) ways.push({ by: 'alt', text: alt });

        if (hit && hit !== el && el.contains(hit)) {
            for (const way of waysOf(hit)) {
                if (['testid', 'role', 'text', 'title', 'alt'].includes(way.by) && !way.in && !ways.some((had) => JSON.stringify(had) === JSON.stringify(way))) ways.push(way);
            }
        }
        if (!apart) {
            // By something it says of itself, wherever it stands.
            const own = ownCss(el);
            if (own) ways.push({ by: 'css', text: own });
            // One of several alike: by what it is in, and then by its name or its words there.
            if (named && !ways.some((way) => way.by === 'role')) {
                const inside = insideOf(el, { by: 'role', role, name }, sameName);
                if (inside) ways.push(inside);
            }
            if (worded && !ways.some((way) => way.by === 'text' || way.in)) {
                const inside = insideOf(el, { by: 'text', text: words }, (twin) => sameWords(twin));
                if (inside) ways.push(inside);
            }
            const place = cssOf(el);   // last, and always there: where it stands on the page
            if (!ways.some((way) => way.by === 'css' && way.text === place)) ways.push({ by: 'css', text: place });
        }
        return ways.length ? ways : [{ by: 'css', text: el.tagName.toLowerCase() }];
    }
    // A thing as it is told to the app: its target, the other ways to find it, and its number.
    function found(el, pressed) {
        const ways = waysOf(el, pressed);
        return { target: ways[0], others: ways.slice(1), mark: markOf(el) };
    }
    // What was really touched: inside a shadow root too, where an event's own target stops at the door.
    const hit = (e) => {
        const first = e.composedPath ? e.composedPath()[0] : e.target;
        return first instanceof Element ? first : (e.target instanceof Element ? e.target : null);
    };

    // The thing a click is meant for: the button or link around whatever was hit.
    const meant = (el) => el.closest('button, a[href], input, select, textarea, summary, label, [role="button"], '
        + '[role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"]') || el;

    // ------------------------------------------------------------------------------------
    // Pointing. Resting the mouse on a thing is not told, unless it is what brought into
    // view the thing pressed next: a menu that opens under the mouse. Then the pointing is
    // a step of its own before the press, or the press would find nothing to press.
    // ------------------------------------------------------------------------------------
    const over = [];                  // the last few things the mouse came onto, latest last
    const brought = new WeakMap();    // a thing that came into view while the mouse rested -> what it rested on
    let rested = null;                // what the mouse is on, and since when
    addEventListener('mouseover', (e) => {
        const on = hit(e);
        if (!on) return;
        over.push(on);
        if (over.length > 30) over.shift();
        rested = { on, at: performance.now() };
    }, true);
    addEventListener('mousedown', () => { rested = null; }, true);
    // What the page itself brings into view while the mouse rests (a menu opened by its own script).
    new MutationObserver((changes) => {
        if (!rested || performance.now() - rested.at > 700) return;
        for (const change of changes) {
            const shown = change.type === 'childList' ? [...change.addedNodes] : [change.target];
            for (const node of shown) {
                if (!(node instanceof Element)) continue;
                if (!node.contains(rested.on) && seen(node)) brought.set(node, rested.on);
                // A change to the thing rested on, or to what it is in, may show a menu inside it:
                // what floats over the page there and can now be seen counts as brought into view.
                // (A row that merely lights up under the mouse brings nothing.)
                if (change.type !== 'attributes' || node === document.body || node === document.documentElement) continue;
                const inside = node.getElementsByTagName('*');
                if (inside.length > 400) continue;
                for (const part of inside) {
                    if (part.contains(rested.on) || !seen(part)) continue;
                    if (['absolute', 'fixed'].includes(getComputedStyle(part).position)) brought.set(part, rested.on);
                }
            }
        }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden', 'aria-expanded'] });

    // The rules of the page's styles that show a thing only while the mouse is on another.
    let hoverRules = null;
    let sheetsThen = -1;
    function rulesOnHover() {
        if (hoverRules && sheetsThen === document.styleSheets.length) return hoverRules;
        sheetsThen = document.styleSheets.length;
        hoverRules = [];
        const SHOWS = ['display', 'visibility', 'opacity', 'transform', 'max-height', 'height', 'clip', 'clip-path', 'pointer-events', 'left', 'top'];
        const read = (rules) => {
            for (const rule of rules) {
                if (rule.cssRules && !rule.selectorText) read(rule.cssRules);   // inside a media query and the like
                if (!rule.selectorText || !rule.selectorText.includes(':hover') || !SHOWS.some((says) => rule.style && rule.style.getPropertyValue(says))) continue;
                for (const selector of rule.selectorText.split(',')) {
                    const at = selector.lastIndexOf(':hover');
                    // Only a plain "while the mouse is on this": not one wrapped in :not() or :has().
                    if (at < 0 || (selector.slice(0, at).split('(').length !== selector.slice(0, at).split(')').length)) continue;
                    const rest = selector.slice(at + 6);
                    const more = rest.search(/[\s>+~]/);
                    if (more < 0) continue;   // it shows the thing itself differently: nothing is brought into view
                    hoverRules.push({ whole: selector.trim(), source: (selector.slice(0, at + 6) + rest.slice(0, more)).trim() });
                }
            }
        };
        for (const sheet of document.styleSheets) {
            try { read(sheet.cssRules); } catch { /* another site's styles cannot be read */ }
        }
        return hoverRules;
    }
    // What the mouse must rest on for this thing to be in view, if anything.
    function pointedFirst(el) {
        // Brought into view by the page's own script while the mouse rested.
        for (let at = el; at && at !== document.body; at = at.parentElement) {
            const on = brought.get(at);
            if (on && on.isConnected && on !== el && !el.contains(on)) return on;
        }
        // Shown by a style only while the mouse is on something.
        for (const rule of rulesOnHover()) {
            let shown = null;
            try { shown = el.closest(rule.whole); } catch { continue; }
            if (!shown) continue;
            let sources = [];
            try { sources = [...document.querySelectorAll(rule.source)]; } catch { continue; }
            const source = sources.reverse().find((one) => one !== shown && one !== el);
            if (!source) continue;
            // The mouse came to the menu from the thing that opens it: that is what to point at.
            const from = [...over].reverse().find((one) => !shown.contains(one) && source.contains(one));
            return from ? meant(from) : source;
        }
        return null;
    }
    let lastPointed = null;
    function tellPointing(el) {
        const first = pointedFirst(el);
        if (!first || first === lastPointed) return;
        lastPointed = first;
        tell({ do: 'hover', ...found(first) });
    }

    // ------------------------------------------------------------------------------------
    // Dragging: a thing picked up and put down somewhere else. Told whether the page uses
    // the browser's own dragging or follows the mouse itself (a slider, a sortable list).
    // ------------------------------------------------------------------------------------
    let lastDrag = -1e9;   // when a drag was last told (long ago, to begin with): the click that ends one is part of it
    let lifted = null;   // what the mouse went down on, and where
    const placeIn = (el, e) => {
        const box = el.getBoundingClientRect();
        return { x: Math.round(e.clientX - box.left), y: Math.round(e.clientY - box.top) };
    };
    function tellDrag(from, start, to, end) {
        const there = waysOf(to);
        lastDrag = performance.now();
        tell({ do: 'drag', ...found(from), from: placeIn(from, start), to: there[0], toOthers: there.slice(1), toMark: markOf(to), at: placeIn(to, end) });
    }
    addEventListener('dragstart', (e) => { if (hit(e)) lifted = { el: hit(e), e, own: true }; }, true);
    addEventListener('drop', (e) => {
        if (lifted && lifted.own && hit(e)) tellDrag(lifted.el, lifted.e, hit(e), e);
        lifted = null;
    }, true);
    addEventListener('mousedown', (e) => { if (hit(e) && e.button === 0) lifted = { el: hit(e), e, own: false }; }, true);
    addEventListener('mouseup', (e) => {
        const was = lifted;
        lifted = null;
        if (!was || was.own || !hit(e)) return;
        const far = Math.hypot(e.clientX - was.e.clientX, e.clientY - was.e.clientY);
        // Not a drag: hardly moved; or words being picked out with the mouse, in a field or on the page.
        if (far < 12 || isTextBox(was.el) || was.el.matches('select, option') || String(getSelection()).trim()) return;
        // Where it was put down: what is under the mouse, but not the thing itself, which has
        // followed the mouse there. A knob is put down on its track, a card on the column under it.
        const under = document.elementsFromPoint(e.clientX, e.clientY).find((one) => one !== was.el && !was.el.contains(one)) || hit(e);
        tellDrag(was.el, was.e, under, e);
    }, true);

    let lastLabel = null;   // a click on a label is passed on to its field: note it, to count the two as one
    let lastEnter = -1e9;   // when Enter was last pressed (long ago, to begin with): it presses a form's button for you, which is not a press of yours
    let lastOver = null;    // for Alt + H, below
    addEventListener('mouseover', (e) => { lastOver = hit(e) || lastOver; }, true);
    addEventListener('click', (e) => {
        if (!hit(e)) return;
        const el = meant(hit(e));
        if (performance.now() - lastDrag < 120) return;   // the end of a drag, not a press
        // Enter in a field sends its form by pressing the form's button. The key is told; the press it made is not.
        if (e.detail === 0 && performance.now() - lastEnter < 400) return;
        if (lastLabel && lastLabel.control === el && performance.now() - lastLabel.at < 80) return;
        lastLabel = el.matches('label') && el.control ? { control: el.control, at: performance.now() } : null;
        // Choosing in a list is told by the choice itself, below.
        if (el.matches('select, option')) return;
        if (el.matches('input[type="file"]')) return;
        tellPointing(el);
        tell({ do: 'click', ...found(el, hit(e)) });
    }, true);

    addEventListener('dblclick', (e) => {
        if (hit(e)) tell({ do: 'dblclick', ...found(meant(hit(e)), hit(e)) });
    }, true);

    // Typing: each change tells the whole text so far; the app keeps the last.
    addEventListener('input', (e) => {
        const el = hit(e);
        if (!el) return;
        if (el.matches('select')) {
            tell({ do: 'select', ...found(el), value: el.value });
        } else if (isTextBox(el)) {
            const text = el.isContentEditable ? el.innerText : el.value;
            tell({ do: 'fill', ...found(el), text, env: envOf(el) });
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
        // Alt + H: point at whatever the mouse is on, as a step, where nothing else would tell of it.
        if (e.altKey && e.code === 'KeyH') {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (lastOver && lastOver.isConnected) tell({ do: 'hover', ...found(meant(lastOver)) });
            return;
        }
        const held = e.ctrlKey || e.metaKey || e.altKey;
        if (!held && !NAMED.includes(e.key) && !/^F\d+$/.test(e.key)) return;
        // Copying and pasting use whatever is on the clipboard on the day: the typing is told instead.
        if ((e.ctrlKey || e.metaKey) && 'cvxaz'.includes(e.key.toLowerCase())) return;
        // Moving about inside a text with the arrows is not part of the story.
        // Where the keyboard is: followed inside any shadow roots, where the page only knows the door.
        let el = document.activeElement;
        while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
        const typing = el && el !== document.body && (isTextBox(el));
        if (typing && !held && /^(Arrow(Left|Right)|Home|End)$/.test(e.key)) return;

        const key = [e.ctrlKey && 'Control', e.metaKey && 'Meta', e.altKey && 'Alt', e.shiftKey && 'Shift',
            e.key.length === 1 ? e.key.toUpperCase() : e.key].filter(Boolean).join('+');
        const onThing = el && el !== document.body && el !== document.documentElement;
        if (e.key === 'Enter') lastEnter = performance.now();
        tell({ do: 'press', key, ...(onThing ? found(el) : { target: null }) });
    }, true);
}
