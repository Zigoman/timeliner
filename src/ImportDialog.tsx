import React, { useEffect, useRef, useState } from 'react';
import { CustomCategory } from './categories/custom';
import { parsePlaylistLink } from './importer/links';
import { getSettings, saveSettings, Settings } from './importer/settings';
import * as spotify from './importer/spotify';
import { applePlaylist } from './importer/apple';
import { enrich } from './importer/enrich';
import { ImportedTrack, Progress, RawTrack } from './importer/types';

type Step = 'link' | 'settings' | 'loading' | 'review';

type Props = { onClose: () => void; onSave: (cat: CustomCategory) => void };

export function ImportDialog({ onClose, onSave }: Props) {
    const [settings, setSettings] = useState<Settings>(getSettings);
    const [step, setStep] = useState<Step>('link');
    const [link, setLink] = useState('');
    const [error, setError] = useState('');
    const [progress, setProgress] = useState<Progress | null>(null);
    const [spToken, setSpToken] = useState<string | null>(spotify.getToken());
    const [myLists, setMyLists] = useState<spotify.SpotifyPlaylist[] | null>(null);
    const [name, setName] = useState('');
    const [source, setSource] = useState<'spotify' | 'apple'>('spotify');
    const [tracks, setTracks] = useState<ImportedTrack[]>([]);
    const [withoutAudio, setWithoutAudio] = useState(false);
    const busy = useRef(false);

    // back from Spotify's login page
    useEffect(() => {
        if (!spotify.isLoginCallback()) return;
        const s = getSettings();
        spotify.finishLogin(s.spotifyClientId).then(pending => {
            setSpToken(spotify.getToken());
            if (pending) { setLink(pending); void runImport(pending); }
        }).catch(e => setError(e.message));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // list the user's own playlists once logged in to Spotify
    useEffect(() => {
        if (!spToken || myLists) return;
        spotify.myPlaylists().then(setMyLists).catch(e => {
            if (e instanceof spotify.SpotifyAuthError) setSpToken(null);
            setError(e.message);
        });
    }, [spToken, myLists]);

    const runImport = async (input: string, spotifyId?: string) => {
        if (busy.current) return;
        setError('');
        const parsed = spotifyId ? { service: 'spotify' as const, id: spotifyId } : parsePlaylistLink(input);
        if (!parsed) { setError('זה לא נראה כמו קישור לפלייליסט של Spotify או Apple Music'); return; }
        const s = getSettings();
        if (parsed.service === 'spotify') {
            if (!s.spotifyClientId) { setError('כדי לייבא מ-Spotify צריך להגדיר Client ID (בהגדרות למטה)'); setStep('settings'); return; }
            if (!spotify.getToken()) { await spotify.startLogin(s.spotifyClientId, input); return; }
        } else if (!s.appleToken) {
            setError('כדי לייבא מ-Apple Music צריך להגדיר אסימון מפתח (בהגדרות למטה)'); setStep('settings'); return;
        }
        busy.current = true;
        setStep('loading');
        try {
            let pl: { name: string; tracks: RawTrack[] };
            let storefront = 'il';
            if (parsed.service === 'spotify') {
                setProgress({ stage: 'טוענים את הפלייליסט מ-Spotify', done: 0, total: 0 });
                pl = await spotify.spotifyPlaylist(parsed.id, (done, total) => setProgress({ stage: 'טוענים את הפלייליסט מ-Spotify', done, total }));
            } else {
                storefront = parsed.storefront;
                setProgress({ stage: 'טוענים את הפלייליסט מ-Apple Music', done: 0, total: 0 });
                pl = await applePlaylist(s.appleToken, parsed.storefront, parsed.id, done => setProgress({ stage: 'טוענים את הפלייליסט מ-Apple Music', done, total: 0 }));
            }
            if (pl.tracks.length === 0) throw new Error('לא נמצאו שירים בפלייליסט');
            const out = await enrich(pl.tracks.slice(0, 300), { appleToken: s.appleToken, storefront }, setProgress);
            setName(pl.name);
            setSource(parsed.service);
            setTracks(out);
            setStep('review');
        } catch (e: any) {
            if (e instanceof spotify.SpotifyAuthError) setSpToken(null);
            setError(e?.message || 'הייבוא נכשל');
            setStep('link');
        } finally {
            busy.current = false;
        }
    };

    const usable = tracks.filter(t => t.include && t.year && (t.preview || withoutAudio));

    const save = () => {
        onSave({
            id: 'pl-' + Date.now().toString(36),
            name: name.trim() || 'הפלייליסט שלי',
            icon: '🎧',
            origin: 'device',
            source,
            items: usable.map(t => ({ t: t.title, a: t.artist, y: t.year!, ...(t.preview ? { u: [t.preview] } : {}) })),
        });
    };

    const update = (i: number, patch: Partial<ImportedTrack>) => setTracks(ts => ts.map((t, j) => (j === i ? { ...t, ...patch } : t)));

    return <div className="imp-backdrop" onPointerDown={e => { if (e.target === e.currentTarget && step !== 'loading') onClose(); }}>
        <div className="imp-dialog" dir="rtl">
            <button type="button" className="imp-close" aria-label="סגירה" onClick={onClose} disabled={step === 'loading'}>×</button>

            {(step === 'link' || step === 'settings') && <>
                <h2>הוספת פלייליסט כקטגוריה</h2>
                <p className="imp-muted">הדביקו קישור לפלייליסט מ-Spotify או מ-Apple Music. השירים, קטעי השמע והשנים ייאספו אוטומטית, ותוכלו לתקן לפני השמירה.</p>
                <div className="imp-row">
                    <input className="imp-input" dir="ltr" placeholder="https://open.spotify.com/playlist/…  או  https://music.apple.com/…"
                        value={link} onChange={e => setLink(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void runImport(link); }} />
                    <button type="button" className="hit-btn primary" onClick={() => void runImport(link)} disabled={!link.trim()}>ייבוא</button>
                </div>
                {error && <div className="imp-error">{error}</div>}

                <div className="imp-section">
                    <div className="imp-section-head">
                        <b>Spotify</b>
                        {spToken
                            ? <button type="button" className="imp-link" onClick={() => { spotify.logout(); setSpToken(null); setMyLists(null); }}>התנתקות</button>
                            : <button type="button" className="hit-btn" disabled={!settings.spotifyClientId}
                                onClick={() => void spotify.startLogin(settings.spotifyClientId)}>התחברות ל-Spotify</button>}
                    </div>
                    {spToken
                        ? (myLists === null ? <div className="imp-muted">טוענים את הפלייליסטים שלכם…</div>
                            : myLists.length === 0 ? <div className="imp-muted">לא נמצאו פלייליסטים בחשבון</div>
                            : <div className="imp-lists">{myLists.map(p => (
                                <button type="button" key={p.id} className="imp-list-item" onClick={() => void runImport('', p.id)}>
                                    <span>{p.name}</span>{p.count != null && <span className="imp-muted">{p.count} שירים</span>}
                                </button>))}</div>)
                        : <div className="imp-muted">Spotify מאפשרים לייבא רק פלייליסטים שיצרתם או שאתם שותפים בהם, אחרי התחברות.</div>}
                </div>

                <details className="imp-section" open={step === 'settings'}>
                    <summary>הגדרות חיבור</summary>
                    <label className="imp-label">Spotify Client ID
                        <input className="imp-input" dir="ltr" value={settings.spotifyClientId} onChange={e => setSettings({ ...settings, spotifyClientId: e.target.value })} />
                    </label>
                    <div className="imp-muted">יוצרים אפליקציה ב-developer.spotify.com/dashboard, מוסיפים כ-Redirect URI את הכתובת <code dir="ltr">{spotify.redirectUri()}</code>, ומוסיפים את המשתמשים שישחקו תחת User Management.</div>
                    <label className="imp-label">Apple Music developer token
                        <input className="imp-input" dir="ltr" value={settings.appleToken} onChange={e => setSettings({ ...settings, appleToken: e.target.value })} />
                    </label>
                    <div className="imp-muted">אסימון JWT מחשבון Apple Developer (תקף עד חצי שנה). ההגדרות נשמרות רק במכשיר הזה.</div>
                    <button type="button" className="hit-btn" onClick={() => { saveSettings(settings); setSettings(getSettings()); setStep('link'); setError(''); }}>שמירת הגדרות</button>
                </details>
            </>}

            {step === 'loading' && progress && <div className="imp-loading">
                <h2>{progress.stage}</h2>
                <div className="imp-bar"><div style={{ width: progress.total ? `${(100 * progress.done) / progress.total}%` : '15%' }} /></div>
                <div className="imp-muted">{progress.total ? `${progress.done} / ${progress.total}` : progress.done ? `${progress.done} שירים` : ''}</div>
                <div className="imp-muted">חיפוש השנים נעשה בקצב של שיר בשנייה, אז פלייליסט ארוך לוקח כמה דקות.</div>
            </div>}

            {step === 'review' && <>
                <h2>בדיקה לפני שמירה</h2>
                <label className="imp-label">שם הקטגוריה
                    <input className="imp-input" value={name} maxLength={30} onChange={e => setName(e.target.value)} />
                </label>
                <div className="imp-muted">
                    השנה שנבחרה היא המוקדמת מבין שנת האלבום ושנת ההוצאה הראשונה ב-MusicBrainz. ⚠ מסמן שירים שבהם השתיים שונות, כדאי לבדוק אותם.
                </div>
                <label className="imp-check">
                    <input type="checkbox" checked={withoutAudio} onChange={e => setWithoutAudio(e.target.checked)} />
                    לכלול שירים בלי קטע שמע, ככרטיס טקסט
                </label>
                <div className="imp-tracks">
                    {tracks.map((t, i) => {
                        const differs = t.albumYear && t.mbYear && Math.abs(t.albumYear - t.mbYear) > 1;
                        const off = !t.preview && !withoutAudio;
                        return <div key={i} className={'imp-track' + (t.include && !off ? '' : ' off')}>
                            <input type="checkbox" checked={t.include} disabled={off} onChange={e => update(i, { include: e.target.checked })} />
                            <div className="imp-track-text">
                                <div className="imp-track-title">{t.title}</div>
                                <div className="imp-muted">{t.artist}{differs ? ` · ⚠ אלבום ${t.albumYear}, הוצאה ראשונה ${t.mbYear}` : ''}</div>
                            </div>
                            <span className="imp-audio" title={t.preview ? 'יש קטע שמע' : 'לא נמצא קטע שמע'}>{t.preview ? '🔊' : '🔇'}</span>
                            <input className={'imp-year' + (differs ? ' warn' : '')} type="number" inputMode="numeric" value={t.year ?? ''} placeholder="שנה"
                                onChange={e => { const y = parseInt(e.target.value, 10); update(i, { year: y >= 1000 && y <= 2100 ? y : undefined }); }} />
                        </div>;
                    })}
                </div>
                <div className="imp-footer">
                    <span className="imp-muted">{usable.length} שירים ייכנסו לקטגוריה</span>
                    <button type="button" className="hit-btn" onClick={() => setStep('link')}>חזרה</button>
                    <button type="button" className="hit-btn primary" disabled={usable.length < 2} onClick={save}>שמירת קטגוריה</button>
                </div>
            </>}
        </div>
    </div>;
}
