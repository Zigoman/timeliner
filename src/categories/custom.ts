import { Category } from './types';

const KEY = 'timeliner.customCategories';

/** A category the user imported from a playlist; stored on this device only. */
export type CustomCategory = Category & { custom: true; source: 'spotify' | 'apple' };

export function loadCustom(): CustomCategory[] {
    try {
        const data = JSON.parse(localStorage.getItem(KEY) || '[]');
        return Array.isArray(data) ? data.filter(c => c && c.id && Array.isArray(c.items)) : [];
    } catch { return []; }
}

export function saveCustom(list: CustomCategory[]) {
    localStorage.setItem(KEY, JSON.stringify(list));
}
