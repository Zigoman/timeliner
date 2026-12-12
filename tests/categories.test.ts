import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY } from '../src/categories/history';
import { SPORTS } from '../src/categories/sports';
import { ISRAEL } from '../src/categories/israel';

const packs = { HISTORY, SPORTS, ISRAEL };

for (const [name, items] of Object.entries(packs)) {
    test(`${name}: every item has a title and a sane whole year`, () => {
        assert.ok(items.length >= 40);
        for (const it of items) {
            assert.ok(it.t.trim().length > 0, 'empty title');
            assert.ok(Number.isInteger(it.y) && it.y > 0 && it.y <= new Date().getFullYear(), `${it.t}: ${it.y}`);
            assert.equal(it.u, undefined, `${it.t}: text categories carry no audio`);
        }
    });
    test(`${name}: no duplicate titles`, () => {
        const seen = new Set<string>();
        for (const it of items) { assert.ok(!seen.has(it.t), `duplicate: ${it.t}`); seen.add(it.t); }
    });
}
