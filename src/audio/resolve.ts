import { classifyLink } from './links';
import { jsonp, itunesPreview } from '../importer/enrich';
import { getToken } from '../importer/spotify';

const cache = new Map<string, Promise<string | undefined>>();

async function lookup(raw: string): Promise<string | undefined> {
    const l = classifyLink(raw);
    switch (l.kind) {
        case 'audio': return l.url;
        case 'apple': {
            const d = await jsonp(`https://itunes.apple.com/lookup?id=${l.id}&country=${l.country}`);
            return d?.results?.find((r: any) => r.previewUrl)?.previewUrl;
        }
        case 'deezer': {
            const d = await jsonp(`https://api.deezer.com/track/${l.id}?output=jsonp`);
            return d?.preview || undefined;
        }
        case 'spotify': {
            // Spotify only answers signed-in users, and gives no previews to new apps: usually the next link is used
            const token = getToken();
            if (!token) return undefined;
            const res = await fetch(`https://api.spotify.com/v1/tracks/${l.id}`, { headers: { Authorization: 'Bearer ' + token } });
            return res.ok ? (await res.json()).preview_url || undefined : undefined;
        }
        default: return undefined;
    }
}

/** The playable audio url for one link of a card, or undefined when that service gives none. */
export function resolveLink(raw: string): Promise<string | undefined> {
    let p = cache.get(raw);
    if (!p) {
        p = lookup(raw).catch(() => undefined);
        cache.set(raw, p);
        // Deezer preview urls expire after a while: don't keep them for long
        if (classifyLink(raw).kind === 'deezer') setTimeout(() => cache.delete(raw), 30 * 60 * 1000);
        p.then(v => { if (!v) cache.delete(raw); });
    }
    return p;
}

/** Last resort for a song whose links gave nothing: find a preview by its title and artist. */
export function searchPreview(title: string, artist: string): Promise<string | undefined> {
    return itunesPreview({ title, artist }, 'il').catch(() => undefined);
}
