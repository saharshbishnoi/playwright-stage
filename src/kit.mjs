// The kit: every effect a demo can have, each one a small function of its own.
//
// The same functions are used twice. The app calls them to preview a demo on the stage,
// and "Export demo" writes the chosen ones, word for word, into demo-helper.ts. So what
// you preview is what you present.
//
// Because their text is copied into the helper, the functions below use nothing from this
// file except each other, and are written in plain JavaScript.
import { readFileSync } from 'node:fs';

// ---------------------------------------------------------------------------------------
// What can be switched on and off. `tab` says where the app shows it.
// ---------------------------------------------------------------------------------------
export const FEATURES = [
    { id: 'pointer', tab: 'look', name: 'Pointer', hint: 'A glass arrow glides to where the mouse goes', on: true },
    { id: 'clickEffect', tab: 'look', name: 'Click effect', hint: 'The arrow dips and a thin ring spreads from the spot', on: true },
    { id: 'keyBadges', tab: 'look', name: 'Key badges', hint: 'Shortcuts such as Ctrl + K show as they are pressed', on: true },
    { id: 'instant', tab: 'pace', name: 'Instant', hint: 'Everything at once, with no waiting at stages: for working on a recording', on: false },
    { id: 'slowHands', tab: 'pace', name: 'Slow hands', hint: 'Rest on a thing before pressing it, type key by key', on: true },
    { id: 'smoothScroll', tab: 'pace', name: 'Smooth scrolling', hint: 'Scroll to things off screen instead of jumping', on: true },
    { id: 'fullScreen', tab: 'pace', name: 'Full screen', hint: 'No address bar, no tabs, no banner', on: true },
    { id: 'arrowKeys', tab: 'run', name: 'Arrow key stages', hint: 'Wait at each stage for Right Arrow or Page Down', on: true },
    { id: 'steady', tab: 'run', name: 'Wait for the app', hint: 'Before each step, wait until the app has stopped loading', on: true },
    { id: 'failSoftly', tab: 'run', name: 'Fail softly', hint: 'A step that cannot find its target is skipped, not fatal', on: true },
];

// The numbers that set the feel. The values are the ones the script has always used.
// `needs` names the features a number belongs to; it is left out of a helper without them.
export const SETTINGS = [
    { key: 'pace', tab: 'pace', name: 'Speed', unit: '×', value: 1, min: 0.25, max: 4, step: 0.25,
        note: 'how fast to play when DEMO_SPEED is not set: 1 is the presenting pace' },
    { key: 'glide', tab: 'look', name: 'Glide', unit: 's', value: 0.45, min: 0, max: 3, step: 0.05, needs: ['pointer'],
        note: 'seconds the pointer takes to reach a spot' },
    { key: 'ring', tab: 'look', name: 'Ring colour', kind: 'colour', value: '#2EAD33', needs: ['clickEffect'],
        note: 'the colour of the click ring' },
    { key: 'badge', tab: 'look', name: 'Badge stays', unit: 'ms', value: 1400, min: 200, max: 6000, step: 100, needs: ['keyBadges'],
        note: 'milliseconds a key badge stays on screen' },
    { key: 'rest', tab: 'pace', name: 'Rest before a click', unit: 'ms', value: 550, min: 0, max: 5000, step: 50, needs: ['slowHands'],
        note: 'milliseconds the pointer rests on a thing before pressing it' },
    { key: 'keyDelay', tab: 'pace', name: 'Each typed key', unit: 'ms', value: 90, min: 0, max: 1000, step: 10, needs: ['slowHands'],
        note: 'milliseconds for each typed key' },
    { key: 'scroll', tab: 'pace', name: 'Scroll one screen', unit: 'ms', value: 700, min: 100, max: 5000, step: 50, needs: ['smoothScroll'],
        note: 'milliseconds to scroll the height of one screen' },
    { key: 'settle', tab: 'run', name: 'Wait at most', unit: 'ms', value: 3000, min: 0, max: 30000, step: 250, needs: ['steady'],
        note: 'milliseconds, at most, to wait before a step for the app to stop loading' },
    { key: 'patience', tab: 'run', name: 'Look for a thing for', unit: 'ms', value: 5000, min: 500, max: 60000, step: 500, needs: ['failSoftly'],
        note: 'milliseconds to look for a thing before skipping the step' },
    { key: 'keys', value: ['ArrowRight', 'PageDown'], needs: ['arrowKeys', 'failSoftly'],
        note: 'the keys that move the demo on' },
];

