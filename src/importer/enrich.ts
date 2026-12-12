import { ImportedTrack, Progress, RawTrack } from './types';
import { yearOf } from './links';
import { applePreviewByIsrc } from './apple';

/** Runs tasks one at a time with a minimum gap, to stay within a service's rate limit. */
class Throttle {
    private last = 0;
    private chain: Promise<unknown> = Promise.resolve();
    constructor(private gapMs: number) {}
    run<T>(task: () => Promise<T>): Promise<T> {
        const p = this.chain.then(async () => {
            const wait = this.last + this.gapMs - Date.now();
            if (wait > 0) await new Promise(r => setTimeout(r, wait));
            this.last = Date.now();
            return task();
        });
        this.chain = p.catch(() => undefined);
        return p;
    }
}
// MusicBrainz allows about 1 request a second; the iTunes Search API about 20 a minute.
const mbThrottle = new Throttle(1100);
const itunesThrottle = new Throttle(3100);

/** Lowercase, drop bracketed parts and "- Remastered ..." style suffixes, keep letters and digits. */
export function normalize(s: string): string {
    return s.toLowerCase()
        .replace(/[([{].*?[)\]}]/g, ' ')
        .replace(/\s[-–]\s.*(remaster|live|version|mix|edit|mono|stereo|רמאסטר|הופעה|גרסה).*$/i, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

export function sameSong(aTitle: string, aArtist: string, bTitle: string, bArtist: string): boolean {
    const t1 = normalize(aTitle), t2 = normalize(bTitle);
    if (!t1 || !t2 || !(t1.includes(t2) || t2.includes(t1))) return false;
    const a1 = normalize(aArtist), a2 = normalize(bArtist);
    if (!a1 || !a2) return true;
    // artists may be listed in a different language or order: one shared word is enough
    const w2 = new Set(a2.split(' '));
    return a1.includes(a2) || a2.includes(a1) || a1.split(' ').some(w => w.length > 1 && w2.has(w));
}

/** The original release is the earliest one: compilations and remasters only come later. */
export function chooseYear(albumYear?: number, mbYear?: number): number | undefined {
    if (albumYear && mbYear) return Math.min(albumYear, mbYear);
    return albumYear ?? mbYear;
}

// ---------- iTunes Search (no key; JSONP, since it does not promise CORS) ----------
let jsonpSeq = 0;
export function jsonp(url: string, timeoutMs = 10000): Promise<any> {
    return new Promise((resolve, reject) => {
        const cb = `__timelinerJsonp${++jsonpSeq}`;
        const script = document.createElement('script');
        const done = () => { clearTimeout(timer); delete (window as any)[cb]; script.remove(); };
        const timer = setTimeout(() => { done(); reject(new Error('timeout')); }, timeoutMs);
        (window as any)[cb] = (data: any) => { done(); resolve(data); };
        script.onerror = () => { done(); reject(new Error('jsonp failed')); };
        script.src = `${url}${url.includes('?') ? '&' : '?'}callback=${cb}`;
        document.head.appendChild(script);
    });
}

export async function itunesPreview(t: Pick<RawTrack, "title" | "artist">, country: string): Promise<string | undefined> {
    const term = encodeURIComponent(`${t.artist} ${t.title}`.slice(0, 120));
    const data = await itunesThrottle.run(() => jsonp(`https://itunes.apple.com/search?term=${term}&entity=song&limit=10&country=${encodeURIComponent(country)}`));
    for (const r of data?.results || []) {
        if (r.previewUrl && sameSong(t.title, t.artist, r.trackName || '', r.artistName || '')) return r.previewUrl;
    }
    return undefined;
}

// ---------- MusicBrainz ----------
async function musicBrainzYear(t: RawTrack): Promise<number | undefined> {
    const q = t.isrc
        ? `isrc:${t.isrc}`
        : `recording:"${t.title.replace(/"/g, '')}" AND artist:"${t.artist.split(',')[0].replace(/"/g, '')}"`;
    const res = await mbThrottle.run(() => fetch(`https://musicbrainz.org/ws/2/recording?fmt=json&limit=25&query=${encodeURIComponent(q)}`));
    if (!res.ok) return undefined;
    const data = await res.json();
    let best: number | undefined;
    for (const r of data.recordings || []) {
        // an ISRC match is exact; a name search must be a confident match by title and artist
        if (!t.isrc) {
            const artist = (r['artist-credit'] || []).map((c: any) => c.name).join(' ');
            if ((r.score ?? 0) < 90 || !sameSong(t.title, t.artist, r.title || '', artist)) continue;
        }
        const y = yearOf(r['first-release-date']);
        if (y && (!best || y < best)) best = y;
    }
    return best;
}

export type EnrichOptions = { appleToken?: string; storefront: string };

/** Look up the original year of every track, and a preview where the source had none. */
export async function enrich(tracks: RawTrack[], opts: EnrichOptions, onProgress: (p: Progress) => void): Promise<ImportedTrack[]> {
    const total = tracks.length;
    let done = 0;
    onProgress({ stage: 'מחפשים שנות הוצאה וקטעי שמע', done, total });
    const out = await Promise.all(tracks.map(async (t): Promise<ImportedTrack> => {
        const [mbYear, preview] = await Promise.all([
            musicBrainzYear(t).catch(() => undefined),
            t.preview ? Promise.resolve(t.preview) : findPreview(t, opts).catch(() => undefined),
        ]);
        onProgress({ stage: 'מחפשים שנות הוצאה וקטעי שמע', done: ++done, total });
        const year = chooseYear(t.albumYear, mbYear);
        return { ...t, preview, mbYear, year, include: !!(year && preview) };
    }));
    return out;
}

async function findPreview(t: RawTrack, opts: EnrichOptions): Promise<string | undefined> {
    if (opts.appleToken && t.isrc) {
        const u = await applePreviewByIsrc(opts.appleToken, opts.storefront, t.isrc).catch(() => undefined);
        if (u) return u;
    }
    return itunesPreview(t, opts.storefront);
}
