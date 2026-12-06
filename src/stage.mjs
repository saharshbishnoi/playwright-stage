// The stage: the app itself. It opens one window showing the real site, floats the two
// panels over it, keeps the recording, plays it back as a preview, and exports it.
//
// Everything the app knows is held here. The panels only draw the `view` they are sent and
// send back messages such as { type: 'addStage', name }. Messages come from inside a web
// page, so each is checked before it is acted on, and none can name a file or a command.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { exportDemo, folderName } from './export.mjs';
import { FEATURES, SETTINGS, defaults, dress, holdForKey } from './kit.mjs';
import { panelsPage } from './panels-page.mjs';
import { recordPage } from './record-page.mjs';
import { runStep, sameTarget, stepLabel } from './steps.mjs';

// The hands a preview watches, to mark a step that could not find its target.
// (Waiting for a thing to be there is among them: smooth scrolling does that before it scrolls.)
const HANDS = ['waitFor', 'hover', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption'];
const KINDS = ['click', 'dblclick', 'fill', 'select', 'press', 'handover'];
const WAYS = ['role', 'label', 'placeholder', 'text', 'title', 'alt', 'testid', 'css'];
const short = (value, most) => String(value ?? '').slice(0, most);

// An address as typed, made whole: "localhost:3000" and "example.com" both work.
export function wholeAddress(typed) {
    const text = String(typed || '').trim();
    if (!text) return '';
    if (/^(https?|file):\/\//i.test(text)) return text;
    const local = /^(localhost|127\.|\[::1\]|[^./]+(:\d+)?(\/|$))/i.test(text);
    return `${local ? 'http' : 'https'}://${text}`;
}

export class Stage {
    // url:      the address to open first, if any
    // out:      the folder exports are written under
    // channel:  the browser to use (chrome, msedge, or chromium for Playwright's own)
    // headless: no window, for tests
    constructor({ url = '', out = path.join(os.homedir(), 'Playwright Stage'), channel = '', headless = false } = {}) {
        this.first = wholeAddress(url);
        this.out = out;
        this.channel = channel;
        this.headless = headless;

        this.mode = 'idle';        // idle, recording or playing
        this.name = 'My demo';
        this.url = '';             // where the demo starts
        this.stages = [];          // { id, name, thumb, steps }
        this.tail = [];            // the steps since the last stage
        this.options = defaults();
        this.ui = { tab: 'look', hidden: false };
        this.say = '';             // one line for the foot of the right panel
        this.exported = '';        // the folder last exported to
        this.at = null;            // where a preview has got to: { stage, step, waiting }
        this.secrets = new Map();  // step id -> password typed while recording; never saved or shown
        this.nextId = 1;
        this.closed = new Promise((done) => { this.whenClosed = done; });
    }

    // ----------------------------------------------------------------------------------
    // Opening and closing.
    // ----------------------------------------------------------------------------------
    async open() {
        // A new, empty profile each time: the stage starts signed out and remembering
        // nothing, exactly as the exported demo will.
        this.profile = await mkdtemp(path.join(os.tmpdir(), 'playwright-stage-'));
        const launch = (channel) => chromium.launchPersistentContext(this.profile, {
            channel: channel === 'chromium' ? undefined : channel,
            headless: this.headless,
            viewport: this.headless ? { width: 1280, height: 800 } : null,
            bypassCSP: true,   // lets the panels be drawn on sites that allow no outside styles
            args: this.headless ? [] : ['--app=about:blank', '--window-size=1440,900'],
            ignoreDefaultArgs: ['--enable-automation'],
        });
        // A browser already on the computer first, so nothing need be downloaded.
        const tries = this.channel ? [this.channel] : ['chrome', 'msedge', 'chromium'];
        let failure = null;
        for (const channel of tries) {
            try {
                this.context = await launch(channel);
                break;
            } catch (error) {
                failure = error;
            }
        }
        if (!this.context) throw new Error(`No browser could be opened (tried ${tries.join(', ')}). ${failure.message.split('\n')[0]}`);

        this.page = this.context.pages()[0] || await this.context.newPage();
        await this.context.exposeBinding('__stageSend', (source, message) => this.#fromPanel(source, message));
        await this.context.exposeBinding('__stageSaw', (source, event) => this.#saw(source, event));
        // The panels first, so that their keys (Insert) are taken before the recorder sees them.
        await this.context.addInitScript(panelsPage, '__stageSend');
        await this.context.addInitScript(recordPage, '__stageSaw');
        this.page.on('close', () => this.close());

        if (this.first) {
            await this.#openAddress(this.first);
        } else {
            this.ui.tab = 'demo';
            await this.page.goto('about:blank');
        }
    }

    async close() {
        if (this.closing) return;
        this.closing = true;
        this.stopped = true;
        await this.context?.close().catch(() => {});
        await rm(this.profile, { recursive: true, force: true }).catch(() => {});
        this.whenClosed();
    }

    // ----------------------------------------------------------------------------------
    // What the panels are told.
    // ----------------------------------------------------------------------------------
    view() {
        const shown = (steps) => steps.map((step) => ({ label: stepLabel(step), state: step.state || '' }));
        return {
            mode: this.mode,
            name: this.name,
            url: this.url,
            exportsTo: this.out,
            stages: this.stages.map((s) => ({ id: s.id, name: s.name, thumb: s.thumb, steps: shown(s.steps) })),
            tail: shown(this.tail),
            at: this.at,
            features: FEATURES.map((f) => ({ ...f, on: this.options.features[f.id] })),
            settings: SETTINGS.map((s) => ({ ...s, value: this.options.settings[s.key] })),
            tab: this.ui.tab,
            hidden: this.ui.hidden,
            say: this.say,
            exported: Boolean(this.exported),
        };
    }

    async push() {
        if (this.closing) return;
        await this.page.evaluate((view) => window.__stageUI && window.__stageUI.render(view), this.view()).catch(() => {});
    }

    // ----------------------------------------------------------------------------------
    // What the panels ask for. Only the stage's own page may ask.
    // ----------------------------------------------------------------------------------
    async #fromPanel(source, message) {
        if (source.page !== this.page || source.frame !== this.page.mainFrame()) return;
        if (!message || typeof message !== 'object') return;
        await this.handle(message);
    }

    async handle(message) {
        const playing = this.mode === 'playing';
        const stage = this.stages.find((s) => s.id === message.id);
        switch (message.type) {
            case 'hello':
                break;
            case 'ui':
                if (['look', 'pace', 'run', 'demo'].includes(message.tab)) this.ui.tab = message.tab;
                if (typeof message.hidden === 'boolean') this.ui.hidden = message.hidden;
                break;
            case 'record':
                if (!playing && this.url) this.mode = this.mode === 'recording' ? 'idle' : 'recording';
                break;
            case 'open':
                if (!playing && wholeAddress(message.url)) return this.#openAddress(wholeAddress(short(message.url, 2000)));
                break;
            case 'name':
                this.name = short(message.name, 60).trim() || 'My demo';
                break;
            case 'addStage':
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
            case 'undo':
                if (!playing) this.tail.pop();
                break;
            case 'clear':
                if (!playing) {
                    this.stages = [];
                    this.tail = [];
                    this.secrets.clear();
                    this.exported = '';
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
                this.play();   // not waited for: it lasts as long as the preview
                return;
            case 'stop':
                return this.stop();
            case 'export':
                if (!playing) return this.export();
                break;
            case 'reveal':
                this.#reveal();
                return;
            default:
                return;
        }
        await this.push();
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
            this.tail.push({ id: this.nextId++, do: 'goto', url });
        }
        this.say = '';
        await this.page.goto(url).catch((error) => {
            this.say = `Could not open ${url}: ${error.message.split('\n')[0]}`;
        });
        await this.push();
    }

    // Open the exported folder in the computer's file manager.
    #reveal() {
        if (!this.exported) return;
        const opener = { win32: 'explorer', darwin: 'open' }[process.platform] || 'xdg-open';
        spawn(opener, [this.exported], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    }

    // ----------------------------------------------------------------------------------
    // Recording.
    // ----------------------------------------------------------------------------------

    // Something was done on the stage. Checked, tidied, and added to the steps since the
    // last stage; typing into one field becomes one step, however many keys it took.
    #saw(source, event) {
        if (this.mode !== 'recording' || source.page !== this.page || source.frame !== this.page.mainFrame()) return;
        if (!event || !KINDS.includes(event.do)) return;
        let target = null;
        if (event.target) {
            if (!WAYS.includes(event.target.by)) return;
            target = { by: event.target.by, text: short(event.target.text, 500) };
            if (target.by === 'role') Object.assign(target, { role: short(event.target.role, 40), name: short(event.target.name, 200) });
        } else if (event.do !== 'press' && event.do !== 'handover') {
            return;
        }
        const step = { id: this.nextId++, do: event.do };
        if (target) step.target = target;
        const last = this.tail.at(-1);
        const same = last && sameTarget(last.target, target);

        if (event.do === 'fill') {
            step.secret = Boolean(event.secret);
            step.text = step.secret ? '' : short(event.text, 5000);
            // The click that put the caret in the field, and the typing so far, are replaced.
            if (same && (last.do === 'fill' || last.do === 'click')) {
                this.secrets.delete(this.tail.pop().id);
            }
            if (step.secret) this.secrets.set(step.id, short(event.text, 500));
        } else if (event.do === 'select') {
            step.value = short(event.value, 500);
            if (same && last.do === 'select') this.tail.pop();
        } else if (event.do === 'dblclick') {
            // A double click arrives after its two clicks: they are the same act.
            for (let n = 0; n < 2 && this.tail.length && this.tail.at(-1).do === 'click' && sameTarget(this.tail.at(-1).target, target); n++) this.tail.pop();
        } else if (event.do === 'press') {
            step.key = short(event.key, 40);
        } else if (event.do === 'handover') {
            step.note = short(event.note, 120);
        }
        this.tail.push(step);
        this.push();
    }

    // End a stage here: the steps since the last one become a stage with this name, and a
    // picture of the screen as it is now goes on its card.
    async addStage(name) {
        const stage = { id: this.nextId++, name: name || `Stage ${this.stages.length + 1}`, thumb: '', steps: this.tail };
        this.stages.push(stage);
        this.tail = [];
        await this.push();
        try {
            const shot = await this.page.screenshot({
                type: 'jpeg', quality: 60, scale: 'css',
                style: '#stage-left, #stage-right { visibility: hidden !important; }',   // the screen without the panels
            });
            stage.thumb = await this.page.evaluate((jpeg) => window.__stageUI.shrink(jpeg), shot.toString('base64'));
            await this.push();
        } catch {
            // No picture, then: the card shows its number and name.
        }
        return stage;
    }

    // ----------------------------------------------------------------------------------
    // Preview: play the demo on the stage, with the chosen features, as it will be presented.
    // ----------------------------------------------------------------------------------
    async play() {
        if (this.mode === 'playing' || !this.url || this.closing) return;
        const { page } = this;
        const keys = this.options.settings.keys;
        const groups = [...this.stages.map((s) => s.steps), this.tail];
        for (const step of groups.flat()) step.state = '';
        this.mode = 'playing';
        this.stopped = false;
        this.say = '';
        this.at = { stage: 0, step: 0, waiting: false };
        await this.push();

        let undress = async () => {};
        try {
            // Begin as the exported demo begins: nothing remembered, at the first address.
            await this.context.clearCookies();
            const cdp = await this.context.newCDPSession(page);
            await cdp.send('Storage.clearDataForOrigin', { origin: new URL(this.url).origin, storageTypes: 'all' }).catch(() => {});
            await cdp.detach().catch(() => {});
            await page.goto(this.url);

            // Underneath every feature, note when a hand fails to find its target.
            let missed = false;
            page.setDefaultTimeout(8000);
            undress = await dress(page, this.options, {
                before: (hands) => hands.wrap(HANDS, async (it, go) => {
                    try { return await go(); } catch (error) { missed = true; throw error; }
                }),
            });

            for (let i = 0; i < groups.length && !this.stopped; i++) {
                for (let j = 0; j < groups[i].length && !this.stopped; j++) {
                    const step = groups[i][j];
                    this.at = { stage: i, step: j, waiting: false };
                    await this.push();
                    missed = false;
                    try {
                        await runStep(page, step, {
                            secret: this.secrets.get(step.id) || '',
                            hold: (note) => holdForKey(page, keys, `By hand: ${note} · then press →`),
                        });
                        step.state = missed ? 'missed' : 'ok';
                    } catch {
                        // Without failing softly, this is where the exported demo would end.
                        step.state = 'missed';
                        if (!this.stopped) this.say = `Stopped: could not ${stepLabel(step).charAt(0).toLowerCase()}${stepLabel(step).slice(1)}.`;
                        this.stopped = true;
                    }
                }
                if (this.stopped) break;
                // Every stage ends waiting for the key, and so does the end of the demo.
                this.at = { stage: i, step: groups[i].length, waiting: true };
                await this.push();
                await holdForKey(page, keys);
            }
        } catch (error) {
            if (!this.closing) this.say = `The preview stopped: ${error.message.split('\n')[0]}`;
        } finally {
            await undress();
            this.mode = 'idle';
            this.at = null;
            await this.push();
        }
    }

    // Stop a preview: no more steps, and if it is waiting for the key, let it go.
    async stop() {
        if (this.mode !== 'playing') return;
        this.stopped = true;
        await this.page.evaluate((key) => window.dispatchEvent(new KeyboardEvent('keydown', { key })), this.options.settings.keys[0]).catch(() => {});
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
        await this.push();
        return folder;
    }
}
