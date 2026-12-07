// The panels and the browser bar. This page holds no facts about the demo: the app sends
// a `view` whenever something changes and this draws it; a press on anything is sent back
// as a message. What is only about looking (which tab is open, which stage is unfolded)
// is kept here.
const { send, on } = window.stage;
const $ = (id) => document.getElementById(id);

// The shapes of the small icons, each drawn in a 12 by 12 box.
const ICON = {
    record: 'M6 1.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z',
    play: 'M3 1.6v8.8l7.2-4.4z',
    playOne: 'M1.2 1.8h9.6v8.4H1.2zM2.4 3v6h7.2V3zM4.7 4.1v3.8L8 6z',
    clear: 'M6 1.1a4.9 4.9 0 1 0 0 9.8a4.9 4.9 0 0 0 0-9.8zM3.1 3.95l4.95 4.95a3.6 3.6 0 0 1-4.95-4.95zM3.95 3.1a3.6 3.6 0 0 1 4.95 4.95z',
    stop: 'M2.5 2.5h7v7h-7z',
    present: 'M1.5 2.2h9v6.4h-9zM2.7 3.4v4h6.6v-4zM4 9.4h4v1.1H4z',
    add: 'M5.4 2h1.2v3.4H10v1.2H6.6V10H5.4V6.6H2V5.4h3.4z',
    back: 'M7.6 1.8l.9.9L5.2 6l3.3 3.3-.9.9L3.4 6z',
    forward: 'M4.4 1.8l-.9.9L6.8 6 3.5 9.3l.9.9L8.6 6z',
    reload: 'M6 1.6a4.4 4.4 0 1 0 4.2 5.7H8.9A3.2 3.2 0 1 1 6 2.8c.9 0 1.7.4 2.2.9L6.6 5.4h3.8V1.6L9.1 2.9A4.4 4.4 0 0 0 6 1.6z',
    tools: 'M4.1 3.1l.8.8L2.8 6l2.1 2.1-.8.8L1.2 6zM7.9 3.1l-.8.8L9.2 6 7.1 8.1l.8.8L10.8 6z',
};

let view = null;         // what the app last told us to draw
let tab = 'look';        // the open tab of the right panel
const open = new Set();  // the stages whose steps are showing
let asking = null;       // what the name being typed is for: { rename: id } or { add: true }
let editing = null;      // the step being changed by hand
let dragging = false;    // while a stage or a step is being dragged
let drawn = '';          // what the stages panel last drew, to leave it alone when nothing in it has changed
// While something is dragged, what shows only under the mouse is hidden, so nothing moves
// beneath it. (A moment after the drag begins: a page that changes as a drag starts can
// make the browser give the drag up.)
const drag = (on) => {
    dragging = on;
    setTimeout(() => document.body.classList.toggle('dragging', dragging));
};
let picked = null;       // the stage picked (with the right mouse button, or by playing it), for the button that plays one stage
let pressed = null;      // a press on a stage's picture, held a moment in case it is the first of two
let wantClips = true;    // with pictures and video: a video of each stage by itself
let wantGifs = true;     // and a GIF of each
let removing = '';       // the project whose Remove has been pressed once, and waits to be pressed again

const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
};
// Draw the icon named on each element that asks for one.
for (const el of document.querySelectorAll('[data-icon]')) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICON[el.dataset.icon]);
    path.setAttribute('fill-rule', 'evenodd');
    svg.appendChild(path);
    el.appendChild(svg);
    if (el.title) el.setAttribute('aria-label', el.title);
}

// --------------------------------------------------------------------------------------
// The stage: where it sits, and its browser bar.
// --------------------------------------------------------------------------------------

