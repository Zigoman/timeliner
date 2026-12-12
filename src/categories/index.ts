import { Category } from './types';
import { SONGS } from '../songs';
import { HISTORY } from './history';
import { SPORTS } from './sports';
import { ISRAEL } from './israel';

export * from './types';

/** True while the music category holds only the built-in synthetic test tones. */
export const isDemoMusic = () => !!SONGS[0]?.u.startsWith('demo:');

// To add a category: create a file exporting an Item[] and list it here.
export const CATEGORIES: Category[] = [
    // a getter, because loadLocalCatalog() may replace SONGS after this module loads
    { id: 'music', name: 'מוזיקה', icon: '🎵', get items() { return SONGS; } },
    { id: 'history', name: 'היסטוריה והמצאות', icon: '💡', items: HISTORY },
    { id: 'sports', name: 'ספורט', icon: '🏆', items: SPORTS },
    { id: 'israel', name: 'תולדות ישראל', icon: '🇮🇱', items: ISRAEL },
];