// Every feature as it starts (all on, but for playing instantly), every number at its usual value.
export function defaults() {
    return {
        features: Object.fromEntries(FEATURES.map((f) => [f.id, f.on])),
        settings: Object.fromEntries(SETTINGS.map((s) => [s.key, s.value])),
    };
}

// ---------------------------------------------------------------------------------------
// The parts every helper has.
// ---------------------------------------------------------------------------------------

// How fast to play. Set DEMO_SPEED before the command to choose:
//
//     DEMO_SPEED=1         the presenting pace (what the numbers in FEEL are tuned for)
//     DEMO_SPEED=0.5       half as fast; DEMO_SPEED=2 is twice as fast
//     DEMO_SPEED=instant   everything at once, no waiting at stages: for working on a recording
//
// With no setting, a run you can see (--headed) plays at FEEL.pace, and a run you cannot
// see plays instantly, because nobody is watching it. The answer 0 means instant.
function speedOf(headless, pace) {
    const setting = (process.env.DEMO_SPEED || '').toLowerCase();
    if (setting === 'instant' || setting === '0') return 0;
    if (Number(setting) > 0) return Number(setting);
    return headless ? 0 : pace;
}

// The hands are what Playwright does to a page: click, fill, press and so on. A feature
// changes how the hands behave by wrapping them: `around(it, go, name, args)` is given the
// thing being acted on and `go`, which does what the hands did before.
// Taking the hands always starts from Playwright's own, so nothing is wrapped twice.
function takeHands(page) {
    const proto = Object.getPrototypeOf(page.locator('html'));
    proto.demoQuick = proto.demoQuick || {};
    for (const name of Object.keys(proto.demoQuick)) proto[name] = proto.demoQuick[name];
    return {
        wrap(names, around) {
            for (const name of names) {
                proto.demoQuick[name] = proto.demoQuick[name] || proto[name];
                const before = proto[name];
                proto[name] = function (...args) {
                    // `go()` repeats the call as it was made; `go(other)` makes it with other words.
                    const go = (...other) => before.apply(this, other.length ? other : args);
                    return around(this, go, name, args);
                };
            }
        },
    };
}

// Wait, with the page as it is, until one of the keys is pressed. The key belongs to the
// demo while it waits: the app underneath never sees it. A note, if given, is shown in a
// small pill until the key comes.
async function holdForKey(page, keys, note) {
    while (!page.isClosed()) {
        try {
            await page.evaluate(([keys, note]) => new Promise((done) => {
                // The key is listened for on the page. If the keyboard was left in a frame within
                // it, it is brought back here, or the key would be pressed there and never heard.
                const holds = document.activeElement;
                if (holds && (holds.tagName === 'IFRAME' || holds.tagName === 'FRAME')) {
                    holds.blur();
                    window.focus();
                }
                let pill = null;
                if (note) {
                    pill = document.createElement('div');
                    pill.setAttribute('data-demo', 'note');
                    pill.textContent = note;
                    pill.style.cssText = 'position:fixed;left:18px;bottom:18px;z-index:2147483646;max-width:70vw;' +
                        'padding:8px 14px;border-radius:999px;pointer-events:none;' +
                        'font:400 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827;' +
                        'background:rgba(255,255,255,.78);border:1px solid rgba(17,24,39,.2)';
                    pill.style.backdropFilter = 'blur(12px) saturate(160%)';
                    document.documentElement.appendChild(pill);
                }
                window.demoWaiting = true;   // tells the key badges that this key is not for showing
                const onKey = (e) => {
                    if (!keys.includes(e.key)) return;
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    removeEventListener('keydown', onKey, true);
                    window.demoWaiting = false;
                    if (pill) pill.remove();
                    done();
                };
                addEventListener('keydown', onKey, true);
            }), [keys, note]);
            return;
        } catch {
            // The page changed while we were waiting: wait for the new one and listen again.
            await page.waitForLoadState('domcontentloaded').catch(() => {});
            await new Promise((again) => setTimeout(again, 100));
        }
    }
}

// ---------------------------------------------------------------------------------------
// The features. Each takes the page, the feel `s` (the FEEL numbers plus `speed` and
// `instant`) and the hands.
// ---------------------------------------------------------------------------------------

