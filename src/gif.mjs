// GIF: a moving picture in a file that every program can show, written here with no
// help from outside.
//
// A GIF is a row of pictures, each with up to 256 colours of its own and a time to stay
// on screen. To keep the file small, a picture holds only the part of the screen that has
// changed since the one before, and a moment in which nothing changed is not a picture at
// all: the one before simply stays longer.
//
//     const gif = new GifWriter((bytes) => file.write(bytes), width, height);
//     gif.frame(pixels, when);   // pixels: four bytes each; when: milliseconds, on any clock
//     gif.end(when);

// The colours for a picture: every colour in it if there are 256 or fewer, otherwise the
// 256 that serve it best, found by cutting the colours into boxes at their middles.
function coloursFor(pixels) {
    const seen = new Set();
    for (let i = 0; i < pixels.length && seen.size <= 256; i++) seen.add(pixels[i]);
    if (seen.size <= 256) return [...seen];

    // A sample is enough to choose by, and keeps a large picture quick.
    const step = Math.max(1, Math.floor(pixels.length / 30000));
    const sample = new Uint32Array(Math.ceil(pixels.length / step));
    for (let i = 0, n = 0; i < pixels.length; i += step) sample[n++] = pixels[i];
    // To sort by one of the three, it is turned to the front: 0 red, 1 green, 2 blue.
    const turn = (c, by) => (by === 0 ? c : by === 1 ? ((c >> 8) & 255) << 16 | (c >> 16) << 8 | (c & 255) : (c & 255) << 16 | (c >> 16) << 8 | ((c >> 8) & 255));
    const back = (c, by) => (by === 0 ? c : by === 1 ? ((c >> 8) & 255) << 16 | (c >> 16) << 8 | (c & 255) : ((c >> 8) & 255) << 16 | (c & 255) << 8 | (c >> 16));
    const measure = (colours) => {
        const low = [255, 255, 255];
        const high = [0, 0, 0];
        for (const c of colours) {
            const parts = [c >> 16, (c >> 8) & 255, c & 255];
            for (let k = 0; k < 3; k++) {
                if (parts[k] < low[k]) low[k] = parts[k];
                if (parts[k] > high[k]) high[k] = parts[k];
            }
        }
        const spread = high.map((top, k) => top - low[k]);
        const by = spread.indexOf(Math.max(...spread));
        return { colours, by, spread: spread[by] };
    };
    const boxes = [measure(sample)];
    while (boxes.length < 256) {
        // The box whose colours are furthest apart is cut in two at its middle colour.
        let widest = -1;
        for (let i = 0; i < boxes.length; i++) {
            if (boxes[i].spread > 0 && (widest < 0 || boxes[i].spread > boxes[widest].spread)) widest = i;
        }
        if (widest < 0) break;
        const { colours, by } = boxes[widest];
        const sorted = colours.map((c) => turn(c, by)).sort();
        // Cut where the colour changes, so both halves have something in them.
        let cut = sorted.length >> 1;
        while (cut < sorted.length - 1 && (sorted[cut] >> 16) === (sorted[cut - 1] >> 16)) cut++;
        while (cut > 1 && (sorted[cut] >> 16) === (sorted[cut - 1] >> 16)) cut--;
        boxes.splice(widest, 1,
            measure(sorted.subarray(0, cut).map((c) => back(c, by))),
            measure(sorted.subarray(cut).map((c) => back(c, by))));
    }
    return boxes.map(({ colours }) => {
        let r = 0;
        let g = 0;
        let b = 0;
        for (const c of colours) { r += c >> 16; g += (c >> 8) & 255; b += c & 255; }
        const n = colours.length || 1;
        return Math.round(r / n) << 16 | Math.round(g / n) << 8 | Math.round(b / n);
    });
}

// Each pixel as the number of the colour nearest to it. Near colours are looked up
// together (by their top five bits of red, green and blue), so the search is done once
// for each kind of colour, not once for each pixel.
function numbered(pixels, colours) {
    const exact = new Map(colours.map((c, i) => [c, i]));
    const near = new Int16Array(32768).fill(-1);
    const out = new Uint8Array(pixels.length);
    for (let i = 0; i < pixels.length; i++) {
        const c = pixels[i];
        let n = exact.get(c);
        if (n === undefined) {
            const key = (c >> 19) << 10 | ((c >> 11) & 31) << 5 | ((c >> 3) & 31);
            n = near[key];
            if (n < 0) {
                let least = Infinity;
                for (let k = 0; k < colours.length; k++) {
                    const dr = (c >> 16) - (colours[k] >> 16);
                    const dg = ((c >> 8) & 255) - ((colours[k] >> 8) & 255);
                    const db = (c & 255) - (colours[k] & 255);
                    const far = dr * dr + dg * dg + db * db;
                    if (far < least) { least = far; n = k; }
                }
                near[key] = n;
            }
        }
        out[i] = n;
    }
    return out;
}

