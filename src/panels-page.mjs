// The two glass panels that float over the stage. This runs inside the page being shown.
//
// Left: the stages, like slides. Right: every option, in tabs, and "Export demo".
// Each panel is a small page of its own (a frame), so the site's styles cannot reach in,
// the panels' styles cannot leak out, and what is typed into a panel never reaches the site.
//
// The panels hold no facts of their own. The app sends a `view` whenever something
// changes and the panels draw it; a press on anything is sent back as a message.

export function panelsPage(bindingName) {
    if (window !== window.top) return;   // the stage itself only, not frames inside it
    const send = (message) => { try { window[bindingName](message); } catch { /* the app has gone */ } };

    const STYLE = `
        :root { color-scheme: light; --ink: #171a1f; --soft: #59606b; --faint: #8b919b;
            --line: rgba(20, 24, 30, .11); --fill: rgba(255, 255, 255, .58); --accent: #2EAD33; }
        * { box-sizing: border-box; }
        html, body { margin: 0; background: transparent; }
        body { font: 300 12.5px/1.35 "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", sans-serif;
            color: var(--ink); -webkit-font-smoothing: antialiased; user-select: none; cursor: default; }
        .left { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
        .bar { display: flex; align-items: center; gap: 4px; padding: 10px 10px 8px 14px; }
        .bar b { font-weight: 400; font-size: 13px; letter-spacing: .01em; flex: 1; }
        button { font: inherit; color: inherit; border: 0; background: none; padding: 0; cursor: pointer; }
        button:focus-visible, input:focus-visible { outline: 1.5px solid var(--accent); outline-offset: 1px; }
        .ib { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; color: var(--soft); }
        .ib:hover { background: var(--fill); color: var(--ink); }
        .ib[disabled] { opacity: .3; pointer-events: none; }
        .ib svg { width: 12px; height: 12px; fill: currentColor; }
        .ib.live { color: var(--accent); }
        .ib.live svg { animation: pulse 1.6s ease-in-out infinite; }
        @keyframes pulse { 50% { opacity: .35; } }
        @media (prefers-reduced-motion: reduce) { .ib.live svg { animation: none; } }

        .list { flex: 1; overflow-y: auto; padding: 2px 10px 10px; scrollbar-width: thin; }
        .card { border-radius: 12px; padding: 6px; margin-bottom: 8px; border: 1px solid transparent; }
        .card:hover { background: rgba(255, 255, 255, .35); }
        .card.now { background: var(--fill); border-color: var(--accent); }
        .thumb { position: relative; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden;
            background: rgba(20, 24, 30, .06); border: 1px solid var(--line); }
        .thumb img { width: 100%; height: 100%; object-fit: cover; object-position: top; display: block; }
        .n { position: absolute; left: 6px; top: 6px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
            background: rgba(255, 255, 255, .86); font-weight: 400; font-size: 11px; line-height: 18px; text-align: center; }
        .meta { display: flex; align-items: baseline; gap: 6px; padding: 6px 2px 1px; }
        .name { flex: 1; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .count, .hint, .act { color: var(--faint); font-size: 11px; }
        .acts { display: none; gap: 10px; padding: 2px 2px 0; }
        .card:hover .acts, .card:focus-within .acts { display: flex; }
        .act:hover { color: var(--ink); }
        ol { list-style: none; margin: 4px 0 0; padding: 0 2px; }
        li { display: flex; gap: 7px; align-items: baseline; padding: 1.5px 0; color: var(--soft); font-size: 11.5px; }
        li::before { content: ""; flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--line); transform: translateY(-1px); }
        li.ok::before { background: var(--accent); }
        li.missed::before { background: #d4483b; }
        li.missed { color: #a3362c; }
        li.doing { color: var(--ink); }
        li.doing::before { background: var(--ink); }
        .tail { border: 1px dashed var(--line); }
        .tail .name { color: var(--soft); }
        .empty { padding: 18px 8px; color: var(--soft); text-align: center; }
        .foot { padding: 8px 10px 10px; border-top: 1px solid var(--line); display: grid; gap: 6px; }
        .wide { height: 30px; border-radius: 9px; background: var(--fill); border: 1px solid var(--line);
            display: flex; align-items: center; justify-content: center; gap: 8px; }
        .wide:hover { background: rgba(255, 255, 255, .8); }
        .wide[disabled] { opacity: .45; pointer-events: none; }
        .wide.go { background: var(--accent); border-color: transparent; color: #fff; font-weight: 400; }
        .wide.go:hover { filter: brightness(1.06); background: var(--accent); }
        kbd { font: inherit; font-size: 10.5px; padding: 1px 6px; border-radius: 5px; border: 1px solid var(--line); color: var(--soft); }
        input[type="text"], input[type="number"] { font: inherit; color: var(--ink); height: 28px; border-radius: 8px; padding: 0 9px;
            border: 1px solid var(--line); background: rgba(255, 255, 255, .7); min-width: 0; user-select: text; }
        .ask { display: none; }
        .ask.on { display: block; width: 100%; }

        .chip { display: none; }
        body.hidden .left > *, body.hidden .right > * { display: none; }
        body.hidden .chip { display: grid; width: 40px; height: 40px; place-items: center; }
        body.hidden .chip svg { width: 13px; height: 13px; fill: var(--accent); }

        .tabs { display: flex; gap: 2px; padding: 8px 8px 0; align-items: center; }
        .tab { height: 26px; padding: 0 10px; border-radius: 8px; color: var(--soft); }
        .tab:hover { color: var(--ink); }
        .tab.on { background: var(--fill); color: var(--ink); font-weight: 400; }
        .tabs .ib { margin-left: auto; }
        .body { padding: 8px 14px 4px; }
        .row { display: flex; align-items: center; gap: 10px; padding: 7px 0; }
        .row + .row { border-top: 1px solid var(--line); }
        .row.sub { padding: 5px 0 7px; border-top: 0; margin-top: -3px; }
        .row.off { opacity: .4; pointer-events: none; }
        .what { flex: 1; min-width: 0; }
        .what span { display: block; color: var(--faint); font-size: 11px; }
        .sub .what { color: var(--soft); }
        .sw { flex: none; width: 30px; height: 18px; border-radius: 9px; background: rgba(20, 24, 30, .16); position: relative; transition: background .15s; }
        .sw::after { content: ""; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: #fff; transition: transform .15s; }
        .sw[aria-checked="true"] { background: var(--accent); }
        .sw[aria-checked="true"]::after { transform: translateX(12px); }
        .num { display: flex; align-items: center; gap: 5px; color: var(--faint); font-size: 11px; }
        .num input { width: 62px; text-align: right; }
        input[type="color"] { width: 30px; height: 22px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: none; }
        .field { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 6px 0; }
        .field label { color: var(--soft); font-size: 11px; }
        .field .line { display: flex; gap: 6px; }
        .field input { flex: 1; }
        .small { height: 28px; padding: 0 11px; border-radius: 8px; background: var(--fill); border: 1px solid var(--line); }
        .small:hover { background: rgba(255, 255, 255, .8); }
        .say { color: var(--soft); font-size: 11px; overflow-wrap: anywhere; min-height: 15px; }
        .say a { color: var(--ink); text-decoration: underline; cursor: pointer; }
    `;

    // The shapes of the small icons, each drawn in a 12 by 12 box.
    const ICON = {
        record: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z',
        play: 'M3 1.6v8.8l7.2-4.4z',
        stop: 'M2.5 2.5h7v7h-7z',
        hide: 'M2 5.4h8v1.2H2z',
        add: 'M5.4 2h1.2v3.4H10v1.2H6.6V10H5.4V6.6H2V5.4h3.4z',
    };

    let view = null;        // what the app last told us to draw
    let left = null;        // the two frames, once they are on the page
    let right = null;
    const open = new Set(); // the stages whose steps are showing
    let asking = null;      // what the name being typed is for: { rename: id } or { add: true }

    // Make an element inside one of the panels.
    const make = (doc, tag, cls, text) => {
        const el = doc.createElement(tag);
        if (cls) el.className = cls;
        if (text !== undefined) el.textContent = text;
        return el;
    };
    const icon = (doc, name) => {
        const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 12 12');
        const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', ICON[name]);
        svg.appendChild(path);
        return svg;
    };
    const iconButton = (doc, name, title, message) => {
        const b = make(doc, 'button', 'ib');
        b.title = title;
        b.setAttribute('aria-label', title);
        b.appendChild(icon(doc, name));
        b.onclick = () => send(message);
        return b;
    };

    // One floating pane of glass with a page of its own inside.
    function pane(id) {
        const frame = document.createElement('iframe');
        frame.id = id;
        frame.setAttribute('data-stage', '');
        frame.title = 'Playwright Stage';
        const look = {
            position: 'fixed', 'z-index': '2147483647', border: '0', margin: '0', padding: '0', display: 'none',
            'max-width': 'none', 'max-height': 'none', 'min-width': '0', 'min-height': '0', opacity: '1',
            transform: 'none', filter: 'none', 'border-radius': '18px', 'color-scheme': 'light',
            background: 'rgba(243, 244, 246, .68)',
            'backdrop-filter': 'blur(26px) saturate(150%)',
            'box-shadow': '0 0 0 1px rgba(15, 18, 24, .10), inset 0 0 0 1px rgba(255, 255, 255, .55), 0 20px 50px -14px rgba(15, 18, 24, .38)',
        };
        // Marked important, so that a rule of the site's about frames cannot move or hide the panel.
        for (const [key, value] of Object.entries(look)) frame.style.setProperty(key, value, 'important');
        document.documentElement.appendChild(frame);
        const doc = frame.contentDocument;
        doc.head.appendChild(make(doc, 'style', '', STYLE));
        // Keys that mean something to the stage work wherever the keyboard is.
        doc.addEventListener('keydown', stageKeys, true);
        return { frame, doc };
    }
    const place = (frame, box) => {
        for (const key of ['left', 'right', 'top', 'bottom', 'width', 'height']) {
            frame.style.setProperty(key, box[key] === undefined ? 'auto' : `${box[key]}px`, 'important');
        }
    };

    // Insert (or Alt + S, for keyboards without it) adds a stage. While a preview plays,
    // the keys that move it on are passed to the stage even if a panel has the keyboard.
    function stageKeys(e) {
        if (!view) return;
        if (e.key === 'Insert' || (e.altKey && e.code === 'KeyS')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (view.mode !== 'playing') ask({ add: true });
        } else if (view.mode === 'playing' && e.view !== window && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
            e.preventDefault();
            window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key }));
        }
    }
    addEventListener('keydown', stageKeys, true);

    // Show the name box, ready to type in.
    function ask(what) {
        if (view.hidden) send({ type: 'ui', hidden: false });
        asking = what;
        const box = left.doc.querySelector('.ask');
        const stage = what.rename ? view.stages.find((s) => s.id === what.rename) : null;
        box.value = stage ? stage.name : `Stage ${view.stages.length + 1}`;
        box.classList.add('on');
        box.focus();
        box.select();
    }

    // ----------------------------------------------------------------------------------
    // The left panel: stages.
    // ----------------------------------------------------------------------------------
    function buildLeft() {
        const { doc } = left;
        const root = make(doc, 'div', 'left');
        const bar = make(doc, 'div', 'bar');
        bar.append(make(doc, 'b', '', 'Stages'),
            iconButton(doc, 'record', 'Record', { type: 'record' }),
            iconButton(doc, 'play', 'Play the demo on the stage', { type: 'play' }),
            iconButton(doc, 'stop', 'Stop', { type: 'stop' }),
            iconButton(doc, 'hide', 'Hide the panels', { type: 'ui', hidden: true }));
        const list = make(doc, 'div', 'list');
        const foot = make(doc, 'div', 'foot');
        const box = make(doc, 'input', 'ask');
        box.type = 'text';
        box.placeholder = 'Name this stage';
        box.setAttribute('aria-label', 'Name this stage');
        box.onkeydown = (e) => {
            if (e.key === 'Enter' && box.value.trim()) {
                send(asking.rename ? { type: 'rename', id: asking.rename, name: box.value.trim() } : { type: 'addStage', name: box.value.trim() });
            }
            if (e.key === 'Enter' || e.key === 'Escape') {
                box.classList.remove('on');
                asking = null;
                window.focus();   // hand the keyboard back to the stage
            }
        };
        const add = make(doc, 'button', 'wide add');
        add.append(icon(doc, 'add'), make(doc, 'span', '', 'Add stage'), make(doc, 'kbd', '', 'Insert'));
        add.querySelector('svg').style.cssText = 'width:10px;height:10px;fill:currentColor';
        add.onclick = () => ask({ add: true });
        foot.append(box, add);
        root.append(bar, list, foot);

        const chip = make(doc, 'button', 'chip');
        chip.title = 'Show the panels';
        chip.setAttribute('aria-label', 'Show the panels');
        chip.appendChild(icon(doc, 'record'));
        chip.onclick = () => send({ type: 'ui', hidden: false });
        doc.body.append(root, chip);
    }

    // The steps of a stage, as a short list.
    function stepList(doc, steps, doing) {
        const ol = make(doc, 'ol');
        steps.forEach((step, i) => {
            const li = make(doc, 'li', i === doing ? 'doing' : step.state, step.label);
            ol.appendChild(li);
        });
        return ol;
    }

    function drawLeft() {
        const { doc } = left;
        const playing = view.mode === 'playing';
        const [rec, play, stop] = doc.querySelectorAll('.bar .ib');
        rec.classList.toggle('live', view.mode === 'recording');
        rec.title = view.mode === 'recording' ? 'Recording: press to pause' : 'Record';
        rec.disabled = playing;
        play.disabled = playing || !view.url;
        stop.disabled = !playing;
        doc.querySelector('.add').disabled = playing;

        const list = doc.querySelector('.list');
        const scrolled = list.scrollTop;
        list.replaceChildren();
        view.stages.forEach((stage, i) => {
            const now = playing && view.at && view.at.stage === i;
            const card = make(doc, 'div', now ? 'card now' : 'card');
            const thumb = make(doc, 'div', 'thumb');
            if (stage.thumb) {
                const img = make(doc, 'img');
                img.src = stage.thumb;
                img.alt = '';
                thumb.appendChild(img);
            }
            thumb.appendChild(make(doc, 'span', 'n', String(i + 1)));
            const meta = make(doc, 'div', 'meta');
            const name = make(doc, 'span', 'name', stage.name);
            name.title = 'Double-click to rename';
            name.ondblclick = () => ask({ rename: stage.id });
            const count = `${stage.steps.length} step${stage.steps.length === 1 ? '' : 's'}`;
            meta.append(name, make(doc, 'span', 'count', now && view.at.waiting ? 'press →' : count));
            card.append(thumb, meta);
            thumb.onclick = () => { if (open.has(stage.id)) open.delete(stage.id); else open.add(stage.id); drawLeft(); };

            if (!playing) {
                const acts = make(doc, 'div', 'acts');
                const act = (text, title, message) => {
                    const b = make(doc, 'button', 'act', text);
                    b.title = title;
                    b.onclick = () => send(message);
                    acts.appendChild(b);
                };
                act('Rename', 'Give this stage another name', null);
                acts.lastChild.onclick = () => ask({ rename: stage.id });
                act('Join', 'Take out the pause, keeping the steps', { type: 'join', id: stage.id });
                act('Remove', 'Take out this stage and its steps', { type: 'remove', id: stage.id });
                card.appendChild(acts);
            }
            if (now || open.has(stage.id)) card.appendChild(stepList(doc, stage.steps, now && !view.at.waiting ? view.at.step : -1));
            list.appendChild(card);
            if (now) card.scrollIntoView({ block: 'nearest' });
        });

        // What has been done since the last stage.
        if (view.tail.length) {
            const now = playing && view.at && view.at.stage === view.stages.length;
            const card = make(doc, 'div', now ? 'card tail now' : 'card tail');
            const meta = make(doc, 'div', 'meta');
            meta.append(make(doc, 'span', 'name', 'Not yet a stage'), make(doc, 'span', 'count', now && view.at.waiting ? 'press →' : ''));
            card.append(meta, stepList(doc, view.tail.slice(-6), now && !view.at.waiting ? view.at.step - Math.max(0, view.tail.length - 6) : -1));
            if (!playing) {
                const acts = make(doc, 'div', 'acts');
                const undo = make(doc, 'button', 'act', 'Undo last step');
                undo.onclick = () => send({ type: 'undo' });
                acts.appendChild(undo);
                card.appendChild(acts);
            }
            list.appendChild(card);
        }
        // The end of a preview: the last screen is held, as it will be in the demo.
        if (playing && view.at && view.at.stage === view.stages.length && !view.tail.length) {
            const card = make(doc, 'div', 'card tail now');
            const meta = make(doc, 'div', 'meta');
            meta.append(make(doc, 'span', 'name', 'The end'), make(doc, 'span', 'count', 'press \u2192'));
            card.appendChild(meta);
            list.appendChild(card);
        }
        if (!view.stages.length && !view.tail.length) {
            list.appendChild(make(doc, 'div', 'empty', view.url
                ? 'Use the site as you would in the demo. Press Insert whenever the screen is worth talking about.'
                : 'Type the address of your web app in the Demo tab to begin.'));
        }
        if (!playing) list.scrollTop = scrolled;
    }

    // ----------------------------------------------------------------------------------
    // The right panel: options in tabs, and export.
    // ----------------------------------------------------------------------------------
    const TABS = [['look', 'Look'], ['pace', 'Pace'], ['run', 'Run'], ['demo', 'Demo']];

    function buildRight() {
        const { doc } = right;
        const root = make(doc, 'div', 'right');
        const tabs = make(doc, 'div', 'tabs');
        tabs.setAttribute('role', 'tablist');
        for (const [id, name] of TABS) {
            const tab = make(doc, 'button', 'tab', name);
            tab.setAttribute('role', 'tab');
            tab.dataset.tab = id;
            tab.onclick = () => send({ type: 'ui', tab: id });
            tabs.appendChild(tab);
        }
        tabs.appendChild(iconButton(doc, 'hide', 'Hide the panels', { type: 'ui', hidden: true }));
        const body = make(doc, 'div', 'body');
        const foot = make(doc, 'div', 'foot');
        const go = make(doc, 'button', 'wide go', 'Export demo');
        go.onclick = () => send({ type: 'export' });
        foot.append(make(doc, 'div', 'say'), go);
        root.append(tabs, body, foot);
        doc.body.appendChild(root);
    }

    // A switch for a feature, with the numbers that belong to it underneath.
    function featureRows(doc, body, feature) {
        const row = make(doc, 'div', 'row');
        const what = make(doc, 'div', 'what', feature.name);
        what.appendChild(make(doc, 'span', '', feature.hint));
        const sw = make(doc, 'button', 'sw');
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-checked', String(feature.on));
        sw.setAttribute('aria-label', feature.name);
        sw.onclick = () => send({ type: 'feature', id: feature.id, on: !feature.on });
        row.append(what, sw);
        body.appendChild(row);
        for (const setting of view.settings.filter((s) => s.name && s.needs && s.needs[0] === feature.id)) {
            body.appendChild(settingRow(doc, setting, !feature.on));
        }
    }

    function settingRow(doc, setting, off) {
        const row = make(doc, 'div', setting.needs ? 'row sub' : 'row');
        if (off) row.classList.add('off');
        row.appendChild(make(doc, 'div', 'what', setting.name));
        const input = make(doc, 'input');
        input.setAttribute('aria-label', setting.name);
        if (setting.kind === 'colour') {
            input.type = 'color';
            input.value = setting.value;
            input.onchange = () => send({ type: 'setting', key: setting.key, value: input.value });
            row.appendChild(input);
        } else {
            input.type = 'number';
            input.min = setting.min;
            input.max = setting.max;
            input.step = setting.step;
            input.value = setting.value;
            input.onchange = () => send({ type: 'setting', key: setting.key, value: Number(input.value) });
            const num = make(doc, 'div', 'num');
            num.append(input, make(doc, 'span', '', setting.unit));
            row.appendChild(num);
        }
        return row;
    }

    // A line of text to fill in, with an optional button beside it.
    function textField(doc, label, value, placeholder, done, button) {
        const field = make(doc, 'div', 'field');
        const input = make(doc, 'input');
        input.type = 'text';
        input.value = value;
        input.placeholder = placeholder;
        input.setAttribute('aria-label', label);
        const commit = () => done(input.value.trim());
        input.onkeydown = (e) => { if (e.key === 'Enter') commit(); };
        const line = make(doc, 'div', 'line');
        line.appendChild(input);
        if (button) {
            const b = make(doc, 'button', 'small', button);
            b.onclick = commit;
            line.appendChild(b);
        } else {
            input.onchange = commit;
        }
        field.append(make(doc, 'label', '', label), line);
        return field;
    }

    function drawRight() {
        const { doc } = right;
        for (const tab of doc.querySelectorAll('.tab')) {
            tab.classList.toggle('on', tab.dataset.tab === view.tab);
            tab.setAttribute('aria-selected', String(tab.dataset.tab === view.tab));
        }
        // Leave the body alone while something in it is being typed into.
        const typing = doc.activeElement && doc.activeElement.matches('.body input[type="text"], .body input[type="number"]');
        const body = doc.querySelector('.body');
        if (!typing || body.dataset.tab !== view.tab) {
            body.dataset.tab = view.tab;
            body.replaceChildren();
            if (view.tab === 'demo') {
                body.append(
                    textField(doc, 'Name', view.name, 'My demo', (name) => send({ type: 'name', name })),
                    textField(doc, 'Address', view.url, 'https://your-app.example', (url) => send({ type: 'open', url }), view.url ? 'Open' : 'Begin'),
                );
                const where = make(doc, 'div', 'say', `Exports go to ${view.exportsTo}`);
                const again = make(doc, 'button', 'act', 'Start over');
                again.title = 'Forget the recording and begin again';
                again.style.padding = '8px 0 6px';
                again.onclick = () => send({ type: 'clear' });
                body.append(where, again);
                if (!view.url) body.querySelectorAll('input')[1].focus();
            } else {
                for (const setting of view.settings.filter((s) => s.name && !s.needs && s.tab === view.tab)) body.appendChild(settingRow(doc, setting, false));
                for (const feature of view.features.filter((f) => f.tab === view.tab)) featureRows(doc, body, feature);
            }
        }

        const say = doc.querySelector('.foot .say');
        say.replaceChildren(view.say || '');
        if (view.exported) {
            const show = make(doc, 'a', '', 'Show folder');
            show.onclick = () => send({ type: 'reveal' });
            say.append(' ', show);
        }
        const go = doc.querySelector('.go');
        go.disabled = view.mode === 'playing' || !(view.stages.length || view.tail.length);
    }

    // ----------------------------------------------------------------------------------
    // Putting it on the page, and keeping it there.
    // ----------------------------------------------------------------------------------
    function layout() {
        const edge = 14;
        left.doc.body.classList.toggle('hidden', view.hidden);
        left.frame.style.setProperty('display', 'block', 'important');   // out of sight until there is something to draw
        if (view.hidden) {
            place(left.frame, { left: edge, bottom: edge, width: 40, height: 40 });
            left.frame.style.setProperty('border-radius', '20px', 'important');
        } else {
            // A frame does not stretch between top and bottom by itself, so its height is given.
            place(left.frame, { left: edge, top: edge, width: 236, height: innerHeight - 2 * edge });
            left.frame.style.setProperty('border-radius', '18px', 'important');
        }
        // The right panel is as tall as what is in it, and steps aside while a preview plays.
        const away = view.hidden || view.mode === 'playing';
        right.frame.style.setProperty('display', away ? 'none' : 'block', 'important');
        if (!away) {
            place(right.frame, { right: edge, top: edge, width: 276, height: 60 });
            const tall = right.doc.querySelector('.right').offsetHeight;
            place(right.frame, { right: edge, top: edge, width: 276, height: Math.min(tall, innerHeight - 2 * edge) });
        }
    }

    function mount() {
        left = pane('stage-left');
        right = pane('stage-right');
        buildLeft();
        buildRight();
        if (view) draw();
    }
    function draw() {
        drawLeft();
        drawRight();
        layout();
        // A name being asked for keeps the keyboard, even if the panels were hidden a moment ago.
        const box = left.doc.querySelector('.ask');
        if (asking && left.doc.activeElement !== box) box.focus();
    }

    // What the app calls.
    window.__stageUI = {
        render(next) {
            view = next;
            if (left && right) draw();
        },
        // Make a small picture for a stage card out of a full screenshot.
        shrink: (jpeg) => new Promise((done) => {
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = 400;
                canvas.height = Math.round(400 * Math.min(img.height / img.width, 0.5625));
                canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, Math.round(400 * img.height / img.width));
                done(canvas.toDataURL('image/jpeg', 0.72));
            };
            img.onerror = () => done('');
            img.src = `data:image/jpeg;base64,${jpeg}`;
        }),
    };

    const start = () => {
        mount();
        send({ type: 'hello' });
        // If the site rebuilds its page and drops the panels, put them back.
        new MutationObserver(() => {
            if (!left.frame.isConnected || !right.frame.isConnected) {
                left.frame.remove();
                right.frame.remove();
                mount();
            }
        }).observe(document.documentElement, { childList: true });
        addEventListener('resize', () => { if (view) layout(); });
    };
    if (document.documentElement) {
        start();
    } else {
        // The page has not begun yet: wait for its first element.
        const waiting = new MutationObserver(() => {
            if (!document.documentElement) return;
            waiting.disconnect();
            start();
        });
        waiting.observe(document, { childList: true });
    }
}
