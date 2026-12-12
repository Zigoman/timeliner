import { PlaylistLink } from './types';

/** Recognise a pasted Spotify or Apple Music playlist link. */
export function parsePlaylistLink(input: string): PlaylistLink | null {
    const s = input.trim();
    const uri = /^spotify:playlist:([A-Za-z0-9]+)$/.exec(s);
    if (uri) return { service: 'spotify', id: uri[1] };
    let url: URL;
    try { url = new URL(s); } catch { return null; }
    const host = url.hostname.replace(/^www\./, '');
    const parts = url.pathname.split('/').filter(Boolean);
    if (host === 'open.spotify.com') {
        // /playlist/{id} or /intl-he/playlist/{id}
        const i = parts.indexOf('playlist');
        if (i >= 0 && /^[A-Za-z0-9]+$/.test(parts[i + 1] || '')) return { service: 'spotify', id: parts[i + 1] };
        return null;
    }
    if (host === 'music.apple.com' || host === 'embed.music.apple.com') {
        // /{storefront}/playlist/{slug}/{id} or /{storefront}/playlist/{id}
        const i = parts.indexOf('playlist');
        const id = parts.slice(i + 1).find(p => p.startsWith('pl.'));
        if (i >= 1 && id) return { service: 'apple', storefront: parts[0].toLowerCase(), id };
        return null;
    }
    return null;
}

export function yearOf(date: string | undefined | null): number | undefined {
    const m = /^(\d{4})/.exec(date || '');
    const y = m ? Number(m[1]) : NaN;
    return y >= 1000 && y <= new Date().getFullYear() + 1 ? y : undefined;
}