// Tell the app where the stage is, so it can lay the site exactly over it.
function reportBounds() {
    const box = $('screen').getBoundingClientRect();
    send({ type: 'bounds', x: box.x, y: box.y, width: box.width, height: box.height });
    drawSizes();
}
// The common sizes for a stage. One press sizes the window so the stage is exactly that
// size; the one the stage is at now is marked, and one the screen has no room for is off.
function drawSizes() {
    const box = $('screen').getBoundingClientRect();
    $('sizes').replaceChildren(...((view && view.sizes) || []).map((size) => {
        const button = make('button', 'size', `${size.width}\u00d7${size.height}`);
        // Within a point is at that size: some desktops give a window a size that is not a whole number.
        const now = Math.abs(box.width - size.width) < 1 && Math.abs(box.height - size.height) < 1;
        button.classList.toggle('on', now);
        button.setAttribute('aria-pressed', String(now));
        button.disabled = !size.fits;
        button.title = size.fits
            ? `Make the stage ${size.width} by ${size.height}`
            : `This screen has no room for a stage of ${size.width} by ${size.height}`;
        button.onclick = () => send({ type: 'size', width: size.width, height: size.height });
        return button;
    }));
}
new ResizeObserver(reportBounds).observe($('screen'));
addEventListener('resize', reportBounds);

for (const way of ['back', 'forward', 'reload', 'devtools']) $(way).onclick = () => send({ type: way });
// The address shows where the stage is, except while one is being typed.
let typingAddress = false;
$('address').oninput = () => { typingAddress = true; };
$('address').onblur = () => { typingAddress = false; if (view) drawBar(); };
$('address').onkeydown = (e) => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    typingAddress = false;
    send({ type: 'open', url: e.target.value.trim() });
};

// --------------------------------------------------------------------------------------
// The left panel: stages.
// --------------------------------------------------------------------------------------
$('record').onclick = () => send({ type: 'record' });
$('play').onclick = () => send({ type: 'play' });                          // the whole demo, from the start
$('play-one').onclick = () => { if (picked) send({ type: 'play', id: picked }); };   // the picked stage alone, from where the site is
$('stop').onclick = () => send({ type: 'stop' });
$('present').onclick = () => send({ type: 'present' });
$('add').onclick = () => ask({ add: true });
// The steps that are not yet a stage; the stages stay. Undo is offered beside what the app says.
$('clear').onclick = () => send({ type: 'clear' });
// A random key, into the field the keyboard is in on the stage.
$('key-digits').onclick = () => send({ type: 'key', kind: 'digits', length: Number($('key-length').value) });
$('key-letters').onclick = () => send({ type: 'key', kind: 'letters', length: Number($('key-length').value) });
$('key-again').onclick = () => send({ type: 'key', again: true });

// Show the name box, ready to type in.
function ask(what) {
    if (!view || view.mode === 'playing') return;
    // While a step or a stage is being recorded again, Insert (and Add stage) says it is done.
    if (view.redo && what.add) return send({ type: 'redoDone' });
    asking = what;
    const box = $('ask');
    const stage = what.rename ? view.stages.find((s) => s.id === what.rename) : null;
    box.value = stage ? stage.name : `Stage ${view.stages.length + 1}`;
    box.classList.add('on');
    box.focus();
    box.select();
}
$('ask').onkeydown = (e) => {
    const box = e.target;
    if (e.key === 'Enter' && box.value.trim()) {
        send(asking.rename ? { type: 'rename', id: asking.rename, name: box.value.trim() } : { type: 'addStage', name: box.value.trim() });
    }
    if (e.key === 'Enter' || e.key === 'Escape') {
        box.classList.remove('on');
        box.blur();
        asking = null;
    }
};

// Insert (or Alt + S) adds a stage from here too; on the stage itself the app catches it.
// While a preview waits, the keys that move it on work even with the keyboard in a panel.
addEventListener('keydown', (e) => {
    if (e.key === 'Insert' || (e.altKey && e.code === 'KeyS')) {
        e.preventDefault();
        ask({ add: true });
    } else if (view && view.mode === 'playing' && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
        e.preventDefault();
        send({ type: 'advance' });
    } else if (view && view.presenting && e.key === 'Escape') {
        send({ type: 'stop' });   // Esc ends a presentation
    }
}, true);

