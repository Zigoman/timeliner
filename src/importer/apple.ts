import { RawTrack } from './types';
import { yearOf } from './links';

// Apple Music API with a developer token (a signed JWT, valid up to 6 months).
// Create it with an "origin" claim so it only works from your site.
const ROOT = 'https://api.music.apple.com';

async function api(token: string, path: string): Promise<any> {
    const res = await fetch(ROOT + path, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401 || res.status === 403) throw new Error('אסימון Apple Music לא תקין או שפג תוקפו');
    if (res.status === 404) throw new Error('Apple Music לא מצא את הפלייליסט. פלייליסט אישי צריך להיות משותף (Share) כדי שאפשר יהיה לקרוא אותו.');
    if (res.status === 429) throw new Error('Apple Music מגביל כרגע את קצב הבקשות, נסו שוב בעוד דקה');
    if (!res.ok) throw new Error('שגיאה מ-Apple Music (' + res.status + ')');
    return res.json();
}

function toTrack(s: any): RawTrack | null {
    const a = s?.attributes;
    if (!a?.name || (s.type && s.type !== 'songs')) return null;
    return {
        title: a.name,
        artist: a.artistName || '',
        albumYear: yearOf(a.releaseDate),
        isrc: a.isrc,
        preview: a.previews?.[0]?.url,
    };
}

export async function applePlaylist(token: string, storefront: string, id: string, onPage?: (loaded: number) => void): Promise<{ name: string; tracks: RawTrack[] }> {
    const sf = encodeURIComponent(storefront), pid = encodeURIComponent(id);
    const first = await api(token, `/v1/catalog/${sf}/playlists/${pid}?include=tracks`);
    const pl = first.data?.[0];
    const tracks: RawTrack[] = [];
    let rel = pl?.relationships?.tracks;
    for (;;) {
        for (const s of rel?.data || []) { const t = toTrack(s); if (t) tracks.push(t); }
        onPage?.(tracks.length);
        if (!rel?.next) break;
        rel = await api(token, rel.next);
    }
    return { name: pl?.attributes?.name || 'פלייליסט מ-Apple Music', tracks };
}

/** Find a preview for a track by its ISRC (used to fill in tracks imported from Spotify). */
export async function applePreviewByIsrc(token: string, storefront: string, isrc: string): Promise<string | undefined> {
    const r = await api(token, `/v1/catalog/${encodeURIComponent(storefront)}/songs?filter[isrc]=${encodeURIComponent(isrc)}`);
    for (const s of r.data || []) { const u = s?.attributes?.previews?.[0]?.url; if (u) return u; }
    return undefined;
}
