import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylistLink, yearOf } from '../src/importer/links';
import { chooseYear, normalize, sameSong } from '../src/importer/enrich';

test('parses Spotify playlist links', () => {
    assert.deepEqual(parsePlaylistLink('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), { service: 'spotify', id: '37i9dQZF1DXcBWIGoYBM5M' });
    assert.deepEqual(parsePlaylistLink('https://open.spotify.com/intl-he/playlist/5abcDEF123'), { service: 'spotify', id: '5abcDEF123' });
    assert.deepEqual(parsePlaylistLink('spotify:playlist:5abcDEF123'), { service: 'spotify', id: '5abcDEF123' });
});

test('parses Apple Music playlist links', () => {
    assert.deepEqual(parsePlaylistLink('https://music.apple.com/il/playlist/israeli-hits/pl.u-abc123'), { service: 'apple', storefront: 'il', id: 'pl.u-abc123' });
    assert.deepEqual(parsePlaylistLink('https://music.apple.com/us/playlist/pl.f4d106fed2bd41149aaacabb233eb5eb'), { service: 'apple', storefront: 'us', id: 'pl.f4d106fed2bd41149aaacabb233eb5eb' });
});

test('rejects other links', () => {
    for (const s of ['', 'hello', 'https://open.spotify.com/track/abc', 'https://music.apple.com/il/album/x/123', 'https://example.com/playlist/abc']) {
        assert.equal(parsePlaylistLink(s), null, s);
    }
});

test('yearOf reads the year from release dates of any precision', () => {
    assert.equal(yearOf('1979-05-01'), 1979);
    assert.equal(yearOf('1985'), 1985);
    assert.equal(yearOf(''), undefined);
    assert.equal(yearOf(undefined), undefined);
});

test('the original year is the earliest one', () => {
    assert.equal(chooseYear(2005, 1979), 1979);
    assert.equal(chooseYear(1979, 1981), 1979);
    assert.equal(chooseYear(undefined, 1990), 1990);
    assert.equal(chooseYear(2001, undefined), 2001);
    assert.equal(chooseYear(), undefined);
});

test('song matching ignores remaster suffixes, brackets and artist order', () => {
    assert.equal(normalize('Hallelujah - Remastered 2011'), 'hallelujah');
    assert.ok(sameSong('Bohemian Rhapsody - Remastered 2011', 'Queen', 'Bohemian Rhapsody', 'Queen'));
    assert.ok(sameSong('יום שישי', 'Hadag Nahash, Izhak Klepter', 'יום שישי (Live)', 'הדג נחש & Hadag Nahash'));
    assert.ok(!sameSong('Yesterday', 'The Beatles', 'Tomorrow', 'The Beatles'));
    assert.ok(!sameSong('Hello', 'Adele', 'Hello', 'Lionel Richie'));
});