// The steps of a stage, as a short list.
// `into` is the stage the steps belong to (0 for the steps since the last stage). Unless a
// preview is playing, a step can be pressed to change it and dragged to another place.
function stepList(steps, doing, into) {
    // Nothing is changed by hand while a preview plays, nor while something is being recorded again.
    const playing = view.mode === 'playing' || Boolean(view.redo);
    const ol = make('ol');
    steps.forEach((step, i) => {
        const li = make('li', i === doing ? 'doing' : step.state);
        if (view.redo && view.redo.steps.includes(step.id)) li.classList.add('again');   // in the place of what is being done again
        if (!playing && editing === step.id) {
            li.classList.add('editing');
            li.appendChild(stepEditor(step));
        } else {
            const label = make('span', 'label', step.label);
            // A step that missed in the last preview says why, under its name.
            if (step.state === 'missed' && step.why) label.appendChild(make('span', 'why', step.why));
            li.appendChild(label);
        }
        if (!playing && editing !== step.id) {
            li.title = 'Press to change or remove, drag to move';
            li.onclick = () => {
                editing = step.id;
                drawLeft();
                // The keyboard goes to the first thing that can be changed, at once: a moment
                // later it could take the keyboard from a field already being typed in.
                const first = $('list').querySelector('.edit input');
                if (first) {
                    first.focus();
                    first.select();
                }
            };
            li.draggable = true;
            li.ondragstart = (e) => {
                e.stopPropagation();
                drag(true);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(STEP, String(step.id));
            };
            li.ondragend = () => { drag(false); drawLeft(); };
        }
        if (!playing) {
            // A step dropped on this one goes before it.
            dropHere(li, STEP, (id) => send({ type: 'stepMove', id, to: into, before: step.id }));
        }
        ol.appendChild(li);
    });
    return ol;
}

// Shown on a card while one of its steps, or all of them, is being recorded again: what
// is happening, and the two ways out of it.
function againBar() {
    const bar = make('div', 'again-bar');
    bar.appendChild(make('span', '', view.redo.whole
        ? 'Do this stage again on the site. Its steps are replaced by what you do.'
        : 'Do this step again on the site. It is replaced by what you do.'));
    const done = make('button', 'act', 'Done');
    done.title = 'Keep what was done (Insert does the same)';
    done.onclick = () => send({ type: 'redoDone' });
    const cancel = make('button', 'act', 'Cancel');
    cancel.title = 'Put back what was there before';
    cancel.onclick = () => send({ type: 'redoCancel' });
    bar.append(done, cancel);
    return bar;
}

// What is being dragged is told by a kind of its own, so a step is never taken for a stage.
const STEP = 'text/x-stage-step';
const STAGE = 'text/x-stage-stage';
// Let something of this kind be dropped on an element, which is marked while it is over it.
function dropHere(el, kind, dropped) {
    el.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(kind)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        el.classList.add('over');
    });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => {
        const id = Number(e.dataTransfer.getData(kind));
        if (!id) return;
        e.preventDefault();
        e.stopPropagation();
        drag(false);
        el.classList.remove('over');
        dropped(id);
    });
}

// A step being changed by hand: the words it is found by, what it types (or chooses,
// presses, opens), and a way to take it out. Enter saves, Esc leaves it as it was.
function stepEditor(step) {
    const form = make('div', 'edit');
    form.dataset.step = step.id;
    const box = (text, label) => {
        const input = make('input');
        input.type = 'text';
        input.value = text;
        input.placeholder = label;
        input.title = label;
        input.setAttribute('aria-label', label);
        return input;
    };
    const find = step.find === null ? null : box(step.find, 'Found by these words');
    const value = step.value === null ? null : box(step.value, 'What it types, chooses, presses or opens');
    const done = (save) => {
        if (editing !== step.id) return;
        editing = null;
        if (save) send({ type: 'stepEdit', id: step.id, find: find ? find.value : undefined, value: value ? value.value : undefined });
        drawLeft();
    };
    for (const input of [find, value]) {
        if (!input) continue;
        input.onkeydown = (e) => {
            if (e.key === 'Enter') done(true);
            if (e.key === 'Escape') done(false);
        };
        form.appendChild(input);
    }
    const acts = make('div', 'acts');
    const act = (text, press) => {
        const b = make('button', 'act', text);
        b.onclick = (e) => { e.stopPropagation(); press(); };
        acts.appendChild(b);
    };
    if (find || value) act('Save', () => done(true));
    act('Record again', () => { editing = null; send({ type: 'stepRecord', id: step.id }); drawLeft(); });
    act('Remove step', () => { editing = null; send({ type: 'stepRemove', id: step.id }); drawLeft(); });
    act('Cancel', () => done(false));
    form.appendChild(acts);
    return form;
}

