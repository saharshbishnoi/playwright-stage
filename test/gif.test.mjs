// A GIF written here reads back as the pictures that went in: checked by unpacking it
// again, the way a program that shows GIFs does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GifWriter } from '../src/gif.mjs';

// Read a GIF: its size, and each picture as { left, top, width, height, stays, pixels },
// the pixels as red, green and blue in one number each.
function read(file) {
    assert.equal(file.subarray(0, 6).toString(), 'GIF89a');
    const out = { width: file.readUInt16LE(6), height: file.readUInt16LE(8), loops: false, pictures: [], ended: false };
    let at = 13;
    let stays = 0;
    while (at < file.length) {
        const kind = file[at++];
        if (kind === 0x3b) { out.ended = at === file.length; break; }
        if (kind === 0x21) {
            const what = file[at++];
            if (what === 0xf9) stays = file.readUInt16LE(at + 2);
            if (what === 0xff && file.subarray(at + 1, at + 12).toString() === 'NETSCAPE2.0') out.loops = true;
            while (file[at]) at += file[at] + 1;
            at++;
            continue;
        }
        assert.equal(kind, 0x2c, 'a picture begins here');
        const [left, top, width, height] = [1, 3, 5, 7].map((n) => file.readUInt16LE(at - 1 + n));
        const bits = (file[at + 8] & 7) + 1;
        at += 9;
        const colours = Array.from({ length: 1 << bits }, (unused, i) => file[at + i * 3] << 16 | file[at + i * 3 + 1] << 8 | file[at + i * 3 + 2]);
        at += 3 << bits;
        const least = file[at++];
        const packed = [];
        while (file[at]) { packed.push(...file.subarray(at + 1, at + 1 + file[at])); at += file[at] + 1; }
        at++;
        // Unpack: codes of growing size, each a run of pixels seen before.
        const clear = 1 << least;
        let size = least + 1;
        let runs = [];
        let before = null;
        let held = 0;
        let holding = 0;
        const numbers = [];
        const reset = () => { runs = Array.from({ length: clear + 2 }, (unused, i) => [i]); size = least + 1; before = null; };
        reset();
        for (const byte of packed) {
            held |= byte << holding;
            holding += 8;
            while (holding >= size) {
                const code = held & ((1 << size) - 1);
                held >>>= size;
                holding -= size;
                if (code === clear) { reset(); continue; }
                if (code === clear + 1) { holding = -1e9; break; }
                const run = code < runs.length ? runs[code] : [...before, before[0]];
                numbers.push(...run);
                if (before && runs.length < 4096) runs.push([...before, run[0]]);
                if (runs.length >= 1 << size && size < 12) size++;
                before = run;
            }
        }
        out.pictures.push({ left, top, width, height, stays, pixels: numbers.map((n) => colours[n]) });
    }
    return out;
}

// A screen of one colour with a block of another on it, four bytes to a pixel.
function screen(width, height, back, block, at) {
    const pixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const inBlock = at && x >= at.x && x < at.x + 4 && y >= at.y && y < at.y + 3;
            pixels.writeUInt32LE((0xff000000 | (inBlock ? block : back)) >>> 0, (y * width + x) * 4);
        }
    }
    return pixels;
}
const BGR = (r, g, b) => b << 16 | g << 8 | r;   // as written with the red byte first

test('pictures come back as they went in, each only where the screen changed', () => {
    const pieces = [];
    const gif = new GifWriter((bytes) => pieces.push(Buffer.from(bytes)), 20, 10);
    gif.frame(screen(20, 10, BGR(250, 250, 250), 0), 1000);
    gif.frame(screen(20, 10, BGR(250, 250, 250), BGR(200, 0, 30), { x: 5, y: 2 }), 1500);
    gif.frame(screen(20, 10, BGR(250, 250, 250), BGR(200, 0, 30), { x: 5, y: 2 }), 1700);   // nothing changed: no picture
    gif.frame(screen(20, 10, BGR(250, 250, 250), BGR(200, 0, 30), { x: 12, y: 6 }), 2200);
    gif.end(3000);
    const made = read(Buffer.concat(pieces));

    assert.deepEqual({ width: made.width, height: made.height, loops: made.loops, ended: made.ended }, { width: 20, height: 10, loops: true, ended: true });
    assert.deepEqual(made.pictures.map(({ left, top, width, height, stays }) => [left, top, width, height, stays]), [
        [0, 0, 20, 10, 50],     // the whole screen, for half a second
        [5, 2, 4, 3, 70],       // only the block that appeared; it stays through the moment nothing changed
        [5, 2, 11, 7, 80],      // from where the block was to where it went
    ]);
    assert.ok(made.pictures[0].pixels.every((c) => c === 0xfafafa));
    assert.ok(made.pictures[1].pixels.every((c) => c === 0xc8001e));
    const moved = made.pictures[2];
    assert.equal(moved.pixels[0], 0xfafafa, 'where the block was is the background again');
    assert.equal(moved.pixels[moved.pixels.length - 1], 0xc8001e, 'and the block is where it went');
});

test('a screen of many colours is packed and unpacked without loss when it has 256 or fewer', () => {
    const width = 64;
    const height = 48;
    const pixels = Buffer.alloc(width * height * 4);
    // 256 colours in runs and repeats, enough to fill the packer's table and start it again.
    for (let i = 0; i < width * height; i++) pixels.writeUInt32LE((0xff000000 | ((i * 7919) % 256) * 0x010203 % 0x1000000) >>> 0, i * 4);
    const pieces = [];
    const gif = new GifWriter((bytes) => pieces.push(Buffer.from(bytes)), width, height);
    gif.frame(pixels, 0, { blueFirst: true });
    gif.end(100);
    const [picture] = read(Buffer.concat(pieces)).pictures;
    assert.equal(picture.pixels.length, width * height);
    for (let i = 0; i < width * height; i += 97) assert.equal(picture.pixels[i], pixels.readUInt32LE(i * 4) & 0xffffff);
});

test('with more than 256 colours, each pixel gets a colour close to its own', () => {
    const width = 80;
    const height = 60;
    const pixels = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) pixels.writeUInt32LE((0xff000000 | (x * 3) << 16 | (y * 4) << 8 | ((x + y) & 255)) >>> 0, (y * width + x) * 4);
    }
    const pieces = [];
    const gif = new GifWriter((bytes) => pieces.push(Buffer.from(bytes)), width, height);
    gif.frame(pixels, 0, { blueFirst: true });
    gif.end(40);
    const [picture] = read(Buffer.concat(pieces)).pictures;
    assert.ok(new Set(picture.pixels).size <= 256);
    let worst = 0;
    for (let i = 0; i < width * height; i++) {
        const want = pixels.readUInt32LE(i * 4) & 0xffffff;
        const got = picture.pixels[i];
        worst = Math.max(worst, Math.abs((want >> 16) - (got >> 16)), Math.abs(((want >> 8) & 255) - ((got >> 8) & 255)), Math.abs((want & 255) - (got & 255)));
    }
    assert.ok(worst < 40, `no colour is far from its own (the furthest is ${worst} of 255 away)`);
});
