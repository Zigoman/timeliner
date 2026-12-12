/** What a link in a category file points to. */
export type Link =
    | { kind: 'audio'; url: string }
    | { kind: 'spotify'; id: string }
    | { kind: 'apple'; id: string; country: string }
    | { kind: 'deezer'; id: string }
    | { kind: 'unsupported'; url: string };

const AUDIO_HOSTS = /(^|\.)(p\.scdn\.co|audio-ssl\.itunes\.apple\.com|mzstatic\.com|dzcdn\.net)$/i;
const AUDIO_EXT = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i;

export function classifyLink(raw: string): Link {
    const s = raw.trim();
    let m = /^spotify:track:([A-Za-z0-9]{22})$/.exec(s);
    if (m) return { kind: 'spotify', id: m[1] };
    let u: URL;
    try { u = new URL(s); } catch { return { kind: 'unsupported', url: s }; }
    const host = u.hostname.toLowerCase();
    if (host === 'open.spotify.com' || host === 'play.spotify.com') {
        m = /\/track\/([A-Za-z0-9]{22})/.exec(u.pathname);
        return m ? { kind: 'spotify', id: m[1] } : { kind: 'unsupported', url: s };
    }
    if (host === 'music.apple.com' || host === 'itunes.apple.com' || host === 'geo.music.apple.com') {
        const country = /^\/([a-z]{2})\//i.exec(u.pathname)?.[1].toLowerCase() || 'us';
        const id = u.searchParams.get('i') || /\/song\/(?:[^/]+\/)?(\d+)$/.exec(u.pathname)?.[1];
        return id && /^\d+$/.test(id) ? { kind: 'apple', id, country } : { kind: 'unsupported', url: s };
    }
    if (host === 'deezer.com' || host.endsWith('.deezer.com')) {
        m = /\/track\/(\d+)/.exec(u.pathname);
        return m ? { kind: 'deezer', id: m[1] } : { kind: 'unsupported', url: s };
    }
    if (AUDIO_HOSTS.test(host) || AUDIO_EXT.test(u.pathname)) return { kind: 'audio', url: s };
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return { kind: 'unsupported', url: s };
    // an unknown host may still serve audio: let the player try it
    return { kind: 'audio', url: s };
}
