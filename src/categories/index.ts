import { Category } from './types';
import { parseCategoryCsv } from './csv';

export * from './types';

/**
 * Every .csv file in the /categories folder is a category; its file name is the category's name.
 * Files whose name starts with "_" are left out (drafts, templates).
 */
const files = import.meta.glob('/categories/*.csv', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export const CATEGORIES: Category[] = Object.entries(files)
    .map(([path, text]) => {
        const name = decodeURIComponent(path.split('/').pop()!.replace(/\.csv$/i, '')).normalize('NFC');
        const { items, skipped } = parseCategoryCsv(text);
        if (skipped.length) console.warn(`categories/${name}.csv: skipped rows ${skipped.join(', ')}`);
        const audio = items.some(it => it.u);
        return { id: 'file:' + name, name, icon: audio ? '🎵' : '🗂️', origin: 'file' as const, items };
    })
    .filter(c => !c.name.startsWith('_') && c.items.length)
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