function drawLeft() {
    const playing = view.mode === 'playing';
    if (playing) editing = null;
    // While a step is being changed or something is being dragged, the list is left as it
    // is: drawing it again would take the typing, or the thing being dragged, away.
    if (dragging || (editing && $('list').querySelector(`.edit[data-step="${editing}"]`))) return;
    // Nor is it drawn again when nothing it shows has changed: a press that began on a
    // thing must end on the same thing to count.
    const now = JSON.stringify([view.mode, view.url, view.stages, view.tail, view.at, view.keyAgain, view.redo, picked, [...open], editing]);
    if (now === drawn) return;
    drawn = now;
    $('record').classList.toggle('live', view.mode === 'recording');
    $('record').title = view.mode === 'recording' ? 'Recording: press to pause' : 'Record';
    $('record').disabled = playing || !view.url;
    $('play').disabled = playing || !view.url;
    // The picked stage is the one the second button plays, alone and from where the site is.
    const alone = view.stages.find((stage) => stage.id === picked);
    if (!alone) picked = null;
    $('play-one').disabled = playing || !alone;
    $('play-one').title = alone
        ? `Play "${alone.name}" alone, from where the site is now`
        : 'Play one stage alone: right-click a stage to pick it, or double-click its picture to play it';
    $('play-one').setAttribute('aria-label', $('play-one').title);
    $('stop').disabled = !playing;
    $('present').disabled = playing || !view.url;
    $('add').disabled = playing || !view.url;
    $('clear').disabled = playing || !view.tail.length;
    $('key-digits').disabled = $('key-letters').disabled = view.mode !== 'recording';
    $('key-again').disabled = view.mode !== 'recording' || !view.keyAgain;

    const list = $('list');
    const scrolled = list.scrollTop;
    list.replaceChildren();
    view.stages.forEach((stage, i) => {
        const now = playing && view.at && view.at.stage === i;
        const card = make('div', now ? 'card now' : 'card');
        card.classList.toggle('picked', stage.id === picked);
        card.oncontextmenu = (e) => {
            e.preventDefault();
            if (playing) return;
            picked = picked === stage.id ? null : stage.id;
            drawLeft();
        };
        const thumb = make('div', 'thumb');
        if (stage.thumb) {
            const img = make('img');
            img.src = stage.thumb;
            img.alt = '';
            thumb.appendChild(img);
        }
        thumb.appendChild(make('span', 'n', String(i + 1)));
        thumb.title = 'Press to show or hide the steps, double-click to play this stage alone, drag to move it';
        thumb.dataset.stage = stage.id;
        // One press shows or hides the steps, a moment later: two presses play the stage instead.
        thumb.onclick = () => {
            clearTimeout(pressed);
            pressed = setTimeout(() => { if (open.has(stage.id)) open.delete(stage.id); else open.add(stage.id); drawLeft(); }, 240);
        };
        if (!playing) {
            // Dragged by its picture, a stage goes before the stage it is dropped on (or
            // last, dropped below them all). A step dropped on a stage goes to its end.
            thumb.draggable = true;
            thumb.ondragstart = (e) => {
                drag(true);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData(STAGE, String(stage.id));
                e.dataTransfer.setDragImage(card, 24, 24);
            };
            thumb.ondragend = () => { drag(false); drawLeft(); };
            dropHere(card, STAGE, (id) => send({ type: 'move', id, before: stage.id }));
            dropHere(card, STEP, (id) => send({ type: 'stepMove', id, to: stage.id, before: null }));
        }
        const meta = make('div', 'meta');
        const name = make('span', 'name', stage.name);
        name.title = 'Double-click to rename';
        name.ondblclick = () => ask({ rename: stage.id });
        // Beside the name: how many steps or, while it plays, that it is playing (or waiting
        // for the key); and after a preview, how many of its steps did not find their target.
        const missed = stage.steps.filter((step) => step.state === 'missed').length;
        const steps = `${stage.steps.length} step${stage.steps.length === 1 ? '' : 's'}`;
        const tally = make('span', 'count', now ? (view.at.waiting ? 'press →' : 'playing') : missed ? `${missed} missed` : steps);
        if (!now && missed) tally.classList.add('bad');
        meta.append(name, tally);
        card.append(thumb, meta);

        // What can be done to the stage is always there, so a card is the same height whether
        // or not a preview is playing; while one plays, none of it can be pressed.
        {
            const acts = make('div', 'acts');
            const act = (text, title, press) => {
                const b = make('button', 'act', text);
                b.title = title;
                b.onclick = press;
                b.disabled = playing;
                acts.appendChild(b);
            };
            act('Rename', 'Give this stage another name', () => ask({ rename: stage.id }));
            act('Join', 'Take out the pause, keeping the steps', () => send({ type: 'join', id: stage.id }));
            act('Remove', 'Take out this stage and its steps', () => send({ type: 'remove', id: stage.id }));
            act('Record again', 'Do this stage again on the site: what you do takes the place of its steps', () => send({ type: 'stageRecord', id: stage.id }));
            card.appendChild(acts);
        }
        // A stage with something being recorded again in it says so, and shows its steps.
        const again = view.redo && view.redo.stage === stage.id;
        if (again) card.appendChild(againBar());
        // The steps show only when asked for: a card does not open by itself when it plays.
        if (again || open.has(stage.id)) card.appendChild(stepList(stage.steps, now && !view.at.waiting ? view.at.step : -1, stage.id));
        list.appendChild(card);
    });

    // What has been done since the last stage.
    const atEnd = playing && view.at && view.at.stage === view.stages.length;
    if (view.tail.length) {
        const card = make('div', atEnd ? 'card tail now' : 'card tail');
        const meta = make('div', 'meta');
        meta.append(make('span', 'name', 'Not yet a stage'), make('span', 'count', atEnd && view.at.waiting ? 'press →' : ''));
        const hidden = Math.max(0, view.tail.length - 6);   // only the last few are shown
        card.appendChild(meta);
        if (view.redo && view.redo.stage === 0) card.appendChild(againBar());
        card.appendChild(stepList(view.tail.slice(-6), atEnd && !view.at.waiting ? view.at.step - hidden : -1, 0));
        if (!playing) dropHere(card, STEP, (id) => send({ type: 'stepMove', id, to: 0, before: null }));
        const acts = make('div', 'acts');
        const undo = make('button', 'act', 'Undo last step');
        undo.onclick = () => send({ type: 'undo' });
        undo.disabled = playing;
        acts.appendChild(undo);
        card.appendChild(acts);
        list.appendChild(card);
    } else if (atEnd) {
        // The end of a preview: the last screen is held, as it will be in the demo.
        const card = make('div', 'card tail now');
        const meta = make('div', 'meta');
        meta.append(make('span', 'name', 'The end'), make('span', 'count', 'press →'));
        card.appendChild(meta);
        list.appendChild(card);
    }
    if (!view.stages.length && !view.tail.length) {
        list.appendChild(make('div', 'empty', view.url
            ? 'Use the site as you would in the demo. Press Insert whenever the screen is worth talking about.'
            : 'Stages will appear here, like slides.'));
    }
    // The list stays where it was scrolled to. Only if the stage being played is out of
    // sight is it brought in, and then no further than it has to be.
    list.scrollTop = scrolled;
    const playingNow = playing && list.querySelector('.card.now');
    if (playingNow) playingNow.scrollIntoView({ block: 'nearest' });
}
// A double-click on a stage's picture plays that stage alone, and picks it, so the button
// that plays one stage plays it again. (Listened for here, on the list: the picture itself
// may have been drawn afresh between the two presses.)
$('list').addEventListener('dblclick', (e) => {
    const thumb = e.target instanceof Element && e.target.closest('.thumb');
    const id = thumb && Number(thumb.dataset.stage);
    if (!id || !view || view.mode === 'playing') return;
    clearTimeout(pressed);
    picked = id;
    send({ type: 'play', id });
    drawLeft();
});
// A stage dropped below all the stages goes last.
dropHere($('list'), STAGE, (id) => send({ type: 'move', id, before: null }));

