// Sign-in details from a file.
//
// A demo reads its user name and password from the environment as it runs, in
// DEMO_USERNAME and DEMO_PASSWORD. A file named .env can hold them between starts, so they
// need not be set by hand each time:
//
//     DEMO_USERNAME=sam@example.com
//     DEMO_PASSWORD=your password
//
// Those two names are the only ones taken from the file. A value set in the real
// environment is left as it is: the file fills in only what is missing. The file is read
// again each time it is asked for, so a change to it is used by the next preview.
import { existsSync, readFileSync, statSync } from 'node:fs';

export const ENV = ['DEMO_USERNAME', 'DEMO_PASSWORD'];

// `files` are the places to look, in order: the first that is there is the one read.
// Returns `read()`, which reads it into `env` and says which file it was (or the first
// place looked, if there is none yet, so the app can say where to put one).
export function envFile(files, env = process.env) {
    const mine = new Set();   // the names this file set, to take back when it no longer sets them
    return function read() {
        const file = files.find((one) => existsSync(one)) || files[0] || '';
        let text = '';
        try {
            if (file && statSync(file).size < 100e3) text = readFileSync(file, 'utf8');
        } catch { /* not there, or not to be read: nothing is set from it */ }
        for (const name of mine) delete env[name];
        mine.clear();
        for (const line of text.split(/\r?\n/)) {
            const found = /^\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
            if (!found || !ENV.includes(found[1])) continue;
            // Quotes around a value are not part of it.
            const value = found[2].replace(/^(['"])(.*)\1$/, '$2');
            if (value && !env[found[1]]) {
                env[found[1]] = value;
                mine.add(found[1]);
            }
        }
        return file;
    };
}
