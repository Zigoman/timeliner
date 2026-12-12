import { Category } from './types';
import { SONGS } from './songs';
import { HISTORY } from './history';
import { SPORTS } from './sports';
import { ISRAEL } from './israel';

export * from './types';

// To add a category: create a file exporting an Item[] and list it here.
export const CATEGORIES: Category[] = [
    { id: 'music', name: 'מוזיקה ישראלית', icon: '🎵', items: SONGS },
    { id: 'history', name: 'היסטוריה והמצאות', icon: '💡', items: HISTORY },
    { id: 'sports', name: 'ספורט', icon: '🏆', items: SPORTS },
    { id: 'israel', name: 'תולדות ישראל', icon: '🇮🇱', items: ISRAEL },
];
