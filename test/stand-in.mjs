// A stage with a page that goes nowhere, for the tests that need no browser. `did` passes
// on something done on the page, as the recorder inside a real page would.
import { Stage } from '../src/stage.mjs';

export async function standIn({ projects = null, out } = {}) {
    const frame = {};
    const page = {
        went: [],
        exposeBinding: async (name, saw) => { page.saw = saw; },
        addInitScript: async () => {},
        on() {},
        mainFrame: () => frame,
        goto: async (url) => { page.went.push(url); },
        evaluate: async () => {},
    };
    const stage = new Stage({
        projects,
        out,
        host: { page, show() {}, picture: async () => '', clean: async () => {}, focus() {}, reveal() {}, fullScreen() {} },
    });
    await stage.attach();
    return { stage, page, did: (event) => page.saw({ page, frame }, event) };
}
