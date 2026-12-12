import { RawTrack } from './types';
import { yearOf } from './links';

// Browser-only Spotify access: Authorization Code with PKCE needs no client secret.
// Since February 2026 a Development Mode app can read only playlists the signed-in
// user owns or collaborates on, and only users added to the app in the Spotify dashboard.

const AUTH_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'playlist-read-private playlist-read-collaborative';
const K = { verifier: 'timeliner.sp.verifier', state: 'timeliner.sp.state', pending: 'timeliner.sp.pending', token: 'timeliner.sp.token' };

export class SpotifyAuthError extends Error {}

/** The page itself, without query or hash: register exactly this in the Spotify dashboard. */
export const redirectUri = () => window.location.origin + window.location.pathname;

function b64url(bytes: Uint8Array) {
    let s = '';
    bytes.forEach(b => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const randomString = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

export async function startLogin(clientId: string, pendingLink = '') {
    const verifier = randomString(64);
    const state = randomString(16);
    const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
    sessionStorage.setItem(K.verifier, verifier);
    sessionStorage.setItem(K.state, state);
    sessionStorage.setItem(K.pending, pendingLink);
    const q = new URLSearchParams({
        client_id: clientId, response_type: 'code', redirect_uri: redirectUri(),
        code_challenge_method: 'S256', code_challenge: challenge, state, scope: SCOPES,
    });
    window.location.assign(`${AUTH_URL}?${q}`);
}

/** True when the page was opened by Spotify's redirect after login. */
export function isLoginCallback() {
    const q = new URLSearchParams(window.location.search);
    return !!(q.get('code') || q.get('error')) && !!q.get('state') && !!sessionStorage.getItem(K.state);
}

/** Exchange the code for a token. Returns the playlist link pasted before login, if any. */
export async function finishLogin(clientId: string): Promise<string> {
    const q = new URLSearchParams(window.location.search);
    const code = q.get('code'), state = q.get('state'), error = q.get('error');
    const verifier = sessionStorage.getItem(K.verifier);
    const expected = sessionStorage.getItem(K.state);
    const pending = sessionStorage.getItem(K.pending) || '';
    [K.verifier, K.state, K.pending].forEach(k => sessionStorage.removeItem(k));
    // drop ?code=...&state=... from the address bar
    window.history.replaceState(null, '', redirectUri() + window.location.hash);
    if (error) throw new SpotifyAuthError(error === 'access_denied' ? 'ההתחברות ל-Spotify בוטלה' : 'Spotify: ' + error);
    if (!code || !verifier || state !== expected) throw new SpotifyAuthError('ההתחברות ל-Spotify נכשלה, נסו שוב');
    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), client_id: clientId, code_verifier: verifier }),
    });
    if (!res.ok) throw new SpotifyAuthError('Spotify לא אישר את ההתחברות (' + res.status + ')');
    const t = await res.json();
    sessionStorage.setItem(K.token, JSON.stringify({ access: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 }));
    return pending;
}

export function getToken(): string | null {
    try {
        const t = JSON.parse(sessionStorage.getItem(K.token) || 'null');
        if (t && t.exp > Date.now()) return t.access;
    } catch { /* ignore */ }
    return null;
}

export function logout() { sessionStorage.removeItem(K.token); }

async function api(pathOrUrl: string): Promise<any> {
    const token = getToken();
    if (!token) throw new SpotifyAuthError('צריך להתחבר ל-Spotify');
    const res = await fetch(pathOrUrl.startsWith('http') ? pathOrUrl : API + pathOrUrl, { headers: { Authorization: 'Bearer ' + token } });
    if (res.status === 401) { logout(); throw new SpotifyAuthError('פג תוקף ההתחברות ל-Spotify, התחברו שוב'); }
    if (res.status === 403 || res.status === 404) {
        throw new Error('Spotify לא מאפשר לקרוא את הפלייליסט הזה. אפשר לייבא רק פלייליסטים שיצרתם או שאתם שותפים בהם, ורק אם המשתמש שלכם נוסף לאפליקציה בלוח הבקרה של Spotify.');
    }
    if (res.status === 429) throw new Error('Spotify מגביל כרגע את קצב הבקשות, נסו שוב בעוד דקה');
    if (!res.ok) throw new Error('שגיאה מ-Spotify (' + res.status + ')');
    return res.json();
}

export type SpotifyPlaylist = { id: string; name: string; count?: number };

export async function myPlaylists(): Promise<SpotifyPlaylist[]> {
    const out: SpotifyPlaylist[] = [];
    let next: string | null = '/me/playlists?limit=50';
    while (next && out.length < 300) {
        const page: any = await api(next);
        for (const p of page.items || []) {
            if (p) out.push({ id: p.id, name: p.name, count: p.items?.total ?? p.tracks?.total });
        }
        next = page.next;
    }
    return out;
}

export async function spotifyPlaylist(id: string, onPage?: (loaded: number, total: number) => void): Promise<{ name: string; tracks: RawTrack[] }> {
    const meta = await api(`/playlists/${id}?fields=name`);
    const tracks: RawTrack[] = [];
    let next: string | null = `/playlists/${id}/items?limit=50`;
    while (next) {
        const page: any = await api(next);
        for (const entry of page.items || []) {
            // the February 2026 API wraps each entry in `item`; older responses used `track`
            const t = entry?.item ?? entry?.track;
            if (!t || t.type !== 'track' || t.is_local || !t.name) continue;
            tracks.push({
                title: t.name,
                artist: (t.artists || []).map((a: any) => a.name).filter(Boolean).join(', '),
                albumYear: yearOf(t.album?.release_date),
                isrc: t.external_ids?.isrc,
                preview: t.preview_url || undefined,
            });
        }
        onPage?.(tracks.length, page.total ?? tracks.length);
        next = page.next;
    }
    return { name: meta.name || 'פלייליסט מ-Spotify', tracks };
}