// --------------------------------------------------------------------------------------
// The right panel: options in tabs, and export.
// --------------------------------------------------------------------------------------
for (const button of document.querySelectorAll('.tab')) {
    button.onclick = () => { tab = button.dataset.tab; removing = ''; drawRight(true); };
}
$('export').onclick = () => send({ type: 'export' });

function settingRow(setting, off) {
    const row = make('div', setting.needs ? 'row sub' : 'row');
    if (off) row.classList.add('off');
    row.appendChild(make('div', 'what', setting.name));
    const input = make('input');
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
        const num = make('div', 'num');
        num.append(input, make('span', '', setting.unit));
        row.appendChild(num);
    }
    return row;
}

// A switch for a feature, with the numbers that belong to it underneath.
function featureRows(body, feature) {
    const row = make('div', 'row');
    const what = make('div', 'what', feature.name);
    what.appendChild(make('span', '', feature.hint));
    const sw = make('button', 'sw');
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', String(feature.on));
    sw.setAttribute('aria-label', feature.name);
    sw.onclick = () => send({ type: 'feature', id: feature.id, on: !feature.on });
    row.append(what, sw);
    body.appendChild(row);
    for (const setting of view.settings.filter((s) => s.name && s.needs && s.needs[0] === feature.id)) {
        body.appendChild(settingRow(setting, !feature.on));
    }
}

