// Projects: the demos the app keeps for you, each in a file of its own in one folder.
//
// A project is a demo exactly as Save writes it (see `saved` in stage.mjs), so what was
// typed to sign in is never in one. This folder is the only place written to here, and a
// project is named in it by an id made here: nothing from outside is ever used as a path.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ID = /^[0-9a-f]{12}$/;
const END = '.stage.json';

export class Projects {
    constructor(folder) {
        this.folder = folder;
        this.known = new Map();   // id -> { name, url, used }: enough to list a project without opening it
        let files = [];
        try { files = readdirSync(folder); } catch { /* no folder yet, so no projects yet */ }
        for (const file of files) {
            const id = file.endsWith(END) ? file.slice(0, -END.length) : '';
            if (!ID.test(id)) continue;
            try {
                const about = statSync(this.#file(id));
                if (about.size > 50e6) continue;   // too big to be a demo
                const demo = JSON.parse(readFileSync(this.#file(id), 'utf8'));
                this.known.set(id, { name: String(demo.name || 'My demo').slice(0, 60), url: String(demo.url || '').slice(0, 2000), used: about.mtimeMs });
            } catch { /* not a project: left as it is, and not listed */ }
        }
    }

    #file(id) {
        return path.join(this.folder, `${id}${END}`);
    }

    // Every project, the one used last first.
    list() {
        return [...this.known].map(([id, about]) => ({ id, ...about })).sort((a, b) => b.used - a.used);
    }

    // The text of a project, or nothing if there is no such project.
    read(id) {
        if (!this.known.has(id)) return '';
        try { return readFileSync(this.#file(id), 'utf8'); } catch { return ''; }
    }

    // Keep a demo. Under an id that is not a project's it becomes a new project. Says the
    // id it is kept under.
    keep(id, text, { name, url }) {
        const under = this.known.has(id) ? id : randomBytes(6).toString('hex');
        mkdirSync(this.folder, { recursive: true });
        // Written beside its place and then moved into it, so a project is never half written.
        writeFileSync(`${this.#file(under)}.part`, text);
        renameSync(`${this.#file(under)}.part`, this.#file(under));
        this.known.set(under, { name, url, used: Date.now() });
        return under;
    }

    // Take a project out, file and all.
    remove(id) {
        if (!this.known.has(id)) return;
        rmSync(this.#file(id), { force: true });
        this.known.delete(id);
    }
}
