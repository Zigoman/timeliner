import { Item } from './types';

/**
 * Category files are CSV with five columns:
 *   text, year, link 1, link 2, link 3
 * The text may hold a second line after "|" (for a song: "title | artist").
 * Links are tried in order until one plays: Spotify, Apple Music, Deezer or a direct audio file.
 * A first row whose year is not a number (a header) is skipped, as are empty rows.
 */
export const CSV_HEADER = ['טקסט', 'שנה', 'לינק 1', 'לינק 2', 'לינק 3'];

/** Splits CSV text into rows of cells (RFC 4180 quoting). Handles a BOM, CRLF and ; or tab separators. */
export function parseCsv(text: string): string[][] {
    text = text.replace(/^﻿/, '');
    const firstLine = text.split(/\r?\n/, 1)[0] || '';
    const count = (ch: string) => firstLine.split(ch).length - 1;
    const sep = [',', ';', '\t'].reduce((best, ch) => (count(ch) > count(best) ? ch : best), ',');
    const rows: string[][] = [];
    let row: string[] = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
            } else cell += ch;
        } else if (ch === '"' && cell.trim() === '') { cell = ''; quoted = true; }
        else if (ch === sep) { row.push(cell); cell = ''; }
        else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
}

export type ParsedCategory = { items: Item[]; skipped: number[] };

/** Reads a category file. `skipped` lists the (1-based) line numbers of rows that could not be used. */
export function parseCategoryCsv(text: string): ParsedCategory {
    const items: Item[] = [];
    const skipped: number[] = [];
    parseCsv(text).forEach((cells, i) => {
        const [rawText = '', rawYear = '', ...rawLinks] = cells.map(c => c.trim());
        if (!rawText && !rawYear && rawLinks.every(l => !l)) return;   // empty row
        const year = /^-?\d{1,4}$/.test(rawYear) ? Number(rawYear) : NaN;
        if (!rawText || Number.isNaN(year)) {
            if (i > 0) skipped.push(i + 1);   // the first row may be a header
            return;
        }
        const bar = rawText.indexOf('|');
        const t = (bar >= 0 ? rawText.slice(0, bar) : rawText).trim();
        const a = bar >= 0 ? rawText.slice(bar + 1).trim() : '';
        const links = rawLinks.filter(l => /^https?:\/\//i.test(l)).slice(0, 3);
        items.push({ t, ...(a ? { a } : {}), y: year, ...(links.length ? { u: links } : {}) });
    });
    return { items, skipped };
}

const cell = (s: string) => (/[",\n\r]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s);

/** Writes items back in the same five-column format (with a BOM, so Excel reads Hebrew correctly). */
export function toCategoryCsv(items: Item[]): string {
    const rows = [CSV_HEADER.join(',')];
    for (const it of items) {
        const links = (it.u || []).slice(0, 3);
        while (links.length < 3) links.push('');
        rows.push([cell(it.a ? `${it.t} | ${it.a}` : it.t), String(it.y), ...links.map(cell)].join(','));
    }
    return '﻿' + rows.join('\r\n') + '\r\n';
}

export const TEMPLATE_CSV = '﻿' + [
    CSV_HEADER.join(','),
    'הנחיתה על הירח | אפולו 11,1969,,,',
    'לונדון | חוה אלברשטיין,1989,https://p.scdn.co/mp3-preview/6cdd22e8bb4538c9a9f43d8829bc353d2d75d787,,',
].join('\r\n') + '\r\n';