// The projects the app keeps: the one on the stage is marked, a press on another takes it
// up, and Remove asks once more before it takes a project out for good.
function projectRows(body) {
    const head = make('div', 'head');
    const fresh = make('button', 'act', 'New project');
    fresh.title = 'Keep this one and begin another';
    fresh.disabled = view.mode === 'playing' || !view.url;
    fresh.onclick = () => send({ type: 'newProject' });
    head.append(make('b', '', 'Projects'), fresh);
    body.appendChild(head);

    const today = new Date().toDateString();
    for (const project of view.projects) {
        const onStage = project.id === view.project;
        const row = make('div', onStage ? 'project now' : 'project');
        const used = new Date(project.used);
        const when = used.toDateString() === today
            ? used.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
            : used.toLocaleDateString([], { day: 'numeric', month: 'short' });
        let where = project.url;
        try { where = new URL(project.url).host || where; } catch { /* shown as it is */ }
        const pick = make('button', 'pick');
        pick.append(make('span', 'name', project.name), make('span', 'count', `${where} \u00b7 ${when}`));
        pick.title = onStage ? 'This project is on the stage' : 'Open this project';
        pick.disabled = view.mode === 'playing';
        pick.onclick = () => send({ type: 'project', id: project.id });
        const remove = make('button', 'act', removing === project.id ? 'For good?' : 'Remove');
        remove.title = 'Take this project out for good';
        remove.disabled = view.mode === 'playing';
        remove.onclick = () => {
            if (removing === project.id) send({ type: 'removeProject', id: project.id });
            removing = removing === project.id ? '' : project.id;
            drawRight(true);
        };
        row.onmouseleave = () => { if (removing === project.id) { removing = ''; drawRight(true); } };
        row.append(pick, remove);
        body.appendChild(row);
    }
    body.appendChild(make('div', 'say', view.projects.length
        ? `Kept as you work, in ${view.projectsIn}`
        : 'What you record is kept as a project as you work, and is here the next time you start.'));
}

