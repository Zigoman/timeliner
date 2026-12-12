import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseCsv, parseCategoryCsv, toCategoryCsv, TEMPLATE_CSV } from '../src/categories/csv';
import { classifyLink } from '../src/audio/links';

test('csv: quotes, BOM, CRLF and semicolons', () => {
    assert.deepEqual(parseCsv('﻿a,"b, ""c""",d\r\ne,f,g\r\n'), [['a', 'b, "c"', 'd'], ['e', 'f', 'g']]);
    assert.deepEqual(parseCsv('a;b;c\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
});

test('category: header skipped, second line, links, bad rows reported', () => {
    const { items, skipped } = parseCategoryCsv([
        'טקסט,שנה,לינק 1,לינק 2,לינק 3',
        'לונדון | חוה אלברשטיין,1989,https://open.spotify.com/track/0123456789abcdefghijkl,https://x.com/a.mp3,',
        'נפילת רומא,476,,,',
        ',,,,',
        'בלי שנה,,,,',
        'לפני הספירה,-776',
    ].join('\n'));
    assert.deepEqual(items, [
        { t: 'לונדון', a: 'חוה אלברשטיין', y: 1989, u: ['https://open.spotify.com/track/0123456789abcdefghijkl', 'https://x.com/a.mp3'] },
        { t: 'נפילת רומא', y: 476 },
        { t: 'לפני הספירה', y: -776 },
    ]);
    assert.deepEqual(skipped, [5]);
});

test('category: writing and reading back gives the same items', () => {
    const items = [{ t: 'a, "b"', a: 'c', y: 2000, u: ['https://p.scdn.co/mp3-preview/1'] }, { t: 'd', y: 1 }];
    assert.deepEqual(parseCategoryCsv(toCategoryCsv(items)).items, items);
    assert.ok(parseCategoryCsv(TEMPLATE_CSV).items.length >= 2);
});

test('every file in /categories reads without bad rows', () => {
    const dir = new URL('../categories/', import.meta.url);
    const files = readdirSync(dir).filter(f => f.endsWith('.csv'));
    assert.ok(files.length >= 4);
    for (const f of files) {
        const { items, skipped } = parseCategoryCsv(readFileSync(new URL(encodeURIComponent(f), dir), 'utf8'));
        assert.ok(items.length > 10, f);
        assert.deepEqual(skipped, [], f);
    }
});

test('links: services are recognised', () => {
    assert.deepEqual(classifyLink('https://open.spotify.com/intl-he/track/7tFiyTwD0nx5a1eklYtX2J?si=abc'), { kind: 'spotify', id: '7tFiyTwD0nx5a1eklYtX2J' });
    assert.deepEqual(classifyLink('spotify:track:7tFiyTwD0nx5a1eklYtX2J'), { kind: 'spotify', id: '7tFiyTwD0nx5a1eklYtX2J' });
    assert.deepEqual(classifyLink('https://music.apple.com/il/album/x/123?i=456'), { kind: 'apple', id: '456', country: 'il' });
    assert.deepEqual(classifyLink('https://music.apple.com/us/song/bohemian-rhapsody/1440806768'), { kind: 'apple', id: '1440806768', country: 'us' });
    assert.deepEqual(classifyLink('https://www.deezer.com/en/track/3135556'), { kind: 'deezer', id: '3135556' });
    assert.equal(classifyLink('https://p.scdn.co/mp3-preview/abc').kind, 'audio');
    assert.equal(classifyLink('https://example.com/song.mp3?x=1').kind, 'audio');
    assert.equal(classifyLink('https://www.youtube.com/watch?v=x').kind, 'unsupported');
    assert.equal(classifyLink('https://open.spotify.com/album/7tFiyTwD0nx5a1eklYtX2J').kind, 'unsupported');
});
