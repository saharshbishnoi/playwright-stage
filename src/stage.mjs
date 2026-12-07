// The stage: what the app knows and does, apart from its window.
//
// It keeps the recording, takes in what the recorder sees, plays the demo back as a
// preview, and exports it. The window around it (see electron/main.mjs) is its `host`:
//
//     host.page            the Playwright page showing the site
//     host.show(view)      draw this in the panels
//     host.picture()       a small picture of the stage, as a data: address
//     host.clean()         forget cookies and everything the site has stored
//     host.focus()         give the stage the keyboard
//     host.reveal(folder)  open a folder in the computer's file manager
//     host.env()           read sign-in details from the .env file again; says which file (see env.mjs)
//     host.confirm({ question, detail, yes })   ask before a lot is taken out at once; true to go on.
//                          `yes` is the word for the button that does it. Without it, nothing is asked
//     host.snap(file)      write a picture of the stage, as it is now, to a file
//     host.film({ video, clips, gifs })   film the stage, until told to stop. `video` is the file of
//                          the whole demo, without its ending. It gives back { clip(base), stop() }:
//                          `clip` says a stage begins, and names its own files; `stop` says what was made
//
// The panels only draw the `view` they are sent and send back messages such as
// { type: 'addStage', name }. Each message is checked before it is acted on, and none can
// name a file or a command.
//
// Given somewhere to keep projects (see projects.mjs), the demo on the stage is a project:
// it is kept a moment after each change, with no Save to press, and the one used last is
// taken up again at the next start.
import { mkdir, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { envName, envPart } from './env.mjs';
import { envNames, exportDemo, folderName } from './export.mjs';
import { FEATURES, SETTINGS, defaults, dress, holdForKey } from './kit.mjs';
import { recordPage } from './record-page.mjs';
import { locate, randomKey, runStep, sameTarget, stepLabel, whyMissed } from './steps.mjs';

// The hands a preview watches, to mark a step that could not find its target.
// (Waiting for a thing to be there is among them: smooth scrolling does that before it scrolls.)
const HANDS = ['waitFor', 'hover', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption', 'dragTo'];
const SEEN = ['click', 'dblclick', 'fill', 'select', 'press', 'hover', 'drag', 'handover'];    // what the recorder may tell
const KINDS = [...SEEN, 'check', 'uncheck', 'goto', 'back', 'forward', 'reload'];   // what a saved demo may hold
const POINTED = ['click', 'dblclick', 'check', 'uncheck', 'fill', 'select', 'hover', 'drag'];   // the kinds that need a target
const WAYS = ['role', 'label', 'placeholder', 'text', 'title', 'alt', 'testid', 'css'];
const short = (value, most) => String(value ?? '').slice(0, most);
const many = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;   // "1 step", "3 steps"
// The roles a thing is asked for by, when Playwright says what it is and what it is called.
const ASKED_BY = ['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option',
    'treeitem', 'textbox', 'searchbox', 'combobox', 'spinbutton', 'slider', 'heading', 'img', 'cell', 'gridcell', 'row', 'listitem'];

// An address as typed, made whole: "localhost:3000" and "example.com" both work.
export function wholeAddress(typed) {
    const text = String(typed || '').trim();
    if (!text) return '';
    if (/^(https?|file):\/\//i.test(text)) return text;
    const local = /^(localhost|127\.|\[::1\]|[^./]+(:\d+)?(\/|$))/i.test(text);
    return `${local ? 'http' : 'https'}://${text}`;
}

// A target as it arrives from outside, checked and built again from nothing. What it is in
// may only be a plain kind of thing (a tag or a role) with words, or a test id; and the
// other ways to find it, in `also`, are each checked the same and are few.
function tidyTarget(raw, withOthers = true) {
    if (!raw || !WAYS.includes(raw.by)) return null;
    const target = { by: raw.by, text: short(raw.text, 500) };
    if (target.by === 'role') Object.assign(target, { role: short(raw.role, 40), name: short(raw.name, 200) });
    if (raw.in && raw.in.testid) target.in = { testid: short(raw.in.testid, 200) };
    else if (raw.in && /^(\[role="[a-z]+"\]|[a-z][a-z0-9]*)$/.test(raw.in.css || '') && raw.in.has) target.in = { css: raw.in.css, has: short(raw.in.has, 80) };
    // The frames it is in, outermost first: each told by a frame's own name, id, title or address, or its place.
    if (Array.isArray(raw.frame) && raw.frame.length) {
        const frame = raw.frame.slice(0, 4).map((css) => short(css, 300));
        if (frame.every((css) => /^i?frame\b/.test(css))) target.frame = frame;
    }
    if (withOthers && Array.isArray(raw.also)) {
        const also = raw.also.slice(0, 4).map((way) => tidyTarget(way, false)).filter(Boolean);
        if (also.length) target.also = also;
    }
    return target;
}

// A step as it arrives from outside (the recorder inside a page, or a saved file), checked
// and built again from nothing: only known kinds, only known parts, nothing over-long.
function tidyStep(raw) {
    if (!raw || !KINDS.includes(raw.do)) return null;
    const step = { do: raw.do };
    if (raw.target) {
        step.target = tidyTarget(raw.target);
        if (!step.target) return null;
    } else if (POINTED.includes(raw.do)) {
        return null;
    }
    if (raw.do === 'fill') {
        // A user name or a password is kept out of the recording: only which variable it is.
        if (envPart(raw.env)) step.env = raw.env;
        step.text = step.env ? '' : short(raw.text, 5000);
        // A random key stands where {key} is in the text; without that place there is no key.
        const key = raw.random;
        if (!step.env && key && step.text.includes('{key}') && ['digits', 'letters'].includes(key.kind)
            && Number.isInteger(key.length) && key.length >= 4 && key.length <= 32 && Number.isInteger(key.id) && key.id > 0) {
            step.random = { kind: key.kind, length: key.length, id: key.id };
        }
    }
    if (raw.do === 'select') step.value = short(raw.value, 500);
    if (raw.do === 'drag') {
        // Where it is put down is a target like any other; where on each it is held, a few pixels in.
        step.to = tidyTarget(raw.to);
        if (!step.to) return null;
        const spot = (at) => (at && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: Math.max(0, Math.min(5000, Math.round(at.x))), y: Math.max(0, Math.min(5000, Math.round(at.y))) } : null);
        if (spot(raw.from)) step.from = spot(raw.from);
        if (spot(raw.at)) step.at = spot(raw.at);
    }
    if (raw.do === 'press') step.key = short(raw.key, 40);
    if (raw.do === 'handover') step.note = short(raw.note, 120);
    if (raw.do === 'goto') {
        step.url = wholeAddress(short(raw.url, 2000));
        if (!step.url) return null;
    }
    return step;
}

// What of a step can be changed by hand in the stages panel: the words its target is found
// by (`find`), and what it types, chooses, presses, opens or asks for (`value`). A user
// name or password has no value to change: it is not in the recording.
function editable(step) {
    const value = { fill: step.env ? null : step.text, select: step.value, press: step.key, goto: step.url, handover: step.note }[step.do];
    return {
        find: step.target ? (step.target.by === 'role' ? step.target.name : step.target.text) : null,
        value: value ?? null,
    };
}

export class Stage {
    // host: the window around the stage (see the top of this file)
    // out:  the folder exports are written under
    // projects: where projects are kept; without it nothing is kept between starts
    constructor({ host, out = path.join(os.homedir(), 'Playwright Stage'), projects = null }) {
        this.host = host;
        this.page = host.page;
        this.out = out;
        this.projects = projects;
        this.project = '';         // the id the demo is kept under, once it is kept
        this.kept = '';            // the demo as it was last kept, to tell when it has changed

        this.mode = 'idle';        // idle, recording or playing
        this.name = 'My demo';
        this.url = '';             // where the demo starts
        this.address = '';         // where the stage is now
        this.stages = [];          // { id, name, thumb, steps }
        this.tail = [];            // the steps since the last stage
        this.options = defaults();
        this.say = '';             // one line for the foot of the right panel
        this.exported = '';        // the folder last exported to
        this.at = null;            // where a preview has got to: { stage, step, waiting }
        this.presenting = false;   // playing full screen, as the demo itself
        this.typed = new Map();    // step id -> user name or password typed while recording; never saved or shown
        this.keys = new Map();     // key id -> { kind, length, id, value }: the random keys typed in this recording, as they stand on the page
        this.lastKey = 0;          // the id of the key inserted last, to insert the same again
        this.redo = null;          // while a step or a stage is being recorded again: see recordAgain
        this.sure = new Map();     // the number of a thing touched on this page -> its target as Playwright confirmed it
        this.frames = new WeakMap();   // a frame within the page -> how to find it from the page
        this.cleared = null;       // what Clear or Start over took out, while that can still be undone
        this.asking = false;       // while a question about taking something out waits for its answer
        this.nextId = 1;
        this.envFile = '';         // the .env file sign-in details are read from, if the window has one
        this.readEnv();
    }

    // Read the sign-in details in the .env file again: it may have changed since the last time.
    readEnv() {
        if (this.host.env) this.envFile = this.host.env() || '';
    }

    // The window is going: stop whatever is under way, draw nothing more, and keep the
    // project as it now is.
    close() {
        this.closing = true;
        this.stopped = true;
        this.keep();
    }

    // Start watching the page: the recorder is put into every page it shows from now on.
    async attach() {
        await this.page.exposeBinding('__stageSaw', (source, event) => this.#saw(source, event));
        await this.page.addInitScript(recordPage, '__stageSaw');
        this.page.on('framenavigated', (frame) => {
            if (frame !== this.page.mainFrame()) return;
            this.address = frame.url();
            this.sure.clear();   // another page: the things touched on the last are gone
            this.push();
        });
    }

    // ----------------------------------------------------------------------------------
    // What the panels are told.
    // ----------------------------------------------------------------------------------
    view() {
        // `why` says, of a step that missed in the last preview, what went wrong with it.
        const shown = (steps) => steps.map((step) => ({ id: step.id, label: stepLabel(step), state: step.state || '', why: step.why || '', ...editable(step) }));
        return {
            mode: this.mode,
            name: this.name,
            url: this.url,
            address: this.address === 'about:blank' ? '' : this.address,
            exportsTo: this.out,
            // The sign-in details the demo reads as it runs, and whether this app was given them.
            env: envNames(this).map((name) => ({ name, set: Boolean(process.env[name]) })),
            envFile: this.envFile,
            stages: this.stages.map((s) => ({ id: s.id, name: s.name, thumb: s.thumb, steps: shown(s.steps) })),
            tail: shown(this.tail),
            at: this.at,
            features: FEATURES.map((f) => ({ ...f, on: this.options.features[f.id] })),
            settings: SETTINGS.map((s) => ({ ...s, value: this.options.settings[s.key] })),
            say: this.say,
            exported: Boolean(this.exported),
            presenting: this.presenting,
            keyAgain: this.keys.has(this.lastKey),   // whether there is a random key to insert again
            cleared: this.#canUnclear(),             // whether a Clear, or a Start over, can still be undone
            // What is being recorded again, if anything: the stage it is in (0: the steps since
            // the last stage), whether it is the whole stage, and the steps standing in its place now.
            redo: this.redo && {
                stage: this.redo.stage ? this.redo.stage.id : 0,
                whole: this.redo.whole,
                began: this.redo.began,
                steps: this.redo.list.slice(this.redo.at, this.redo.at + this.redo.len).map((step) => step.id),
            },
            // The projects kept, the one used last first, and which of them is on the stage.
            project: this.project,
            projects: this.projects ? this.projects.list() : null,
            projectsIn: this.projects ? this.projects.folder : '',
        };
    }

    push() {
        if (this.closing) return;
        // Whatever changed, the project is kept a moment later: once for a run of changes.
        if (this.projects && !this.keeping) {
            this.keeping = setTimeout(() => this.keep(), 400);
            this.keeping.unref();   // a wait to keep is no reason for the app to stay open
        }
        this.host.show(this.view());
    }

    // ----------------------------------------------------------------------------------
    // What the panels ask for.
    // ----------------------------------------------------------------------------------
    async handle(message) {
        // Taking out a lot at once is asked about first: nothing is touched unless the answer is yes.
        if (!(await this.#sure(message))) return;
        const playing = this.mode === 'playing';
        const stage = this.stages.find((s) => s.id === message.id);
        // Anything that changes the recording by hand, or plays it, ends a recording-again
        // first, keeping what has been done of it: the places it counts by would no longer hold.
        if (this.redo && ['join', 'remove', 'move', 'stepRemove', 'stepMove', 'stepEdit', 'undo', 'clear', 'startOver', 'stepRecord', 'stageRecord'].includes(message.type)) this.#endRedo(true);
        switch (message.type) {
            case 'hello':
                this.readEnv();
                break;
            case 'back': case 'forward': case 'reload':
                if (!playing && this.url) return this.#browse(message.type);
                break;
            case 'advance':
                // Right Arrow pressed in a panel while a preview waits: pass it to the stage.
                if (playing) return this.#pressMoveOn();
                break;
            case 'record':
                if (this.redo) return this.finishRedo(true);   // the Record button, pressed while recording again: done
                if (!playing && this.url) this.mode = this.mode === 'recording' ? 'idle' : 'recording';
                break;
            case 'stepRecord': {
                // Do one step again: what is done next on the stage takes its place.
                const found = !playing && this.#findStep(message.id);
                if (found) this.recordAgain(found.list, found.at, 1, this.stages.find((s) => s.steps === found.list) || null, false);
                break;
            }
            case 'stageRecord':
                // Do a whole stage again: what is done next takes the place of all its steps.
                if (stage && !playing) this.recordAgain(stage.steps, 0, stage.steps.length, stage, true);
                break;
            case 'redoDone':
                return this.finishRedo(true);
            case 'redoCancel':
                return this.finishRedo(false);
            case 'open':
                if (!playing && wholeAddress(message.url)) return this.#openAddress(wholeAddress(short(message.url, 2000)));
                break;
            case 'name':
                this.name = short(message.name, 60).trim() || 'My demo';
                break;
            case 'addStage':
                if (this.redo) return this.finishRedo(true);   // Insert, while recording again, says it is done
                if (!playing) return this.addStage(short(message.name, 60).trim());
                break;
            case 'rename':
                if (stage && short(message.name, 60).trim()) stage.name = short(message.name, 60).trim();
                break;
            case 'join':
                // Take out the pause: the steps go to the front of whatever comes next.
                if (stage && !playing) {
                    const i = this.stages.indexOf(stage);
                    const next = this.stages[i + 1];
                    if (next) next.steps = [...stage.steps, ...next.steps]; else this.tail = [...stage.steps, ...this.tail];
                    this.stages.splice(i, 1);
                }
                break;
            case 'remove':
                if (stage && !playing) this.stages.splice(this.stages.indexOf(stage), 1);
                break;
            case 'move':
                // Put a stage before another, or last. Its steps go with it.
                if (stage && !playing && message.before !== stage.id) {
                    this.stages.splice(this.stages.indexOf(stage), 1);
                    const before = this.stages.findIndex((s) => s.id === message.before);
                    this.stages.splice(before < 0 ? this.stages.length : before, 0, stage);
                }
                break;
            case 'key':
                if (!playing && this.url) return this.insertKey(message);
                break;
            case 'stepRemove':
                if (!playing) this.#takeStep(message.id);
                break;
            case 'stepMove':
                if (!playing) this.#moveStep(message.id, message.to, message.before);
                break;
            case 'stepEdit':
                if (!playing) this.#editStep(message.id, message);
                break;
            case 'undo':
                if (!playing) this.tail.pop();
                break;
            case 'clear':
                // Take out the steps that are not yet a stage. The stages stay as they are.
                // What was there is remembered until something new is recorded, so it can
                // be brought back.
                if (!playing && this.tail.length) {
                    const typed = new Map(this.tail.filter((step) => this.typed.has(step.id)).map((step) => [step.id, this.typed.get(step.id)]));
                    this.cleared = { stages: null, tail: this.tail, typed };
                    for (const id of typed.keys()) this.typed.delete(id);
                    this.tail = [];
                    this.exported = '';
                    this.say = `Cleared ${many(this.cleared.tail.length, 'step')} that ${this.cleared.tail.length === 1 ? 'was' : 'were'} not yet a stage.`;
                }
                break;
            case 'startOver':
                // Take out everything recorded: every stage, and the steps since. Where the
                // demo starts, its name and its options stay. It is remembered like a Clear.
                if (!playing && (this.stages.length || this.tail.length)) {
                    this.cleared = { stages: this.stages, tail: this.tail, typed: new Map(this.typed) };
                    this.stages = [];
                    this.tail = [];
                    this.typed.clear();
                    this.keys.clear();
                    this.exported = '';
                    this.say = 'Took out everything recorded.';
                }
                break;
            case 'unclear':
                if (!playing && this.#canUnclear()) {
                    if (this.cleared.stages) this.stages = this.cleared.stages;
                    this.tail = this.cleared.tail;
                    for (const [id, text] of this.cleared.typed) this.typed.set(id, text);
                    this.cleared = null;
                    this.say = '';
                }
                break;
            case 'feature':
                if (FEATURES.some((f) => f.id === message.id)) this.options.features[message.id] = Boolean(message.on);
                break;
            case 'setting':
                this.#set(message.key, message.value);
                break;
            case 'play':
                // Not waited for: it lasts as long as the preview. With a stage named, that stage
                // alone; a stage named that is not there plays nothing, never the whole demo.
                if (message.id === undefined || stage) this.play({ only: stage || null });
                return;
            case 'present':
                // The demo itself: full screen, nothing but the site, played from the start.
                if (!playing && this.url) {
                    this.presenting = true;
                    this.host.fullScreen(true);
                    this.play().finally(() => {
                        this.presenting = false;
                        this.host.fullScreen(false);
                        this.push();
                    });
                }
                return;
            case 'stop':
                return this.stop();
            case 'save':
                if (!playing && this.url) {
                    const where = await this.host.save(JSON.stringify(this.saved(), null, 4), folderName(this.name));
                    if (where) this.say = `Saved to ${where}`;
                }
                break;
            case 'load':
                if (!playing) {
                    const text = await this.host.open();
                    if (text) await this.load(text);
                }
                break;
            case 'project':
                // Take up another project. The one on the stage is kept first (see load).
                if (!playing && this.projects && message.id !== this.project) {
                    const text = this.projects.read(short(message.id, 20));
                    if (text) return this.load(text, short(message.id, 20));
                }
                break;
            case 'newProject':
                if (!playing && this.projects) return this.fresh();
                break;
            case 'removeProject':
                if (!playing && this.projects) {
                    const onStage = message.id === this.project;
                    this.projects.remove(short(message.id, 20));
                    if (onStage) return this.fresh(false);   // there is nothing left of it to keep
                }
                break;
            case 'export':
                if (!playing) return this.export();
                break;
            case 'film':
                // Not waited for: it lasts as long as the demo.
                this.film({ clips: message.clips !== false, gifs: message.gifs !== false });
                return;
            case 'reveal':
                if (this.exported) this.host.reveal(this.exported);
                return;
            default:
                return;
        }
        this.push();
    }

    // A Clear, or a Start over, can be undone for as long as nothing has been recorded since.
    #canUnclear() {
        return Boolean(this.cleared) && !this.tail.length && !(this.cleared.stages && this.stages.length);
    }

    // What is asked before a message that takes out a lot at once is acted on, or nothing if
    // it is not such a message, or there is nothing for it to take out. Small things (one
    // step) and things that can be put back as they were (Join, Record again) are not asked about.
    #question(message) {
        if (this.mode === 'playing') return null;
        const stage = this.stages.find((s) => s.id === message.id);
        const steps = this.stages.reduce((sum, s) => sum + s.steps.length, 0) + this.tail.length;
        const back = (n) => `Undo brings ${n === 1 ? 'it' : 'them'} back, until you record something new.`;
        switch (message.type) {
            case 'clear':
                return this.tail.length ? {
                    question: `Clear the ${many(this.tail.length, 'step')} that ${this.tail.length === 1 ? 'is' : 'are'} not yet a stage?`,
                    detail: `The stages stay as they are. ${back(this.tail.length)}`,
                    yes: 'Clear',
                } : null;
            case 'startOver':
                return this.stages.length || this.tail.length ? {
                    question: `Start “${this.name}” over?`,
                    detail: `Everything recorded is taken out: ${many(this.stages.length, 'stage')} and ${many(steps, 'step')} in all. ${back(2)}`,
                    yes: 'Start over',
                } : null;
            case 'remove':
                return stage ? {
                    question: `Remove the stage “${stage.name}”?`,
                    detail: `${stage.steps.length ? `Its ${many(stage.steps.length, 'step')} ${stage.steps.length === 1 ? 'goes' : 'go'} with it. ` : ''}This cannot be undone.`,
                    yes: 'Remove',
                } : null;
            case 'removeProject': {
                const project = this.projects?.list().find((one) => one.id === message.id);
                return project ? {
                    question: `Remove the project “${project.name}”?`,
                    detail: 'Everything recorded in it is taken out for good. This cannot be undone.',
                    yes: 'Remove',
                } : null;
            }
            default:
                return null;
        }
    }

    // Whether to go on with a message. One that takes out a lot is put to the person at the
    // keyboard first, by whatever shows this stage (the app: in a window of the computer's
    // own); where there is nobody to ask, it goes on. One question is asked at a time, and
    // while it waits nothing else is taken out.
    async #sure(message) {
        const ask = this.host.confirm && this.#question(message);
        if (!ask) return true;
        if (this.asking) return false;
        this.asking = true;
        try {
            return Boolean(await this.host.confirm(ask));
        } catch {
            return false;
        } finally {
            this.asking = false;
        }
    }

    // Where a step is: the list it is in (a stage's steps, or the steps since the last
    // stage) and its place in that list.
    #findStep(id) {
        for (const list of [...this.stages.map((s) => s.steps), this.tail]) {
            const at = list.findIndex((step) => step.id === id);
            if (at >= 0) return { list, at, step: list[at] };
        }
        return null;
    }

    // Take a step out of the recording. Gives back the step, or nothing if there is none.
    #takeStep(id) {
        const found = this.#findStep(id);
        if (!found) return null;
        found.list.splice(found.at, 1);
        this.typed.delete(id);
        return found.step;
    }

    // Put a step somewhere else: in the stage `to` (anything else is the steps since the
    // last stage), before the step `before` or at the end.
    #moveStep(id, to, before) {
        if (id === before || !this.#findStep(id)) return;
        const kept = this.typed.get(id);
        const step = this.#takeStep(id);
        if (kept !== undefined) this.typed.set(id, kept);
        const into = this.stages.find((s) => s.id === to);
        const list = into ? into.steps : this.tail;
        const at = list.findIndex((one) => one.id === before);
        list.splice(at < 0 ? list.length : at, 0, step);
    }

    // Change a step by hand: the words its target is found by, and what it types, chooses,
    // presses, opens or asks for. The changed step is checked like any step from outside,
    // and one that would no longer be a step is left as it was.
    #editStep(id, { find, value }) {
        const found = this.#findStep(id);
        if (!found) return;
        const { id: same, state, why, seen, mark, toMark, ...raw } = structuredClone(found.step);
        if (typeof find === 'string' && find.trim() && raw.target) {
            const part = raw.target.by === 'role' ? 'name' : 'text';
            // With other words it may be another thing: the other ways to find the old one no longer go with it.
            if (raw.target[part] !== find.trim()) delete raw.target.also;
            raw.target[part] = find.trim();
        }
        if (typeof value === 'string') {
            const part = { fill: raw.env ? '' : 'text', select: 'value', press: 'key', goto: 'url', handover: 'note' }[raw.do];
            if (part && (value.trim() || part === 'text')) raw[part] = part === 'text' ? value : value.trim();
        }
        const step = tidyStep(raw);
        if (step) found.list[found.at] = { id, ...step };
    }

    // Change one of the numbers, keeping it within its bounds.
    #set(key, value) {
        const setting = SETTINGS.find((s) => s.key === key && s.name);
        if (!setting) return;
        if (setting.kind === 'colour') {
            if (/^#[0-9a-f]{6}$/i.test(value)) this.options.settings[key] = value.toUpperCase();
        } else if (Number.isFinite(Number(value))) {
            this.options.settings[key] = Math.min(setting.max, Math.max(setting.min, Number(value)));
        }
    }

    // Go to an address. The first one is where the demo starts; later ones are steps.
    async #openAddress(url) {
        if (!this.url) {
            this.url = url;
            this.mode = 'recording';
        } else if (this.mode === 'recording') {
            this.#record({ id: this.nextId++, do: 'goto', url });
        }
        this.say = '';
        this.push();
        await this.page.goto(url).catch((error) => {
            this.say = `Could not open ${url}: ${error.message.split('\n')[0]}`;
        });
        this.push();
    }

    // The buttons of the browser bar. While recording, pressing one is a step.
    async #browse(way) {
        if (this.mode === 'recording') this.#record({ id: this.nextId++, do: way });
        const go = { back: () => this.page.goBack(), forward: () => this.page.goForward(), reload: () => this.page.reload() }[way];
        await go().catch(() => {});
        this.push();
    }

    // Press the key that moves a waiting demo on, as if it had been pressed on the stage.
    #pressMoveOn() {
        return this.page.evaluate((key) => window.dispatchEvent(new KeyboardEvent('keydown', { key })), this.options.settings.keys[0]).catch(() => {});
    }

    // ----------------------------------------------------------------------------------
    // Recording.
    // ----------------------------------------------------------------------------------

    // Something was done on the stage. Checked, tidied, and added to the steps since the
    // last stage; typing into one field becomes one step, however many keys it took.
    #saw(source, event) {
        if (this.mode !== 'recording' || source.page !== this.page) return;
        if (!event || !SEEN.includes(event.do)) return;
        if (source.frame === this.page.mainFrame()) return this.#sawIn(source.frame, event, []);
        // In a frame within the page: which frame it is has to be asked first, so what is done
        // in frames is taken in the order it was done.
        this.inFrames = (this.inFrames || Promise.resolve())
            .then(() => this.#frameOf(source.frame))
            .then((frames) => { if (frames && this.mode === 'recording') this.#sawIn(source.frame, event, frames); })
            .catch(() => {});
    }

    // How to find a frame from the page: each frame on the way to it, outermost first, by the
    // frame's own name, id, title or address if that finds it alone, or else by its place.
    async #frameOf(frame) {
        if (this.frames.has(frame)) return this.frames.get(frame);
        const way = [];
        for (let at = frame; at && at.parentFrame(); at = at.parentFrame()) {
            const el = await at.frameElement();
            way.unshift(await el.evaluate((node) => {
                const tag = node.tagName.toLowerCase();
                const all = [...node.ownerDocument.querySelectorAll('iframe, frame')];
                for (const says of ['name', 'id', 'title', 'src']) {
                    const value = node.getAttribute(says);
                    if (!value || value.length > 200) continue;
                    const css = says === 'id' ? `${tag}#${CSS.escape(value)}` : `${tag}[${says}="${value.replace(/["\\]/g, '\\$&')}"]`;
                    if (node.ownerDocument.querySelectorAll(css).length === 1) return css;
                }
                return `${tag} >> nth=${all.filter((one) => one.tagName === node.tagName).indexOf(node)}`;
            }));
        }
        this.frames.set(frame, way);
        return way;
    }

    // `frames` says which frame within the page the thing is in: none for the page itself.
    #sawIn(frame, event, frames) {
        if (frames.length) {
            const inFrame = (way) => (way ? { ...way, frame: frames } : way);
            event = { ...event, target: inFrame(event.target), others: (event.others || []).map(inFrame), to: inFrame(event.to), toOthers: (event.toOthers || []).map(inFrame) };
        }
        const step = tidyStep(event);
        if (!step) return;
        step.id = this.nextId++;
        if (step.target) {
            // The target as the recorder told it says whether two steps are on the same thing,
            // whatever surer target each is later given. If Playwright has already been asked
            // about this thing (it is typed into key by key), its answer is used at once.
            step.seen = step.target;
            step.mark = Number(event.mark) || 0;
            const sure = this.sure.get(step.mark);
            if (sure && sameTarget(sure.seen, step.seen)) step.target = sure.target;
            else this.#refine(frame, step.seen, event.others, step.mark, 'target');   // not waited for: the step is recorded now
        }
        if (step.to) {
            // Where a dragged thing is put down is asked about in the same way.
            step.toMark = Number(event.toMark) || 0;
            this.#refine(frame, step.to, event.toOthers, step.toMark, 'to');
        }
        // Where steps go as they are recorded: the steps since the last stage or, while a step
        // or a stage is being recorded again, the steps done in its place so far.
        const into = this.redo ? this.redo.fresh : this.tail;
        const last = into.at(-1);
        const onSame = (a, b) => sameTarget(a.seen || a.target, b.seen || b.target);
        const same = last && onSame(last, step);

        if (step.do === 'hover' && same && last.do === 'hover') return;   // pointing at the same thing twice is once
        if (step.do === 'fill') {
            // The click that put the caret in the field, and the typing so far, are replaced.
            // But not when the field has become another one since (a search box that the page
            // swaps for a box with suggestions once it is pressed): played again, the field
            // typed into is not there until the first has been pressed. So the press stays,
            // and if typing had already begun in the first field, a press is what is kept of it.
            if (same && (last.do === 'fill' || last.do === 'click')) {
                const swapped = last.mark && step.mark && last.mark !== step.mark;
                if (!swapped) this.typed.delete(into.pop().id);
                else if (last.do === 'fill') {
                    this.typed.delete(last.id);
                    for (const key of ['text', 'env', 'random']) delete last[key];
                    last.do = 'click';
                }
            }
        } else if (step.do === 'select') {
            if (same && last.do === 'select') into.pop();
        } else if (step.do === 'dblclick') {
            // A double click arrives after its two clicks: they are the same act.
            for (let n = 0; n < 2 && into.length && into.at(-1).do === 'click' && onSame(into.at(-1), step); n++) into.pop();
        }
        this.#placeRedo();   // what was replaced is out of the recording before logins are counted
        if (step.do === 'fill') {
            // A random key inserted into this field (see insertKey) is still in what was typed:
            // the step keeps the place of the key, not the key, which is new each run.
            const key = !step.env && [...this.keys.values()].reverse().find((one) => step.text.includes(one.value));
            if (key) {
                step.text = step.text.replace(key.value, '{key}');
                step.random = { kind: key.kind, length: key.length, id: key.id };
            }
            if (step.env) {
                step.env = this.#loginOf(step.env, short(event.text, 500));
                this.typed.set(step.id, short(event.text, 500));
            }
        }
        this.#record(step);
        this.push();
    }

    // Ask Playwright itself which ways of finding a thing hold: each must find one thing on
    // the page, and that thing must be the one that was touched. The first that holds becomes
    // the target, and up to three more are kept with it in case it stops holding. The
    // recorder judges by its own count from inside the page, which is not always Playwright's
    // (a button's hidden words, a part of the page that keeps itself to itself).
    //
    // It is asked just after the step is recorded. If the page has already moved on, nothing
    // can be told, and the recorder's own choice stands.
    async #refine(frame, seen, others, mark, part) {
        const { page } = this;
        if (!mark || typeof page.locator !== 'function') return;
        const ways = [seen, ...(Array.isArray(others) ? others.slice(0, 8) : [])].map((way) => tidyTarget(way, false)).filter(Boolean);
        // What Playwright itself calls the thing (a link named "2 Curate") is the surest way of
        // all, when it finds one thing: it goes before the recorder's readings of the same,
        // though after a test id, a label or a placeholder, which say more of a field.
        const named = await this.#nameOf(frame, mark);
        if (named && seen.frame) named.frame = seen.frame;
        if (named) {
            const same = (way) => way.by === 'role' && way.role === named.role && way.name === named.name;
            const inside = ways.find((way) => way.in);
            const fresh = [named, ...(inside ? [{ ...named, in: inside.in }] : [])].filter((way) => !ways.some((had) => same(had) && JSON.stringify(had.in) === JSON.stringify(way.in)));
            const after = ways.findIndex((way) => !['testid', 'label', 'placeholder'].includes(way.by) || way.in);
            ways.splice(after < 0 ? ways.length : after, 0, ...fresh);
        }
        const holds = [];
        for (const way of ways) {
            const fits = await Promise.race([
                locate(page, way).evaluateAll((found, number) => {
                    const touched = window.__stageSawMarked && window.__stageSawMarked(number);
                    if (!touched) return null;
                    return found.length === 1 && (found[0] === touched || found[0].contains(touched) || touched.contains(found[0]));
                }, mark),
                new Promise((late) => setTimeout(late, 1500, null)),
            ]).catch(() => null);
            if (fits === null) return;
            if (fits) holds.push(way);
        }
        if (!holds.length) return;
        // One of several alike is known by the row it is in. Its place on the page is no reserve
        // for that: if the row could not be found, the thing at that place may be another's.
        const byPlace = (way) => way.by === 'css' && way.text.includes(':nth-of-type');
        const reserve = holds.slice(1).filter((way) => !(holds[0].in && byPlace(way))).slice(0, 3);
        const target = reserve.length ? { ...holds[0], also: reserve } : holds[0];
        if (part === 'target') {
            this.sure.set(mark, { seen, target });
            if (this.sure.size > 200) this.sure.delete(this.sure.keys().next().value);
        }
        // Any step still in the recording that was told of this thing takes the surer target.
        let changed = false;
        for (const step of [...this.stages.flatMap((s) => s.steps), ...this.tail]) {
            if (part === 'target' && step.mark === mark && step.seen && sameTarget(step.seen, seen)) {
                step.target = target;
                changed = true;
            } else if (part === 'to' && step.toMark === mark && step.to) {
                step.to = target;
                changed = true;
            }
        }
        if (changed) this.push();
    }

    // What Playwright calls a thing that was touched: its role and its name, as Playwright
    // itself works them out (which is how it will look for it). Nothing, if it has no role
    // that things are asked for by, or no name.
    async #nameOf(frame, mark) {
        const asked = `asked-${mark}`;
        const flag = (number, value) => frame.evaluate(([n, v]) => {
            const touched = window.__stageSawMarked && window.__stageSawMarked(n);
            if (!touched) return false;
            if (v) touched.setAttribute('data-stage-asked', v); else touched.removeAttribute('data-stage-asked');
            return true;
        }, [number, value]).catch(() => false);
        if (!await flag(mark, asked)) return null;
        // The thing is told to Playwright by a passing mark of its own, taken off again at once.
        const told = await frame.locator(`[data-stage-asked="${asked}"]`).ariaSnapshot({ timeout: 1500 }).catch(() => '');
        await flag(mark, '');
        const first = told.split('\n')[0].replace(/^- '(.*)':?$/, (all, inner) => `- ${inner.replace(/''/g, "'")}`);
        const said = /^- ([a-z]+) "((?:[^"\\]|\\.)*)"/.exec(first);
        if (!said || !ASKED_BY.includes(said[1])) return null;
        let name = '';
        try { name = JSON.parse(`"${said[2]}"`); } catch { return null; }
        return name && name.length <= 120 ? { by: 'role', text: '', role: said[1], name } : null;
    }

    // Add a step to the recording: at the end or, while recording again, in the place of
    // what is being done again.
    #record(step) {
        (this.redo ? this.redo.fresh : this.tail).push(step);
        this.#placeRedo();
    }

    // ----------------------------------------------------------------------------------
    // Recording again. A step, or all the steps of a stage, can be done again on the
    // stage: what is done next takes their place, where they stand, instead of going to the
    // end. It lasts until it is said to be done (kept) or cancelled (as it was before).
    //
    // `list` is the steps it is in, `at` and `len` where and how many; `stage` is the stage
    // they belong to, if any, and `whole` whether they are all of it.
    // ----------------------------------------------------------------------------------
    recordAgain(list, at, len, stage, whole) {
        this.redo = {
            list, at, len, stage, whole,
            before: list.slice(at, at + len),   // as it was, in case it is cancelled
            fresh: [],                          // what has been done in its place so far
            began: false,                       // whether anything has been done yet
            was: this.mode === 'recording' ? 'recording' : 'idle',   // recording goes on, or stops, as it was before
        };
        this.mode = 'recording';
        this.host.focus();   // the keyboard goes to the stage, where the doing is
        this.say = whole
            ? 'Do the stage again on the stage: what you do takes the place of its steps. Press Insert when it is done.'
            : 'Do the step again on the stage: what you do takes its place. Then press Done.';
    }

    // Put what has been done in the place of what is being recorded again.
    #placeRedo() {
        const redo = this.redo;
        if (!redo || (!redo.began && !redo.fresh.length)) return;
        redo.list.splice(redo.at, redo.len, ...redo.fresh);
        redo.len = redo.fresh.length;
        redo.began = true;
    }

    // Stop recording again: keeping what was done or, if not, putting back what was there.
    // Gives back what it was, or nothing if nothing was being recorded again.
    #endRedo(keep) {
        const redo = this.redo;
        if (!redo) return null;
        this.redo = null;
        if (redo.began) {
            if (!keep) redo.list.splice(redo.at, redo.len, ...redo.before);
            // What was typed to sign in is forgotten for the steps that are no longer there.
            for (const step of keep ? redo.before : redo.fresh) this.typed.delete(step.id);
        }
        if (this.mode === 'recording') this.mode = redo.was;
        this.say = '';
        return redo;
    }

    // The same, as the panels ask for it. A whole stage done again gets a new picture for
    // its card: the screen is now as that stage leaves it.
    async finishRedo(keep) {
        const redo = this.#endRedo(keep);
        this.push();
        if (redo && keep && redo.began && redo.whole && redo.stage) {
            redo.stage.thumb = await this.host.picture().catch(() => redo.stage.thumb);
            this.push();
        }
    }

    // Which login a user name or password belongs to: the recorder says only which of the
    // two it is. A demo may sign in as more than one person, the first read from
    // DEMO_USERNAME and DEMO_PASSWORD, the second from DEMO_USERNAME_2 and DEMO_PASSWORD_2,
    // and so on (see env.mjs). A user name is the login whose user name it already is, as
    // set in the environment or as typed earlier in this recording; one not met before is
    // the first login that is free. A password goes with the user name before it.
    #loginOf(name, text) {
        const names = [...this.stages.flatMap((s) => s.steps), ...this.tail].filter((s) => s.env && envPart(s.env).what === 'USERNAME');
        if (envPart(name).what === 'PASSWORD') return envName('PASSWORD', names.length ? envPart(names.at(-1).env).login : 1);
        const set = (login) => process.env[envName('USERNAME', login)] || '';
        const logins = Array.from({ length: 99 }, (unused, i) => i + 1);
        const known = text && logins.find((login) => set(login) === text);
        if (known) return envName('USERNAME', known);
        const before = text && names.find((s) => this.typed.get(s.id) === text);
        if (before) return before.env;
        // Free: not another person's in this recording, and not set to somebody else.
        const taken = new Set(names.map((s) => envPart(s.env).login));
        return envName('USERNAME', logins.find((login) => !taken.has(login) && !set(login)) || 1);
    }

    // Type a random key into the field the keyboard is in on the stage: digits, or letters
    // and digits, of a length (4 to 32). The key is typed now so the recording can go on
    // with it, but the step keeps only its place: each run of the demo makes a new one.
    // `again` types the key made last once more, where a demo needs the same key twice.
    async insertKey({ kind, length, again }) {
        if (this.mode !== 'recording') {
            this.say = 'Press Record first: a key is inserted as part of the recording.';
            return this.push();
        }
        let key = this.keys.get(this.lastKey);
        if (!again || !key) {
            const long = Math.min(32, Math.max(4, Math.round(Number(length)) || 6));
            key = { kind: kind === 'digits' ? 'digits' : 'letters', length: long, id: this.nextId++ };
            key.value = randomKey(key.kind, key.length);
            this.keys.set(key.id, key);
        }
        const before = this.lastKey;
        this.lastKey = key.id;
        this.say = '';
        this.host.focus();
        await this.page.keyboard.insertText(key.value).catch(() => {});
        // The recorder tells of the typing a moment later. If it tells nothing, the keyboard was in no field.
        for (let waited = 0; waited < 20 && !this.#uses(key.id); waited++) await new Promise((soon) => setTimeout(soon, 50));
        if (!this.#uses(key.id)) {
            if (!again) this.keys.delete(key.id);
            this.lastKey = before;
            this.say = 'Click into a field on the stage first, then insert the key.';
        }
        this.push();
    }

    // Whether a step of the recording types this random key.
    #uses(id) {
        return [...this.stages.flatMap((s) => s.steps), ...this.tail].some((step) => step.random && step.random.id === id);
    }

    // End a stage here: the steps since the last one become a stage with this name, and a
    // picture of the screen as it is now goes on its card.
    async addStage(name) {
        const stage = { id: this.nextId++, name: name || `Stage ${this.stages.length + 1}`, thumb: '', steps: this.tail };
        this.stages.push(stage);
        this.tail = [];
        this.push();
        stage.thumb = await this.host.picture().catch(() => '');   // no picture, then: the card shows its number and name
        this.push();
        return stage;
    }

    // ----------------------------------------------------------------------------------
    // Preview: play the demo on the stage, with the chosen features, as it will be presented.
    //
    // `only` is a stage to play alone, for working on it: just its steps, on the site as
    // it is now. Nothing is cleared, nothing before it is played, and the preview ends
    // where the stage ends, so the next stage can be played from there in its turn.
    //
    // `shots` is for pictures and video (see film): its `begin` is called as each stage
    // begins and its `end` as each ends, in place of waiting there for the key.
    // ----------------------------------------------------------------------------------
    async play({ only = null, shots = null } = {}) {
        if (this.mode === 'playing' || !this.url || this.closing) return;
        this.#endRedo(true);
        const { page } = this;
        const keys = this.options.settings.keys;
        const instant = this.options.features.instant;   // as it was when the preview began
        // How long a thing is looked for: as long as failing softly allows, or Playwright's usual here.
        const wait = this.options.features.failSoftly && !instant ? this.options.settings.patience : 8000;
        const groups = [...this.stages.map((s) => s.steps), this.tail];
        const from = only ? Math.max(0, this.stages.indexOf(only)) : 0;
        const to = only ? from : groups.length - 1;
        for (const step of groups.flat()) {
            step.state = '';
            step.why = '';
        }
        this.mode = 'playing';
        this.stopped = false;
        this.say = shots ? 'Taking pictures and filming: the demo plays once through.' : '';
        this.readEnv();   // sign-in details are read live, from the file as from the environment
        this.at = { stage: from, step: 0, waiting: false };   // a stage played alone is the one marked from the first
        this.push();

        let undress = async () => {};
        let missed = false;   // whether a hand failed to find its target during the step being played
        let why = '';         // and if so, what Playwright said of it
        // This run's random keys: each made when first typed, and the same wherever it is typed again.
        const made = new Map();
        const keyFor = (key) => made.get(key.id) || made.set(key.id, randomKey(key.kind, key.length)).get(key.id);
        const run = async (i, j) => {
            const step = groups[i][j];
            this.at = { stage: i, step: j, waiting: false };
            this.push();
            missed = false;
            why = '';
            try {
                await runStep(page, step, {
                    typed: this.typed.get(step.id) || '',
                    hold: (note) => holdForKey(page, keys, `By hand: ${note} · then press →`),
                    keyFor,
                    wait,
                });
                step.state = missed ? 'missed' : 'ok';
                step.why = missed ? why : '';
            } catch (error) {
                // Without failing softly, this is where the exported demo would end.
                step.state = 'missed';
                step.why = why || whyMissed(error);
                if (!this.stopped) this.say = `Stopped: could not ${stepLabel(step).charAt(0).toLowerCase()}${stepLabel(step).slice(1)}.`;
                this.stopped = true;
            }
        };
        try {
            page.setDefaultTimeout(8000);

            // The features are put on first, as they are in the exported demo, so that they see
            // the page load. Underneath them all, note when a hand fails to find its target.
            undress = await dress(page, this.options, {
                before: (hands) => hands.wrap(HANDS, async (it, go) => {
                    try {
                        if (it.missed) throw it.missed;   // looked for already, every way there is (see pick in steps.mjs)
                        return await go();
                    } catch (error) {
                        missed = true;
                        why = why || whyMissed(error);   // the first thing to go wrong is the reason
                        throw error;
                    }
                }),
            });

            // The whole demo begins as the exported demo begins: nothing remembered, at the
            // first address. A stage played alone begins where the site is.
            if (!only) {
                await this.host.clean();
                await page.goto(this.url);
            }
            this.host.focus();

            for (let i = from; i <= to && !this.stopped; i++) {
                if (shots) await shots.begin(i);
                for (let j = 0; j < groups[i].length && !this.stopped; j++) await run(i, j);
                if (this.stopped || only) break;   // a stage played alone ends where it ends
                if (shots) {
                    await shots.end(i);
                    continue;
                }
                if (instant) continue;   // played instantly, nothing waits
                // Every stage ends waiting for the key, and so does the end of the demo.
                this.at = { stage: i, step: groups[i].length, waiting: true };
                this.push();
                await holdForKey(page, keys);
            }
        } catch (error) {
            if (!this.closing) this.say = `The preview stopped: ${error.message.split('\n')[0]}`;
        } finally {
            await undress();
            this.mode = 'idle';
            this.at = null;
            this.push();
        }
    }

    // ----------------------------------------------------------------------------------
    // Saving and opening.
    // ----------------------------------------------------------------------------------

    // Keep the demo as a project, if it has changed since it was last kept. A project
    // begins with the first thing recorded: opening an address and leaving keeps nothing.
    keep() {
        clearTimeout(this.keeping);
        this.keeping = null;
        if (!this.projects || !this.url || this.mode === 'playing') return;
        if (!this.project && !this.stages.length && !this.tail.length) return;
        const text = JSON.stringify(this.saved(), null, 4);
        if (text === this.kept) return;
        // The panels are told only if the list of projects has changed: a new one, or another name.
        const listed = `${this.project} ${this.name} ${this.url}`;
        try {
            this.project = this.projects.keep(this.project, text, { name: this.name, url: this.url });
            this.kept = text;
        } catch (error) {
            this.say = `Could not keep this project: ${error.message}`;
        }
        const changed = listed !== this.listed || !listed.startsWith(`${this.project} `) || this.say.startsWith('Could not keep');
        this.listed = `${this.project} ${this.name} ${this.url}`;
        if (changed && !this.closing) this.host.show(this.view());
    }

    // Take up the project that was used last, if there is one.
    async resume() {
        const last = this.projects?.list()[0];
        if (last) await this.load(this.projects.read(last.id), last.id);
    }

    // A new project: nothing recorded, nowhere opened, every option as it starts. The one
    // on the stage is kept first, unless it has just been removed.
    async fresh(keepFirst = true) {
        this.#endRedo(true);
        this.cleared = null;
        if (keepFirst) this.keep();
        this.project = '';
        this.kept = '';
        this.name = 'My demo';
        this.url = '';
        this.stages = [];
        this.tail = [];
        this.options = defaults();
        this.typed.clear();
        this.keys.clear();
        this.exported = '';
        this.mode = 'idle';
        this.say = '';
        this.push();
        // The stage starts signed out and at nothing, as it does when the app starts.
        await Promise.resolve().then(() => this.host.clean()).catch(() => {});
        await this.page.goto('about:blank').catch(() => {});
        this.push();
    }

    // The demo as it is saved to a file. What was typed to sign in is not in it.
    saved() {
        const plain = (steps) => steps.map(({ id, state, why, seen, mark, toMark, ...step }) => step);
        return {
            app: 'playwright-stage',
            version: 1,
            name: this.name,
            url: this.url,
            options: this.options,
            stages: this.stages.map((s) => ({ name: s.name, thumb: s.thumb, steps: plain(s.steps) })),
            tail: plain(this.tail),
        };
    }

    // Take a saved demo in place of the one on the stage. A file can hold anything, so every
    // part of it is checked and whatever is not understood is left out. From a file it
    // becomes a new project; `project` is the id of the project it is, when it is one.
    async load(text, project = '') {
        let data = null;
        try { data = JSON.parse(text); } catch { /* not a demo: said below */ }
        if (!data || data.app !== 'playwright-stage' || !wholeAddress(data.url)) {
            this.say = 'That file is not a Playwright Stage demo.';
            return this.push();
        }
        this.#endRedo(true);
        this.cleared = null;
        this.keep();   // the project on the stage, before another takes its place
        this.project = project;
        this.kept = '';
        const list = (value) => (Array.isArray(value) ? value : []);
        const steps = (value) => list(value).slice(0, 2000).map(tidyStep).filter(Boolean).map((step) => ({ id: this.nextId++, ...step }));
        const picture = (value) => (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]{0,300000}$/.test(value || '') ? value : '');
        this.name = short(data.name, 60).trim() || 'My demo';
        this.url = wholeAddress(short(data.url, 2000));
        this.stages = list(data.stages).slice(0, 500).map((s) => ({
            id: this.nextId++, name: short(s?.name, 60).trim() || 'Stage', thumb: picture(s?.thumb), steps: steps(s?.steps),
        }));
        this.tail = steps(data.tail);
        // New keys are numbered after the ones the demo came with, and none of those is on the page.
        this.keys.clear();
        this.lastKey = 0;
        for (const step of [...this.stages.flatMap((s) => s.steps), ...this.tail]) {
            if (step.random) this.nextId = Math.max(this.nextId, step.random.id + 1);
        }
        this.options = defaults();
        for (const feature of FEATURES) {
            if (typeof data.options?.features?.[feature.id] === 'boolean') this.options.features[feature.id] = data.options.features[feature.id];
        }
        for (const setting of SETTINGS) this.#set(setting.key, data.options?.settings?.[setting.key]);
        this.typed.clear();
        this.exported = '';
        this.mode = 'idle';
        this.say = `Opened ${this.name}. Press Play to see it, or Record to add to it.`;
        this.push();
        await this.page.goto(this.url).catch(() => {});
        this.push();
    }

    // Stop a preview: no more steps, and if it is waiting for the key, let it go.
    async stop() {
        if (this.mode !== 'playing') return;
        this.stopped = true;
        await this.#pressMoveOn();
    }

    // ----------------------------------------------------------------------------------
    // Pictures and video: the whole demo played once from the start, as it will be presented
    // but with nobody at the keys. Each stage is held for a moment and a picture of it
    // taken, and the stage is filmed from the first step to the last. They go in the folder
    // the export goes to:
    //
    //     demo.mp4                  the whole demo (demo.webm where an MP4 cannot be made)
    //     pictures/01 Name.png      each stage as it ends
    //     clips/01 Name.mp4, .gif   each stage by itself, as a video and as a GIF, if asked for
    // ----------------------------------------------------------------------------------
    async film({ clips = true, gifs = true } = {}) {
        if (this.mode === 'playing' || !this.url || this.closing || !this.host.film) return;
        const folder = path.join(this.out, folderName(this.name));
        const names = [...this.stages.map((s) => s.name), 'The end'];
        const named = (i) => `${String(i + 1).padStart(2, '0')} ${folderName(names[i])}`;
        // The end has files of its own only if something happens after the last stage.
        const own = (i) => i < this.stages.length || this.tail.length > 0 || !this.stages.length;
        // How long a stage is held: half before its picture, for the screen to settle, and half after.
        const beat = this.options.features.instant ? 0 : 1400 / (Number(this.options.settings.pace) || 1);
        let taken = 0;
        let made = { video: '', clips: 0, gifs: 0 };
        try {
            // What was made the last time would be mixed in with this: it goes first.
            const old = { pictures: /^\d\d .*\.png$/, clips: /^\d\d .*\.(mp4|webm|gif)$/, '.': /^demo\.(mp4|webm)$/ };
            for (const [inside, mine] of Object.entries(old)) {
                await mkdir(path.join(folder, inside), { recursive: true });
                for (const file of await readdir(path.join(folder, inside))) {
                    if (mine.test(file)) await rm(path.join(folder, inside, file), { force: true });
                }
            }
            const filming = await this.host.film({ video: path.join(folder, 'demo'), clips, gifs });
            try {
                await this.play({
                    shots: {
                        begin: (i) => filming.clip(own(i) ? path.join(folder, 'clips', named(i)) : ''),
                        end: async (i) => {
                            await this.page.waitForTimeout(beat / 2).catch(() => {});
                            if (own(i)) {
                                await this.host.snap(path.join(folder, 'pictures', `${named(i)}.png`));
                                taken++;
                            }
                            await this.page.waitForTimeout(beat / 2).catch(() => {});
                        },
                    },
                });
            } finally {
                made = await filming.stop();
            }
            this.exported = folder;
            // What a preview that stopped early had to say comes first.
            const count = (n, one) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
            const all = [count(taken, 'picture'), made.video, count(made.clips, 'clip'), count(made.gifs, 'GIF')].filter(Boolean);
            const saved = `Saved ${all.slice(0, -1).join(', ')}${all.length > 1 ? ' and ' : ''}${all.at(-1) || 'nothing'} to ${folder}`;
            this.say = this.say.startsWith('Stopped') ? `${this.say} ${saved}` : saved;
        } catch (error) {
            this.say = `Could not save pictures and video to ${folder}: ${error.message.split('\n')[0]}`;
        }
        this.push();
    }

    // ----------------------------------------------------------------------------------
    // Export.
    // ----------------------------------------------------------------------------------
    async export() {
        const folder = path.join(this.out, folderName(this.name));
        try {
            await exportDemo({ name: this.name, url: this.url, stages: this.stages, tail: this.tail, options: this.options }, folder);
            this.exported = folder;
            this.say = `Saved to ${folder}`;
        } catch (error) {
            this.say = `Could not save to ${folder}: ${error.message}`;
        }
        this.push();
        return folder;
    }
}
