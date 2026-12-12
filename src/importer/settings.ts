const KEY = 'timeliner.settings';

export type Settings = { spotifyClientId: string; appleToken: string };

/** Keys typed into the import dialog win over the build-time defaults from .env. */
export function getSettings(): Settings {
    let saved: Partial<Settings> = {};
    try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* ignore */ }
    return {
        spotifyClientId: saved.spotifyClientId || import.meta.env.VITE_SPOTIFY_CLIENT_ID || '',
        appleToken: saved.appleToken || import.meta.env.VITE_APPLE_DEVELOPER_TOKEN || '',
    };
}

export function saveSettings(s: Settings) {
    localStorage.setItem(KEY, JSON.stringify({ spotifyClientId: s.spotifyClientId.trim(), appleToken: s.appleToken.trim() }));
}