// Pointer: an arrow of frosted glass. What is under it shows through, blurred; a dark
// hairline keeps its shape clear on any page and a bright rim catches the light.
// It glides to where the mouse goes.
async function pointer(page, s) {
    await page.addInitScript((glide) => {
        const SVG = 'http://www.w3.org/2000/svg';
        // The outline of the arrow in a 34px box, with rounded corners. Its tip is at 6, 4.
        const SHAPE = 'M7.9 5.1L25.2 14.9Q27.5 16.2 25 16.8L19 18.3Q17.6 18.6 17 19.8L13.8 26.1' +
            'Q12.6 28.4 11.9 25.9L6.6 6.1Q6 4 7.9 5.1Z';

        const pointer = document.createElement('div');
        pointer.setAttribute('data-demo', 'pointer');
        const gliding = `transform ${glide}s cubic-bezier(.2,.8,.2,1)`;
        pointer.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;width:34px;height:34px;' +
            `margin:-4px 0 0 -6px;pointer-events:none;transform:translate(40px,40px);transition:${gliding}`;
        // A page shown inside the page (a frame) has a pointer of its own, which waits out
        // of sight until the mouse comes in. Only one pointer shows at a time.
        const inside = window !== window.top;
        if (inside) pointer.style.opacity = '0';

        // The arrow itself: the glass, then its edges drawn on top.
        const arrow = document.createElement('div');
        arrow.setAttribute('data-demo', 'arrow');
        arrow.style.cssText = 'position:absolute;inset:0;transform-origin:6px 4px';

        const glass = document.createElement('div');
        glass.style.cssText = 'position:absolute;inset:0;background:linear-gradient(140deg,' +
            'rgba(255,255,255,.82) 0%,rgba(255,255,255,.38) 55%,rgba(255,255,255,.2) 100%)';
        glass.style.clipPath = `path('${SHAPE}')`;
        glass.style.backdropFilter = 'blur(3px) saturate(180%) brightness(1.06)';

        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('viewBox', '0 0 34 34');
        svg.setAttribute('width', '34');
        svg.setAttribute('height', '34');
        svg.style.cssText = 'position:absolute;inset:0;overflow:visible';
        const edge = (stroke, width, inset) => {
            const line = document.createElementNS(SVG, 'path');
            line.setAttribute('d', SHAPE);
            line.setAttribute('fill', 'none');
            line.setAttribute('stroke', stroke);
            line.setAttribute('stroke-width', width);
            line.setAttribute('stroke-linejoin', 'round');
            // The rim is the same outline drawn a little smaller, so it sits just inside the edge.
            if (inset) line.setAttribute('transform', 'translate(1.85 2.05) scale(.87)');
            svg.appendChild(line);
        };
        edge('rgba(17,24,39,.78)', '1.3', false);     // the hairline
        edge('rgba(255,255,255,.95)', '1.1', true);   // the bright rim
        arrow.append(glass, svg);
        pointer.append(arrow);

        const add = () => document.documentElement.appendChild(pointer);
        if (document.documentElement) add(); else addEventListener('DOMContentLoaded', add);

        addEventListener('mousemove', (e) => {
            if (pointer.style.opacity === '0') {
                // Coming in from another page: appear at the spot, not glide from where it last was.
                pointer.style.transition = 'none';
                pointer.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
                pointer.getBoundingClientRect();
                pointer.style.transition = gliding;
                pointer.style.opacity = '1';
            }
            pointer.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
        }, true);
        // The mouse has gone into a frame, or out of this one: this pointer steps aside.
        addEventListener('mouseover', (e) => {
            if (e.target instanceof HTMLIFrameElement) pointer.style.opacity = '0';
        }, true);
        addEventListener('mouseout', (e) => {
            if (inside && !e.relatedTarget) pointer.style.opacity = '0';
        }, true);
    }, s.instant ? 0 : s.glide / s.speed);
}

