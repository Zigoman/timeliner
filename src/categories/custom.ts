import { Category, Item } from './types';

const KEY = 'timeliner.customCategories';

/** A category made on this device (an imported playlist or an uploaded CSV file); stored in localStorage. */
export type CustomCategory = Category & { origin: 'device'; source: 'spotify' | 'apple' | 'csv' };

export function loadCustom(): CustomCategory[] {
    try {
        const data = JSON.parse(localStorage.getItem(KEY) || '[]');
        if (!Array.isArray(data)) return [];
        return data
            .filter(c => c && c.id && Array.isArray(c.items))
            .map(c => ({
                ...c,
                origin: 'device',
                // earlier versions stored a single preview url
                items: c.items.map((it: Item & { u?: string | string[] }) =>
                    typeof it.u === 'string' ? { ...it, u: [it.u] } : it),
            }));
    } catch { return []; }
}

export function saveCustom(list: CustomCategory[]) {
    localStorage.setItem(KEY, JSON.stringify(list));
}
