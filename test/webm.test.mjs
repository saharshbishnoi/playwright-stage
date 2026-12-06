// Room for a video's length is made at the top of the file, and nothing else is disturbed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lengthBytes, roomForLength } from '../src/webm.mjs';

// The top of a video as a browser's recorder writes it: a header, then a segment of
// unknown size holding Info (the unit of time and who wrote it) and whatever follows.
const header = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x82, 0x81, 0x77]);
const segment = Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
const scale = Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]);   // 1,000,000: a thousandth of a second
const writer = Buffer.from([0x4d, 0x80, 0x86, ...Buffer.from('Chrome')]);
const info = (inside) => Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | inside.length]), inside]);
const rest = Buffer.from([0x16, 0x54, 0xae, 0x6b, 0x82, 0xaa, 0xbb, 0x1f, 0x43, 0xb6, 0x75, 0x81, 0xcc]);

test('room for the length is added to Info, whose size grows by as much', () => {
    const top = Buffer.concat([header, segment, info(Buffer.concat([scale, writer])), rest]);
    const made = roomForLength(top);
    assert.equal(made.bytes.length, top.length + 11);
    assert.equal(made.scale, 1e6);
    const infoAt = header.length + segment.length;
    assert.equal(made.bytes[infoAt + 4], 0x80 | (scale.length + writer.length + 11), 'Info says its new size');
    assert.deepEqual([...made.bytes.subarray(made.at - 3, made.at)], [0x44, 0x89, 0x88], 'the length is named just before its place');
    assert.deepEqual(made.bytes.subarray(made.at + 8), rest, 'what follows Info is as it was');
    assert.deepEqual(made.bytes.subarray(0, infoAt + 4), top.subarray(0, infoAt + 4), 'and so is what comes before');

    // Five and a half seconds, in a file that counts in thousandths of a second.
    assert.equal(lengthBytes(5500, made.scale).readDoubleBE(), 5500);
    assert.equal(lengthBytes(5500, 1e9).readDoubleBE(), 5.5);
});

test('a top that already says its length, or is not understood, is left as it was', () => {
    const said = Buffer.concat([header, segment, info(Buffer.concat([scale, Buffer.from([0x44, 0x89, 0x84, 0, 0, 0, 0])])), rest]);
    assert.deepEqual(roomForLength(said), { bytes: said, at: -1, scale: 1e6 });
    for (const odd of [Buffer.alloc(0), Buffer.from('not a video at all'), header, Buffer.concat([header, segment]), Buffer.concat([header, segment, rest])]) {
        const made = roomForLength(odd);
        assert.equal(made.bytes, odd);
        assert.equal(made.at, -1);
    }
});