// Click effect: each time the button goes down the arrow dips as if pressed, and a thin
// ring spreads out from the spot and fades.
async function clickEffect(page, s) {
    await page.addInitScript((colour) => {
        addEventListener('mousedown', (e) => {
            const arrow = document.querySelector('[data-demo="arrow"]');
            if (arrow) {
                arrow.animate(
                    [{ transform: 'scale(1)' }, { transform: 'scale(.72)', offset: 0.35 }, { transform: 'scale(1)' }],
                    { duration: 320, easing: 'ease-out' },
                );
            }
            const ring = document.createElement('div');
            ring.setAttribute('data-demo', 'ring');
            ring.style.cssText = 'position:fixed;z-index:2147483646;width:18px;height:18px;margin:-9px 0 0 -9px;' +
                `border-radius:50%;border:2px solid ${colour};pointer-events:none;left:${e.clientX}px;top:${e.clientY}px`;
            document.documentElement.appendChild(ring);
            ring.animate(
                [{ transform: 'scale(.5)', opacity: 1 }, { transform: 'scale(3.6)', opacity: 0 }],
                { duration: 600, easing: 'ease-out' },
            ).finished.then(() => ring.remove());
        }, true);
    }, s.ring);
}

// Key badges: when a shortcut or a named key is pressed (Ctrl + K, Enter, Esc, an arrow),
// it shows for a moment as glass key caps at the foot of the screen. Ordinary typing is
// not shown: the audience can read that in the field.
async function keyBadges(page, s) {
    if (s.instant) return;
    await page.addInitScript(([stay, moveOn]) => {
        const NAMED = {
            // Delete is left out: emptying a field before typing into it presses Delete.
            Enter: 'Enter', Tab: 'Tab', Escape: 'Esc', Home: 'Home', End: 'End',
            PageUp: 'Page Up', PageDown: 'Page Down',
            ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
        };
        const mac = /Mac/.test(navigator.platform);
        let row = null;
        let fading = null;

        addEventListener('keydown', (e) => {
            if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return;   // a modifier on its own
            if (window.demoWaiting && moveOn.includes(e.key)) return;           // the key that moves the demo on
            const held = e.ctrlKey || e.metaKey || e.altKey;
            const named = NAMED[e.key] || (/^F\d+$/.test(e.key) ? e.key : '');
            if (!held && !named) return;                                        // ordinary typing

            const caps = [];
            if (e.ctrlKey) caps.push('Ctrl');
            if (e.metaKey) caps.push(mac ? '⌘' : 'Win');
            if (e.altKey) caps.push(mac ? '⌥' : 'Alt');
            if (e.shiftKey) caps.push('Shift');
            caps.push(named || (e.key.length === 1 ? e.key.toUpperCase() : e.key));

            // One row at a time: a new press takes the place of the last.
            if (row) row.remove();
            if (fading) clearTimeout(fading);
            row = document.createElement('div');
            row.setAttribute('data-demo', 'keys');
            row.style.cssText = 'position:fixed;left:50%;bottom:9%;z-index:2147483646;display:flex;gap:6px;' +
                'align-items:center;transform:translateX(-50%);pointer-events:none;' +
                'font:500 15px/1 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827';
            caps.forEach((text, i) => {
                if (i) row.appendChild(document.createTextNode('+'));
                const cap = document.createElement('span');
                cap.textContent = text;
                cap.style.cssText = 'min-width:20px;padding:9px 13px;border-radius:10px;text-align:center;' +
                    'background:linear-gradient(180deg,rgba(255,255,255,.9),rgba(255,255,255,.62));' +
                    'border:1px solid rgba(17,24,39,.28);border-bottom-width:2px';
                cap.style.backdropFilter = 'blur(10px) saturate(170%)';
                row.appendChild(cap);
            });
            document.documentElement.appendChild(row);
            row.animate([{ opacity: 0, marginBottom: '-6px' }, { opacity: 1, marginBottom: '0' }], { duration: 140 });
            const mine = row;
            fading = setTimeout(() => {
                mine.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260 }).finished.then(() => mine.remove());
            }, stay);
        }, true);
    }, [s.badge / s.speed, s.keys]);
}

// Arrow key stages: `await page.pause();` no longer opens the Inspector. The demo simply
// waits, with nothing extra on screen, until you press Right Arrow (or Page Down, so a
// slide clicker works). Played instantly, it does not wait at all.
async function arrowKeys(page, s) {
    page.pause = async () => {
        if (!s.instant) await holdForKey(page, s.keys);
    };
}

// Slow hands: move to a thing and rest on it before pressing it, and type key by key.
async function slowHands(page, s, hands) {
    if (s.instant) return;
    hands.wrap(['click', 'dblclick', 'check', 'uncheck'], async (it, go) => {
        await it.hover();
        await page.waitForTimeout(s.rest / s.speed);
        return go();
    });
    hands.wrap(['fill'], async (it, go, name, [text]) => {
        await it.click();
        await go('');   // empty the field first, as fill does
        await it.pressSequentially(String(text), { delay: s.keyDelay / s.speed });
    });
}

