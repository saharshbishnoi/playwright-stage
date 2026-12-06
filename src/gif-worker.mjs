// GIFs are made here, beside the app and not in it, so that making one never holds up the
// demo it is being made of. The app sends the screen a few times a second (see
// electron/main.mjs); one GIF is made at a time.
//
//     { open: file, width, height }   begin a GIF
//     { pixels, when }                the screen at a moment: blue, green, red and one unused byte to a pixel
//     { end: true, when }             the GIF is complete
//     { quit: true }                  answer { quit: true } once every file has been written out
import { createWriteStream } from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { GifWriter } from './gif.mjs';

let gif = null;
let file = null;
const closing = [];

parentPort.on('message', (message) => {
    if (message.open) {
        file = createWriteStream(message.open);
        gif = new GifWriter((bytes) => file.write(bytes), message.width, message.height);
    } else if (message.pixels && gif) {
        gif.frame(new Uint8Array(message.pixels), message.when, { blueFirst: true });
        parentPort.postMessage({ took: true });   // the app sends no more than this can keep up with
    } else if (message.end && gif) {
        gif.end(message.when);
        const done = file;
        closing.push(new Promise((closed) => done.end(closed)));
        gif = null;
        file = null;
    } else if (message.quit) {
        Promise.all(closing).then(() => parentPort.postMessage({ quit: true }));
    }
});
