// A video made as it is recorded does not say how long it is: the browser writes the top
// of the file before it knows. Players then cannot show its length, or skip about in it,
// until they have read it through. So room for the length is made at the top as the video
// begins to be written, and the length is filled in when it ends.
//
// A WebM file is a row of parts, each one a name, a size and what it holds. The length
// belongs in the part called Info, which the browser writes near the top.
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const SCALE = 0x2ad7b1;      // how many billionths of a second one unit of time is
const DURATION = 0x4489;

// A number as the file writes one: its first byte says, by where its first 1 is, how many
// bytes it takes. A part's name keeps that mark; a size has it taken off.
function number(bytes, at, keepMark) {
    let width = 1;
    while (width <= 8 && !(bytes[at] & (0x80 >> (width - 1)))) width++;
    if (width > 8 || at + width > bytes.length) return null;
    let value = keepMark ? bytes[at] : bytes[at] & (0xff >> width);
    for (let i = 1; i < width; i++) value = value * 256 + bytes[at + i];
    return { value, width };
}

// The parts found from `at` up to `end`: { name, at, holds, size } each, where `holds` is
// where what it holds begins.
function parts(bytes, at, end) {
    const found = [];
    while (at < end) {
        const name = number(bytes, at, true);
        const size = name && number(bytes, at + name.width, false);
        if (!size) break;
        const holds = at + name.width + size.width;
        found.push({ name: name.value, at, holds, size: size.value, sizeAt: at + name.width, sizeWidth: size.width });
        at = holds + size.value;
    }
    return found;
}

// Make room for the length in the top of a video. `top` is the first piece of the file.
// Gives back the piece to write in its place and, in `at`, where in the file the length is
// to be written when it is known (see lengthBytes). If the piece is not understood it is
// given back as it was, with no place for a length: the video still plays.
export function roomForLength(top) {
    const unchanged = { bytes: top, at: -1, scale: 1e6 };
    const head = parts(top, 0, top.length)[0];
    const segment = head && number(top, head.holds + head.size, true);
    const segmentSize = segment && segment.value === SEGMENT && number(top, head.holds + head.size + segment.width, false);
    if (!segmentSize) return unchanged;
    // The segment is everything that follows, so its parts are looked for to the end of the piece.
    const info = parts(top, head.holds + head.size + segment.width + segmentSize.width, top.length).find((part) => part.name === INFO);
    if (!info || info.holds + info.size > top.length) return unchanged;
    const inside = parts(top, info.holds, info.holds + info.size);
    const scale = inside.find((part) => part.name === SCALE);
    const unit = scale ? [...top.subarray(scale.holds, scale.holds + scale.size)].reduce((sum, byte) => sum * 256 + byte, 0) : 1e6;
    if (inside.some((part) => part.name === DURATION)) return unchanged;   // it says already

    // The length is added to the end of Info, and Info's size made larger by as much.
    const added = Buffer.from([0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0]);   // the name, eight bytes to come, and the eight
    const larger = info.size + added.length;
    if (larger >= 2 ** (7 * info.sizeWidth) - 1) return unchanged;   // would not fit in the bytes its size has
    const size = Buffer.alloc(info.sizeWidth);
    for (let i = info.sizeWidth - 1, left = larger; i >= 0; i--, left = Math.floor(left / 256)) size[i] = left % 256;
    size[0] |= 0x80 >> (info.sizeWidth - 1);
    const end = info.holds + info.size;
    return {
        bytes: Buffer.concat([top.subarray(0, info.sizeAt), size, top.subarray(info.holds, end), added, top.subarray(end)]),
        at: end + 3,
        scale: unit || 1e6,
    };
}

// The eight bytes that say a video is `ms` thousandths of a second long, for a file whose
// unit of time is `scale` billionths of a second.
export function lengthBytes(ms, scale = 1e6) {
    const bytes = Buffer.alloc(8);
    bytes.writeDoubleBE(Math.max(0, ms) * 1e6 / scale);
    return bytes;
}