// Smooth scrolling: before the hands touch a thing that is off screen, the page scrolls to
// it at a pace you can follow, instead of jumping there.
async function smoothScroll(page, s, hands) {
    if (s.instant) return;
    hands.wrap(['hover', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption'], async (it, go) => {
        await it.waitFor({ state: 'attached' });
        await it.evaluate(async (el, screenful) => {
            // Every scrolling box around the thing, innermost first, ending with the page itself.
            const whole = document.scrollingElement || document.documentElement;
            const boxes = [];
            for (let box = el.parentElement; box && box !== whole; box = box.parentElement) {
                const flow = getComputedStyle(box).overflowY;
                if ((flow === 'auto' || flow === 'scroll') && box.scrollHeight > box.clientHeight) boxes.push(box);
            }
            boxes.push(whole);

            for (const box of boxes) {
                const frame = box === whole ? { top: 0, height: innerHeight } : box.getBoundingClientRect();
                const spot = el.getBoundingClientRect();
                // Comfortably in view already: leave it where it is.
                if (spot.top >= frame.top + 8 && spot.bottom <= frame.top + frame.height - 8) continue;
                // Otherwise bring its middle to the middle of the box, as far as the box can scroll.
                const from = box.scrollTop;
                const wish = from + (spot.top + spot.height / 2) - (frame.top + frame.height / 2);
                const to = Math.max(0, Math.min(wish, box.scrollHeight - box.clientHeight));
                const far = Math.abs(to - from);
                if (far < 2) continue;
                // A long way takes longer, but never drags: between half a screenful's time and twice it.
                const time = screenful * Math.max(0.5, Math.min(2, far / frame.height));
                const was = box.style.scrollBehavior;
                box.style.scrollBehavior = 'auto';   // the page's own smoothing would fight ours
                await new Promise((done) => {
                    const began = performance.now();
                    const step = (now) => {
                        const t = Math.min(1, (now - began) / time);
                        const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;   // ease in and out
                        box.scrollTop = from + (to - from) * eased;
                        if (t < 1) requestAnimationFrame(step); else done();
                    };
                    requestAnimationFrame(step);
                });
                box.style.scrollBehavior = was;
            }
        }, s.scroll / s.speed).catch(() => {});   // if this cannot scroll, Playwright still will
        return go();
    });
}

// Wait for the app: before the hands touch anything, wait until the app has stopped asking
// its server for things, so that a step is not done to a page that is still loading. It
// waits for a quarter of a second of quiet, and never longer than FEEL.settle. A request
// that has been open for seconds is not waited for: some apps keep one open always.
async function steady(page, s, hands) {
    const asked = new Map();   // each thing the app is waiting for -> when it asked
    let quiet = Date.now();    // when it last stopped waiting for something
    const counts = (request) => ['document', 'xhr', 'fetch', 'script'].includes(request.resourceType());
    const over = (request) => {
        if (asked.delete(request)) quiet = Date.now();
    };
    page.on('request', (request) => {
        if (counts(request)) asked.set(request, Date.now());
    });
    page.on('requestfinished', over);
    page.on('requestfailed', over);
    hands.wrap(['hover', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption'], async (it, go) => {
        const until = Date.now() + s.settle;
        while (Date.now() < until) {
            const now = Date.now();
            for (const [request, since] of asked) {
                if (now - since > 4000) asked.delete(request);
            }
            if (!asked.size && now - quiet >= 250) break;
            await page.waitForTimeout(50);
        }
        return go();
    });
}

// Fail softly: a step that cannot find its target does not end the demo. After looking
// for FEEL.patience, the step is skipped and a small note says which; do it by hand, then
// press Right Arrow and the demo carries on with the next step.
// Played instantly, steps fail in the usual way, so you find them before the day.
async function failSoftly(page, s, hands) {
    if (s.instant) return;
    page.setDefaultTimeout(s.patience);
    page.setDefaultNavigationTimeout(30000);   // pages still get the usual time to load
    let busy = false;   // one note for a step, even though a fill is also a click
    hands.wrap(['hover', 'click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption'], async (it, go, name) => {
        if (busy) return go();
        busy = true;
        try {
            return await go();
        } catch (error) {
            if (page.isClosed()) throw error;
            const what = String(it).slice(0, 70);
            await holdForKey(page, s.keys, `Skipped: ${name} ${what} · do it by hand, then press →`);
        } finally {
            busy = false;
        }
    });
}