function drawRight(changedTab) {
    for (const button of document.querySelectorAll('.tab')) {
        button.classList.toggle('on', button.dataset.tab === tab);
        button.setAttribute('aria-selected', String(button.dataset.tab === tab));
    }
    // Leave the body alone while something in it is being typed into.
    const body = $('body');
    const typing = body.contains(document.activeElement) && document.activeElement.matches('input[type="text"], input[type="number"]');
    if (changedTab || !typing) {
        body.replaceChildren();
        if (tab === 'demo') {
            const field = make('div', 'field');
            const input = make('input');
            input.type = 'text';
            input.value = view.name;
            input.setAttribute('aria-label', 'Name');
            input.onchange = () => send({ type: 'name', name: input.value.trim() });
            field.append(make('label', '', 'Name'), input);
            // Keep the demo in a file, to open again another day.
            const pair = make('div', 'pair');
            const openIt = make('button', 'small', 'Open\u2026');
            openIt.onclick = () => send({ type: 'load' });
            const saveIt = make('button', 'small', 'Save\u2026');
            saveIt.disabled = !view.url;
            saveIt.onclick = () => send({ type: 'save' });
            pair.append(openIt, saveIt);
            // Pictures of each stage and a video of the whole demo, for where the demo cannot be played.
            const shoot = make('button', 'small', 'Export pictures and video');
            shoot.title = 'Plays the demo once through, at the size the stage is now, and saves a picture of each stage and a video of it all';
            shoot.disabled = view.mode === 'playing' || !(view.stages.length || view.tail.length);
            shoot.onclick = () => send({ type: 'film', clips: wantClips, gifs: wantGifs });
            const media = make('div', 'pair');
            media.appendChild(shoot);
            // Besides the pictures and the video of it all: a video and a GIF of each stage alone.
            const also = make('div', 'also');
            const choice = (text, title, on, flip) => {
                const b = make('button', on ? 'chip on' : 'chip', text);
                b.title = title;
                b.setAttribute('aria-pressed', String(on));
                b.onclick = () => { flip(); drawRight(true); };
                also.appendChild(b);
            };
            also.appendChild(make('span', '', 'and of each stage:'));
            choice('a video', 'A video of each stage by itself, in clips', wantClips, () => { wantClips = !wantClips; });
            choice('a GIF', 'A GIF of each stage by itself, in clips', wantGifs, () => { wantGifs = !wantGifs; });
            body.append(field, pair, media, also, make('div', 'say', `Exports go to ${view.exportsTo}`));

            // Sign-in details are read from the environment each time the demo runs.
            const env = make('div', 'env');
            if (view.env.length) {
                env.append('Signing in is read live from: ');
                view.env.forEach((one, i) => {
                    if (i) env.append(', ');
                    env.append(make('code', '', one.name), ' ', make('span', one.set ? 'set' : 'unset', one.set ? '(set)' : '(not set: the preview types what you typed)'));
                });
            } else {
                env.append('If the demo signs in, the user name and password are kept out of it and read from ',
                    make('code', '', 'DEMO_USERNAME'), ' and ', make('code', '', 'DEMO_PASSWORD'), ' as it runs.');
            }
            if (view.envFile) env.append(make('div', 'say', `To keep them between starts, put them in ${view.envFile}`));
            const again = make('button', 'act', 'Start over');
            again.title = 'Take out every stage and step, and begin again at the same address';
            again.style.padding = '8px 0 6px';
            again.disabled = view.mode === 'playing' || !(view.stages.length || view.tail.length);
            again.onclick = () => send({ type: 'startOver' });
            body.append(env, again);
            if (view.projects) projectRows(body);
        } else {
            for (const setting of view.settings.filter((s) => s.name && !s.needs && s.tab === tab)) body.appendChild(settingRow(setting, false));
            for (const feature of view.features.filter((f) => f.tab === tab)) featureRows(body, feature);
        }
    }

    const say = $('say');
    say.replaceChildren(view.say || '');
    if (view.exported) {
        const show = make('a', '', 'Show folder');
        show.onclick = () => send({ type: 'reveal' });
        say.append(' ', show);
    }
    if (view.cleared) {
        const undo = make('a', '', 'Undo');
        undo.onclick = () => send({ type: 'unclear' });
        say.append(' ', undo);
    }
    $('export').disabled = view.mode === 'playing' || !(view.stages.length || view.tail.length);
    $('version').textContent = view.version ? `v${view.version}` : '';   // which release this is
}