// Pack the numbered pixels the way a GIF packs them: runs that have been seen before are
// written as one code, in as few bits as will hold the codes so far (at most twelve).
function packed(numbers, bits) {
    const clear = 1 << bits;
    const out = [];
    let size = bits + 1;
    let next = clear + 2;
    let known = new Map();
    let held = 0;
    let holding = 0;
    const put = (code) => {
        held |= code << holding;
        holding += size;
        while (holding >= 8) { out.push(held & 255); held >>>= 8; holding -= 8; }
    };
    put(clear);
    let run = numbers[0];
    for (let i = 1; i < numbers.length; i++) {
        const key = run << 8 | numbers[i];
        const code = known.get(key);
        if (code !== undefined) { run = code; continue; }
        put(run);
        if (next === 4096) {
            // No codes left: start again from none.
            put(clear);
            known = new Map();
            size = bits + 1;
            next = clear + 2;
        } else {
            if (next >= 1 << size) size++;
            known.set(key, next++);
        }
        run = numbers[i];
    }
    put(run);
    put(clear + 1);
    if (holding) out.push(held & 255);
    return out;
}

export class GifWriter {
    // write: called with each piece of the file as it is made.
    constructor(write, width, height) {
        this.write = write;
        this.width = width;
        this.height = height;
        this.shown = null;     // the screen as the last picture left it, a number to a pixel
        this.waiting = null;   // the last picture, kept back until it is known how long it stays
        const head = Buffer.alloc(13);
        head.write('GIF89a');
        head.writeUInt16LE(width, 6);
        head.writeUInt16LE(height, 8);
        head[10] = 0x70;   // no colours shared by all pictures: each brings its own
        write(head);
        write(Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0]));   // play round and round
    }

    // The screen at a moment. `pixels` has four bytes to a pixel: red, green, blue and one
    // unused, or blue, green, red and one unused if `blueFirst` (as a screen is captured).
    frame(pixels, when, { blueFirst = false } = {}) {
        const { width, height } = this;
        const bytes = pixels.byteOffset % 4 ? Uint8Array.from(pixels) : pixels;
        const raw = new Uint32Array(bytes.buffer, bytes.byteOffset, width * height);
        const now = new Uint32Array(width * height);
        for (let i = 0; i < now.length; i++) {
            const c = raw[i] & 0xffffff;
            now[i] = blueFirst ? c : (c & 255) << 16 | (c & 0xff00) | c >> 16;
        }

        // The part that has changed: from the first row and column that differ to the last.
        let top = 0;
        let bottom = height - 1;
        let left = 0;
        let right = width - 1;
        if (this.shown) {
            const before = this.shown;
            const rowSame = (y) => { for (let x = y * width, end = x + width; x < end; x++) if (now[x] !== before[x]) return false; return true; };
            while (top < height && rowSame(top)) top++;
            if (top === height) return;   // nothing has changed: the picture before stays longer
            while (rowSame(bottom)) bottom--;
            const columnSame = (x) => { for (let y = top; y <= bottom; y++) if (now[y * width + x] !== before[y * width + x]) return false; return true; };
            while (columnSame(left)) left++;
            while (columnSame(right)) right--;
        }
        this.#flush(when);
        this.shown = now;

        const w = right - left + 1;
        const h = bottom - top + 1;
        const part = new Uint32Array(w * h);
        for (let y = 0; y < h; y++) part.set(now.subarray((top + y) * width + left, (top + y) * width + left + w), y * w);
        const colours = coloursFor(part);
        let bits = 2;
        while (1 << bits < colours.length) bits++;
        const table = Buffer.alloc(3 << bits);
        colours.forEach((c, i) => { table[i * 3] = c >> 16; table[i * 3 + 1] = (c >> 8) & 255; table[i * 3 + 2] = c & 255; });
        const data = packed(numbered(part, colours), bits);
        const blocks = [];
        for (let i = 0; i < data.length; i += 255) blocks.push(Math.min(255, data.length - i), ...data.slice(i, i + 255));

        const place = Buffer.alloc(10);
        place[0] = 0x2c;
        place.writeUInt16LE(left, 1);
        place.writeUInt16LE(top, 3);
        place.writeUInt16LE(w, 5);
        place.writeUInt16LE(h, 7);
        place[9] = 0x80 | (bits - 1);   // it brings its own colours, this many
        this.waiting = { when, bytes: Buffer.concat([place, table, Buffer.from([bits, ...blocks, 0])]) };
    }

    // Write the picture kept back, now that it is known to have stayed until `when`.
    #flush(when) {
        if (!this.waiting) return;
        const stays = Buffer.from([0x21, 0xf9, 4, 0x04, 0, 0, 0, 0]);   // left in place when the next comes
        stays.writeUInt16LE(Math.min(65535, Math.max(2, Math.round((when - this.waiting.when) / 10))), 4);   // in hundredths of a second
        this.write(stays);
        this.write(this.waiting.bytes);
        this.waiting = null;
    }

    // The end, at this moment: the last picture stays until now.
    end(when) {
        this.#flush(when);
        this.write(Buffer.from([0x3b]));
    }
}