// One thing, by whichever of several ways finds it and nothing else. The ways are tried in
// order, the first given a moment to itself (a page still loading may fit a poorer way
// before the best one). If none finds one thing in the time allowed, the first is used,
// and says what is wrong with it in the usual way. What comes back can be pressed, typed
// into and so on, like the thing itself.
function anyOf(ways, wait) {
    const page = ways[0].page();
    let chosen = null;
    const choose = async () => {
        const began = Date.now();
        while (!chosen) {
            const waited = Date.now() - began;
            for (const way of waited < Math.min(1500, wait / 3) ? [ways[0]] : ways) {
                if (await way.count().catch(() => 0) === 1) {
                    chosen = way;
                    break;
                }
            }
            if (!chosen && waited > wait) chosen = ways[0];
            if (!chosen) await page.waitForTimeout(120);
        }
        return chosen;
    };
    const hand = (name) => async (...args) => (await choose())[name](...args);
    return Object.fromEntries(['click', 'dblclick', 'check', 'uncheck', 'fill', 'press', 'selectOption', 'hover'].map((name) => [name, hand(name)]));
}

// The features in the order they are put on. The order matters for the hands: each wraps
// the ones before it, so failing softly is outermost and catches whatever the rest throw.
const RUN = { pointer, clickEffect, keyBadges, arrowKeys, slowHands, smoothScroll, steady, failSoftly };
const ORDER = Object.keys(RUN);

// The page-side wrapper the app uses while previewing: it notes every listener a feature
// adds, so that the preview can be taken off the page again without reloading it.
function collect(feature, arg) {
    if (window.frameElement && window.frameElement.hasAttribute('data-stage')) return;   // not inside the panels
    const added = (window.__stagePreview = window.__stagePreview || []);
    const real = window.addEventListener;
    window.addEventListener = function (type, fn, how) {
        added.push([type, fn, how]);
        return real.call(window, type, fn, how);
    };
    try { feature(arg); } finally { delete window.addEventListener; }
}

// ---------------------------------------------------------------------------------------
// For the app: put the chosen features on a page, and take them off again.
// ---------------------------------------------------------------------------------------

// Dress a page for a preview. Returns `undress()`, which puts everything back.
// `before(hands)` lets the caller wrap the hands first, underneath every feature.
export async function dress(page, options, { before } = {}) {
    const s = { ...options.settings, speed: Number(options.settings.pace) || 1, instant: Boolean(options.features.instant) };
    const planted = [];

    // While dressing, a feature's page script is also run on the page as it is now, and is
    // remembered so it can be removed. In the exported helper it is a plain addInitScript.
    page.addInitScript = async (feature, arg) => {
        const content = `(${collect})(${feature}, ${JSON.stringify(arg)})`;
        const proto = Object.getPrototypeOf(page);
        planted.push(await proto.addInitScript.call(page, { content }));
        await page.evaluate(content).catch(() => {});
    };
    // What a feature listens for on the page itself is remembered too, to stop listening afterwards.
    const heard = [];
    page.on = (event, listener) => {
        heard.push([event, listener]);
        return Object.getPrototypeOf(page).on.call(page, event, listener);
    };
    const hands = takeHands(page);
    if (before) before(hands);
    try {
        for (const id of ORDER) {
            if (options.features[id]) await RUN[id](page, s, hands);
        }
    } finally {
        delete page.addInitScript;
        delete page.on;
    }

    return async function undress() {
        takeHands(page);          // back to Playwright's own hands
        for (const [event, listener] of heard) page.off(event, listener);
        delete page.pause;        // and its own pause
        page.setDefaultTimeout(30000);
        for (const script of planted) await script.dispose().catch(() => {});
        await page.evaluate(() => {
            for (const [type, fn, how] of window.__stagePreview || []) removeEventListener(type, fn, how);
            window.__stagePreview = [];
            window.demoWaiting = false;
            document.querySelectorAll('[data-demo]').forEach((el) => el.remove());
        }).catch(() => {});
    };
}

// Used by the app at the end of each stage of a preview, whatever is switched on.
export { holdForKey, anyOf };

// ---------------------------------------------------------------------------------------
// For export: write demo-helper.ts with the chosen features only.
// ---------------------------------------------------------------------------------------