function drawBar() {
    const playing = view.mode === 'playing';
    for (const id of ['back', 'forward', 'reload']) $(id).disabled = playing || !view.url;
    $('devtools').disabled = !view.url;
    const address = $('address');
    address.disabled = playing;
    if (!typingAddress) address.value = view.address || view.url;
}

// --------------------------------------------------------------------------------------
// What the app tells us.
// --------------------------------------------------------------------------------------
on('view', (next) => {
    view = next;
    document.body.classList.toggle('presenting', view.presenting);
    document.body.classList.toggle('recording', view.mode === 'recording' && !view.presenting);   // a green edge round the stage
    drawBar();
    drawSizes();
    drawLeft();
    drawRight(false);
});
on('ask', () => ask({ add: true }));

// --------------------------------------------------------------------------------------
// Filming. While video of the demo is being made, the app sends pictures of the stage as
// it plays. Each is drawn on a canvas here, the browser makes video of the canvas as it
// changes, and the video is sent back piece by piece for the app to write to a file.
//
// There is one video of the whole demo and, if asked for, one of each stage besides. Each
// is a reel with a number, begun and ended when the app says: 0 is the whole demo.
// --------------------------------------------------------------------------------------
let film = null;                  // { reels, wanted } and, once the first picture has come, { canvas, stream, mime, kind }
let filmed = Promise.resolve();   // what is still to be done, in the order it came
const later = (work) => { filmed = filmed.then(work).catch(() => {}); };

// Begin a reel: video of the canvas from now until the reel is ended, sent a piece each second.
function beginReel(number) {
    const recorder = new MediaRecorder(film.stream, { mimeType: film.mime, videoBitsPerSecond: 8e6 });
    const { kind } = film;
    recorder.ondataavailable = (e) => later(async () => {
        if (e.data.size) send({ type: 'filmed', reel: number, kind, chunk: await e.data.arrayBuffer() });
    });
    recorder.start(1000);
    film.reels.set(number, { recorder, began: performance.now() });
}
// End a reel, and say after its last piece that it has ended and how long it is.
async function endReel(reels, number) {
    const reel = reels.get(number);
    reels.delete(number);
    if (!reel) return;
    await new Promise((stopped) => { reel.recorder.onstop = stopped; reel.recorder.stop(); });
    const ms = performance.now() - reel.began;
    later(() => send({ type: 'filmed', reel: number, end: true, ms }));
}

on('film', (message) => later(async () => {
    if (message.start) {
        film = { reels: new Map(), wanted: [0] };
    } else if (message.frame && film) {
        const picture = await createImageBitmap(new Blob([message.frame], { type: 'image/jpeg' }));
        if (!film.canvas) {
            // The video is the size of the first picture (made even, which MP4 needs), and an
            // MP4 if this browser can make one: it plays in more places than a WebM.
            film.canvas = make('canvas');
            film.canvas.width = picture.width - (picture.width % 2);
            film.canvas.height = picture.height - (picture.height % 2);
            film.stream = film.canvas.captureStream(30);
            film.mime = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
                .find((one) => MediaRecorder.isTypeSupported(one));
            film.kind = film.mime.startsWith('video/mp4') ? 'mp4' : 'webm';
            for (const number of film.wanted) beginReel(number);
            film.wanted = [];
        }
        film.canvas.getContext('2d').drawImage(picture, 0, 0, film.canvas.width, film.canvas.height);
        picture.close();
    } else if (message.open && film) {
        if (film.canvas) beginReel(message.open); else film.wanted.push(message.open);
    } else if (message.close && film) {
        film.wanted = film.wanted.filter((number) => number !== message.close);
        await endReel(film.reels, message.close);
    } else if (message.stop && film) {
        const { reels } = film;
        film = null;
        for (const number of [...reels.keys()]) await endReel(reels, number);
        later(() => send({ type: 'filmed', done: true }));   // after the last piece of the last reel
    }
}));
send({ type: 'hello' });
reportBounds();
$('address').focus();