const FULL_SCREEN = `
    // Full screen: the page is as large as the window, and when presenting the window is
    // opened full screen with no address bar, no tabs and no "controlled by software" banner.
    viewport: async ({}, use) => { await use(null); },
    // A set scale cannot be combined with a page that fills its window, so it is unset.
    deviceScaleFactor: async ({}, use) => { await use(undefined); },
    launchOptions: [
        async ({}, use) => {
            // Set to play instantly, it is being worked on: leave it in an ordinary window.
            const working = ['instant', '0'].includes((process.env.DEMO_SPEED || '').toLowerCase());
            await use(working ? {} : { args: ['--kiosk'], ignoreDefaultArgs: ['--enable-automation'] });
        },
        { scope: 'worker' },
    ],
`;

// A value as it is written in the helper.
const written = (value) => JSON.stringify(value).replace(/"/g, "'").replace(/,/g, ', ');

// The text of demo-helper.ts for these options.
// `credit` is a line for the top saying where the file came from. `ways` says the
// recording has things with more than one way to find them, and so needs `oneOf`.
export function helperSource(options, { credit = '', ways = false } = {}) {
    const on = (id) => Boolean(options.features[id]);
    const chosen = ORDER.filter(on);
    const usesHands = ['slowHands', 'smoothScroll', 'steady', 'failSoftly'].some(on);
    const usesHold = on('arrowKeys') || on('failSoftly');

    const has = FEATURES.filter((f) => on(f.id)).map((f) => `//     ${f.name}: ${f.hint.charAt(0).toLowerCase()}${f.hint.slice(1)}`);
    const feel = SETTINGS.filter((s) => !s.needs || s.needs.some(on)).map((s) => {
        const value = `${s.key}: ${written(options.settings[s.key] ?? s.value)},`;
        return `    ${value.padEnd(36)}// ${s.note}`;
    });
    const calls = chosen.map((id) => `        await ${id}(page, s${RUN[id].length > 2 ? ', hands' : ''});`);

    const parts = [
        '// @ts-nocheck  (plain JavaScript inside, so an editor need not check it)',
        '//',
        '// Demo helper for Playwright. Start a recording with this line in place of its first one:',
        "//     import { test, expect } from './demo-helper';",
        '//',
        '// This copy has:',
        ...(has.length ? has : ['//     nothing switched on: recordings play as Playwright plays them']),
        ...(credit ? ['//', `// ${credit}`] : []),
        "import { test as base } from '@playwright/test';",
        "export { expect } from '@playwright/test';",
        '',
        '// The numbers that set the feel. Change them here.',
        'const FEEL = {',
        ...feel,
        '};',
        '',
        'export const test = base.extend({' + (on('fullScreen') ? FULL_SCREEN : ''),
        '    page: async ({ page, headless }, use) => {',
        // With Instant switched on the pace is 0, which is instant, unless DEMO_SPEED says otherwise.
        `        const speed = speedOf(headless, ${on('instant') ? '0' : 'FEEL.pace'});   // 0 means instant`,
        '        const s = { ...FEEL, speed: speed || 1, instant: speed === 0 };',
        ...(usesHands ? ['        const hands = takeHands(page);'] : []),
        ...calls,
        '        await use(page);',
        '    },',
        '});',
        ...(ways ? [
            '',
            '// A thing with more than one way to find it: `oneOf(first, second).click()` uses whichever',
            '// of them finds one thing and one only, so that a change of wording does not stop the demo.',
            `export const oneOf = (...ways) => anyOf(ways, ${on('failSoftly') ? 'FEEL.patience' : '8000'});`,
            '',
            commented(anyOf),
        ] : []),
        '',
        commented(speedOf),
        ...(usesHands ? ['', commented(takeHands)] : []),
        ...(usesHold ? ['', commented(holdForKey)] : []),
        ...chosen.flatMap((id) => ['', commented(RUN[id])]),
        '',
    ];
    return parts.join('\n');
}

// A function's text together with the comment written above it in this file, which is
// read once so that the comments are exported with the functions.
const ownText = readFileSync(new URL(import.meta.url), 'utf8');
function commented(fn) {
    const text = fn.toString();
    const at = ownText.indexOf(text);
    const above = ownText.slice(0, at).trimEnd().split('\n');
    const lines = [];
    while (above.length && above.at(-1).startsWith('//')) lines.unshift(above.pop());
    return [...lines, text].join('\n');
}
