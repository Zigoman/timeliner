import React, { useEffect, useRef, useState } from 'react';
import { CATEGORIES, Category, Item } from './categories';
import { CustomCategory, loadCustom, saveCustom } from './categories/custom';
import { ImportDialog } from './ImportDialog';
import { isLoginCallback } from './importer/spotify';
import { parseCategoryCsv, toCategoryCsv, TEMPLATE_CSV } from './categories/csv';
import { resolveLink, searchPreview } from './audio/resolve';

/** A card in the deck: an item plus the id of its category. */
type Card = Item & { c: string };

type Placed = { t: string; a?: string; y: number };
type Player = { name: string; color: string; cards: Placed[] };
type Phase = 'setup' | 'turn' | 'judge' | 'gameover';
type Side = 'bottom' | 'top' | 'left' | 'right';
type Judge = { ok: boolean; song: Card; x: number; y: number; slot: number };

const COLORS = ['#4f8ef7', '#3fbf7f', '#f76b6b', '#f7c948'];
const DEFAULT_WIN = 12;
const MIN_WIN = 5;
const MAX_WIN = 30;
const SIDES: Record<number, Side[]> = {
    2: ['bottom', 'top'],
    3: ['bottom', 'left', 'right'],
    4: ['bottom', 'left', 'top', 'right'],
};
const SIDE_ARR: Side[] = ['bottom', 'left', 'top', 'right'];
const SIDE_ROT: Record<Side, number> = { bottom: 0, right: -90, top: 180, left: 90 };
const MAXLISTEN = 30;
const JUDGE_MS = 3400;
const MAX_LOAD_FAILS = 4;
const LAST_CAT_KEY = 'timeliner.lastCategory';

/** Offers a file to the user to save. */
function download(fileName: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class AudioEngine {
    ctx: AudioContext | null = null;
    buffer: AudioBuffer | null = null;
    source: AudioBufferSourceNode | null = null;
    startedAt = 0;
    offset = 0;
    playing = false;
    /** used instead of the buffer when the audio host does not allow fetch() (no CORS) */
    el: HTMLAudioElement | null = null;
    ensure(): AudioContext {
        if (!this.ctx) {
            const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
            this.ctx = new AC();
        }
        return this.ctx!;
    }
    async load(url: string) {
        const ctx = this.ensure();
        this.buffer = null;
        if (this.el) { this.el.pause(); this.el = null; }
        let res: Response;
        try { res = await fetch(url); } catch { return this.loadElement(url); }
        if (!res.ok) throw new Error('http ' + res.status);
        const ab = await res.arrayBuffer();
        this.buffer = await ctx.decodeAudioData(ab.slice(0));
    }
    private loadElement(url: string) {
        return new Promise<void>((resolve, reject) => {
            const a = new Audio();
            a.preload = 'auto';
            // some browsers (iOS) do not preload before a tap: don't wait forever for that
            const timer = setTimeout(() => resolve(), 5000);
            a.addEventListener('canplay', () => { clearTimeout(timer); resolve(); }, { once: true });
            a.addEventListener('error', () => { clearTimeout(timer); if (this.el === a) this.el = null; reject(new Error('audio element')); }, { once: true });
            a.src = url;
            this.el = a;
            a.load();
        });
    }
    play(onEnd: () => void): void {
        if (this.el) {
            const a = this.el;
            if (this.offset >= MAXLISTEN - 0.05) this.offset = 0;
            a.currentTime = this.offset;
            const stop = () => { a.ontimeupdate = null; a.onended = null; a.pause(); this.offset = 0; this.playing = false; onEnd(); };
            a.ontimeupdate = () => { if (a.currentTime >= MAXLISTEN) stop(); };
            a.onended = stop;
            this.playing = true;
            a.play().catch(() => { this.playing = false; onEnd(); });
            return;
        }
        const ctx = this.ensure();
        if (!this.buffer) return;
        if (ctx.state === 'suspended') ctx.resume();
        this.stopSource();
        const dur = Math.min(MAXLISTEN, this.buffer.duration) - this.offset;
        if (dur <= 0.05) { this.offset = 0; return this.play(onEnd); }
        const src = ctx.createBufferSource();
        src.buffer = this.buffer;
        src.connect(ctx.destination);
        src.start(0, this.offset, dur);
        this.startedAt = ctx.currentTime;
        this.playing = true;
        this.source = src;
        src.onended = () => { if (this.source === src) { this.offset = 0; this.playing = false; onEnd(); } };
    }
    pause() {
        if (this.el) {
            if (!this.playing) return;
            this.offset = this.el.currentTime;
            this.playing = false;
            this.el.pause();
            return;
        }
        if (!this.ctx || !this.playing) return;
        this.offset += this.ctx.currentTime - this.startedAt;
        this.playing = false;
        this.stopSource();
    }
    stopSource() {
        if (this.source) { const s = this.source; this.source = null; try { s.onended = null; s.stop(); } catch {} }
    }
    reset() { this.offset = 0; this.playing = false; this.stopSource(); if (this.el) this.el.pause(); }
    elapsed() {
        if (this.el) return Math.min(MAXLISTEN, this.playing ? this.el.currentTime : this.offset);
        return this.ctx && this.playing ? Math.min(MAXLISTEN, this.offset + this.ctx.currentTime - this.startedAt) : this.offset;
    }
}

function shuffled<T>(arr: T[]): T[] {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}

function buildDeck(cats: string[], noAudio: boolean, list: Category[]): Card[] {
    const cards: Card[] = [];
    for (const c of list) {
        if (!cats.includes(c.id)) continue;
        for (const it of c.items) if (!(noAudio && it.u)) cards.push({ ...it, c: c.id });
    }
    return shuffled(cards);
}

export function App() {
    const [phase, setPhase] = useState<Phase>('setup');
    const [count, setCount] = useState(4);
    const [win, setWin] = useState(DEFAULT_WIN);
    const [customs, setCustoms] = useState<CustomCategory[]>(loadCustom);
    const [importing, setImporting] = useState(isLoginCallback);
    const allCats: Category[] = [...CATEGORIES, ...customs];
    const allCatsRef = useRef(allCats);
    allCatsRef.current = allCats;
    const catOf = (id: string) => allCats.find(c => c.id === id);
    /** One game = one category: the last one chosen on this device, else the first. */
    const defaultCats = (): string[] => {
        const list = allCatsRef.current;
        let last = '';
        try { last = localStorage.getItem(LAST_CAT_KEY) || ''; } catch {}
        const id = list.some(c => c.id === last) ? last : list[0]?.id;
        return id ? [id] : [];
    };
    const [cats, setCatsState] = useState<string[]>(defaultCats);
    const setCats = (cs: string[]) => {
        setCatsState(cs);
        try { if (cs[0]) localStorage.setItem(LAST_CAT_KEY, cs[0]); } catch {}
    };
    const csvInput = useRef<HTMLInputElement | null>(null);

    const addCustom = (c: CustomCategory) => {
        const next = [...customs, c];
        setCustoms(next); saveCustom(next);
        setCats([c.id]);
        setImporting(false);
    };
    const removeCustom = (c: CustomCategory) => {
        if (!window.confirm(`למחוק את הקטגוריה "${c.name}"?`)) return;
        const next = customs.filter(x => x.id !== c.id);
        setCustoms(next); saveCustom(next);
        if (cats.includes(c.id)) setCats(CATEGORIES[0] ? [CATEGORIES[0].id] : next[0] ? [next[0].id] : []);
    };
    const loadCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        const { items, skipped } = parseCategoryCsv(await f.text());
        if (!items.length) { showToast('לא נמצאו בקובץ שורות עם טקסט ושנה. הורידו את התבנית ובדקו את העמודות', 5000); return; }
        const name = f.name.replace(/\.csv$/i, '').trim() || 'המשחק שלי';
        const same = customs.find(c => c.source === 'csv' && c.name === name);
        const cat: CustomCategory = { id: same?.id || 'csv-' + Date.now().toString(36), name, icon: '📄', origin: 'device', source: 'csv', items };
        const next = same ? customs.map(c => (c.id === same.id ? cat : c)) : [...customs, cat];
        setCustoms(next); saveCustom(next);
        setCats([cat.id]);
        showToast(`נטענו ${items.length} כרטיסים` + (skipped.length ? ` · דילגנו על שורות ${skipped.slice(0, 6).join(', ')}${skipped.length > 6 ? '…' : ''}` : ''), 4500);
    };
    const [names, setNames] = useState<string[]>(['שחקן 1', 'שחקן 2', 'שחקן 3', 'שחקן 4']);
    const [players, setPlayers] = useState<Player[]>([]);
    const [turn, setTurn] = useState(0);
    const [song, setSong] = useState<Card | null>(null);
    const [judge, setJudge] = useState<Judge | null>(null);
    const [winner, setWinner] = useState<Player | null>(null);
    const [tick, setTick] = useState(0);
    const [toast, setToast] = useState('');
    const [loading, setLoading] = useState(false);
    const [drag, setDrag] = useState<{ x: number; y: number; slot: number | null; over: boolean } | null>(null);
    const [fs, setFs] = useState(false);

    const engine = useRef(new AudioEngine());
    const deck = useRef<Card[]>([]);
    const deckIdx = useRef(0);
    const deckCats = useRef<string[]>(cats);
    const noAudio = useRef(false);   // set when audio keeps failing to load
    const failStreak = useRef(0);
    const loadId = useRef(0);        // ignore loads that finish after the turn moved on
    const cardEls = useRef<Record<string, HTMLElement | null>>({});
    const stripEls = useRef<Record<number, HTMLElement | null>>({});
    const gapEls = useRef<Record<number, HTMLElement | null>>({});
    const lastPt = useRef<{ x: number; y: number } | null>(null);
    const scrollRaf = useRef<number | null>(null);
    const ghostEl = useRef<HTMLDivElement | null>(null);
    const panelEls = useRef<Record<number, HTMLElement | null>>({});
    const dragRef = useRef<{ id: number; sx: number; sy: number; moved: boolean } | null>(null);
    const judgeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const sides = SIDES[count] || SIDES[4];
    const cur = players[turn];
    const curSide: Side = sides[turn] || 'bottom';
    const elapsed = engine.current.elapsed();

    const resetDeck = (cs: string[]) => {
        deckCats.current = cs;
        deck.current = buildDeck(cs, noAudio.current, allCatsRef.current);
        deckIdx.current = 0;
    };

    const nextCard = (): Card | null => {
        if (deckIdx.current >= deck.current.length) resetDeck(deckCats.current);
        return deck.current[deckIdx.current++] || null;
    };

    const showToast = (msg: string, ms = 2500) => {
        setToast(msg);
        setTimeout(() => setToast(t => (t === msg ? '' : t)), ms);
    };

    const startTurn = () => {
        const s = nextCard();
        const id = ++loadId.current;
        setJudge(null);
        setDrag(null);
        engine.current.reset();
        if (!s) { setPhase('setup'); showToast('אין כרטיסים לשחק, בחרו קטגוריה אחרת', 4000); return; }
        setSong(s);
        setPhase('turn');
        if (!s.u) { setLoading(false); return; }
        setLoading(true);
        // try the card's links in order; a song with an artist can still be found by name
        const loadCard = async (): Promise<boolean> => {
            const candidates: (() => Promise<string | undefined>)[] = s.u!.map(l => () => resolveLink(l));
            if (s.a) candidates.push(() => searchPreview(s.t, s.a!));
            for (const next of candidates) {
                const url = await next();
                if (id !== loadId.current) return false;
                if (!url) continue;
                try { await engine.current.load(url); return true; } catch {}
                if (id !== loadId.current) return false;
            }
            return false;
        };
        loadCard().then(ok => {
            if (id !== loadId.current) return;
            if (ok) { failStreak.current = 0; setLoading(false); return; }
            setLoading(false);
            if (++failStreak.current < MAX_LOAD_FAILS) {
                showToast('השיר לא נטען, מדלגים לשיר אחר');
                startTurn();
                return;
            }
            // audio is unreachable (offline, or the preview links died): stop trying
            failStreak.current = 0;
            noAudio.current = true;
            resetDeck(deckCats.current);
            if (deck.current.length) {
                showToast('השירים לא נטענים, ממשיכים בלי מוזיקה', 4000);
                startTurn();
            } else {
                setPhase('setup');
                showToast('השירים לא נטענים. בדקו את החיבור או בחרו קטגוריה אחרת', 5000);
            }
        });
    };

    const startGame = () => {
        const ps: Player[] = Array.from({ length: count }, (_, i) => ({
            name: names[i]?.trim() || `שחקן ${i + 1}`,
            color: COLORS[i],
            cards: [],
        }));
        setPlayers(ps);
        setTurn(0);
        setWinner(null);
        noAudio.current = false;
        failStreak.current = 0;
        resetDeck(cats);
        engine.current.ensure();
        startTurn();
    };

    // restore a game carried over from the embedded viewer's fullscreen button
    useEffect(() => {
        const m = /restore=([A-Za-z0-9_-]+)/.exec(window.location.hash);
        if (!m) return;
        try {
            const data = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
            if (data && Array.isArray(data.players) && data.players.length >= 2) {
                setCount(data.count || data.players.length);
                setWin(typeof data.win === 'number' ? data.win : DEFAULT_WIN);
                setNames(data.names || data.players.map((p: Player) => p.name));
                setPlayers(data.players);
                setTurn(typeof data.turn === 'number' ? data.turn : 0);
                setWinner(null);
                const known = Array.isArray(data.cats) ? data.cats.filter((id: string) => allCatsRef.current.some(c => c.id === id)) : [];
                const cs = known.length ? [known[0]] : defaultCats();
                setCats(cs);
                resetDeck(cs);
                startTurn();
            }
        } catch {}
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // fullscreen state tracking
    useEffect(() => {
        const onFs = () => setFs(!!(document.fullscreenElement || (document as any).webkitFullscreenElement));
        document.addEventListener('fullscreenchange', onFs);
        document.addEventListener('webkitfullscreenchange', onFs);
        return () => {
            document.removeEventListener('fullscreenchange', onFs);
            document.removeEventListener('webkitfullscreenchange', onFs);
        };
    }, []);

    const toggleFs = () => {
        try {
            const doc: any = document;
            const el: any = document.documentElement;
            if (doc.fullscreenElement || doc.webkitFullscreenElement) {
                void (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen());
                return;
            }
            if (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) {
                void (el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen());
                return;
            }
            // Sandboxed embed (fullscreen API blocked): open the game in its own tab,
            // carrying the current game state in the URL so play continues there.
            window.open(fullscreenTabUrl(), '_blank');
        } catch {
            try { window.open(fullscreenTabUrl(), '_blank'); } catch {}
        }
    };

    const fullscreenTabUrl = () => {
        let href = window.location.href;
        if (players.length >= 2 && phase !== 'setup') {
            try {
                const snap = { count, names, players, turn, win, cats };
                const payload = btoa(unescape(encodeURIComponent(JSON.stringify(snap))))
                    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
                href = href.includes('#/')
                    ? href.replace('#/', '#/?restore=' + payload)
                    : href + '#/?restore=' + payload;
            } catch {}
        }
        return href;
    };

    // when the gap opens at either end of a long timeline, scroll it into view
    useEffect(() => {
        const n = players[turn]?.cards.length ?? 0;
        if (!drag?.over || drag.slot === null || (drag.slot !== 0 && drag.slot !== n)) return;
        const slot = drag.slot;
        const t = setTimeout(() => {
            const g = gapEls.current[slot], st = stripEls.current[turn];
            if (!g || !st || st.scrollWidth <= st.clientWidth + 1) return;
            const left = g.offsetLeft, right = left + g.offsetWidth, s = st.scrollLeft, cw = st.clientWidth;
            if (left < s) st.scrollTo({ left: left - 10, behavior: 'smooth' });
            else if (right > s + cw) st.scrollTo({ left: right - cw + 10, behavior: 'smooth' });
        }, 200);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drag?.slot, drag?.over, turn]);

    // progress ticker
    useEffect(() => {
        if (phase !== 'turn') return;
        const id = setInterval(() => setTick(t => t + 1), 200);
        return () => clearInterval(id);
    }, [phase]);

    // judge auto-advance
    useEffect(() => {
        if (phase !== 'judge') return;
        judgeTimer.current = setTimeout(() => advance(), JUDGE_MS);
        return () => { if (judgeTimer.current) clearTimeout(judgeTimer.current); };
    }, [phase, judge]);

    const advance = () => {
        if (winner) { setPhase('gameover'); return; }
        setTurn(t => (t + 1) % players.length);
        startTurn();
    };

    const axis: 'x' | 'y' = (curSide === 'bottom' || curSide === 'top') ? 'x' : 'y';

    const computeDrop = (clientX: number, clientY: number): { slot: number | null; over: boolean } => {
        const panel = panelEls.current[turn];
        if (!panel) return { slot: null, over: false };
        const pr = panel.getBoundingClientRect();
        const M = 60;
        const over = clientX >= pr.left - M && clientX <= pr.right + M && clientY >= pr.top - M && clientY <= pr.bottom + M;
        if (!over) return { slot: null, over: false };
        const n = cur.cards.length;
        if (n === 0) return { slot: 0, over: true };
        const p = axis === 'x' ? clientX : clientY;
        const vis = cur.cards.map((_, ci) => {
            const el = cardEls.current[turn + ':' + ci];
            const r = el ? el.getBoundingClientRect() : null;
            return { idx: ci, c: r ? (axis === 'x' ? r.left + r.width / 2 : r.top + r.height / 2) : 0 };
        }).filter(v => cardEls.current[turn + ':' + v.idx]).sort((a, b) => a.c - b.c);
        if (vis.length !== n) return { slot: n, over: true };
        let g = 0;
        while (g < n && vis[g].c < p) g++;
        // does ascending screen position follow array order or its reverse?
        let reversed: boolean;
        if (n >= 2) reversed = vis[0].idx > vis[1].idx;
        else {
            const rtl = stripEls.current[turn] ? getComputedStyle(stripEls.current[turn]!).direction === 'rtl' : true;
            const axDir = (curSide === 'top' || curSide === 'right') ? -1 : 1;
            reversed = rtl ? axDir === 1 : axDir === -1;
        }
        const slot = reversed ? n - g : g;
        return { slot, over: true };
    };

    /** Pointer position along strip i, in the strip's own (unrotated) left-to-right frame. */
    const stripLocal = (i: number, x: number, y: number) => {
        const st = stripEls.current[i];
        if (!st) return null;
        const r = st.getBoundingClientRect();
        const s = sides[i];
        const lx = s === 'bottom' ? x - r.left : s === 'top' ? r.right - x : s === 'left' ? y - r.top : r.bottom - y;
        return { st, lx, w: st.clientWidth };
    };

    // While dragging near either end of a timeline that is longer than its panel, scroll it.
    const autoScroll = () => {
        scrollRaf.current = null;
        const pt = lastPt.current;
        if (!pt || !dragRef.current?.moved) return;
        const L = stripLocal(turn, pt.x, pt.y);
        if (L && L.st.scrollWidth > L.st.clientWidth + 1 && computeDrop(pt.x, pt.y).over) {
            const EDGE = 56;
            const dx = L.lx < EDGE ? -Math.min(18, 3 + (EDGE - L.lx) / 5) : L.lx > L.w - EDGE ? Math.min(18, 3 + (L.lx - L.w + EDGE) / 5) : 0;
            if (dx) {
                const before = L.st.scrollLeft;
                L.st.scrollLeft += dx;
                if (L.st.scrollLeft !== before) setDrag({ x: pt.x, y: pt.y, ...computeDrop(pt.x, pt.y) });
            }
        }
        scrollRaf.current = requestAnimationFrame(autoScroll);
    };
    const stopAutoScroll = () => {
        if (scrollRaf.current !== null) cancelAnimationFrame(scrollRaf.current);
        scrollRaf.current = null;
        lastPt.current = null;
    };

    const onRecordDown = (e: React.PointerEvent) => {
        if (phase !== 'turn' || !song) return;
        dragRef.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };

    const onRecordMove = (e: React.PointerEvent) => {
        const d = dragRef.current;
        if (!d || d.id !== e.pointerId) return;
        if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 10) return;
        if (!d.moved) {
            d.moved = true;
            if (song?.u) engine.current.pause();
            setTick(t => t + 1);
            scrollRaf.current = requestAnimationFrame(autoScroll);
        }
        lastPt.current = { x: e.clientX, y: e.clientY };
        const { slot, over } = computeDrop(e.clientX, e.clientY);
        setDrag({ x: e.clientX, y: e.clientY, slot, over });
    };

    const onRecordUp = (e: React.PointerEvent) => {
        const d = dragRef.current;
        dragRef.current = null;
        stopAutoScroll();
        if (!d) return;
        if (!d.moved) { if (song?.u) togglePlay(); return; }
        const { slot, over } = computeDrop(e.clientX, e.clientY);
        if (over && slot !== null && song && cur) {
            placeSong(slot, e.clientX, e.clientY);
        }
        setDrag(null);
    };

    const togglePlay = () => {
        if (loading || !song || !song.u) return;
        if (engine.current.playing) { engine.current.pause(); }
        else { engine.current.play(() => setTick(t => t + 1)); }
        setTick(t => t + 1);
    };

    const placeSong = (slot: number, x: number, y: number) => {
        if (!song || !cur) return;
        engine.current.reset();
        const cards = cur.cards;
        const left = slot > 0 ? cards[slot - 1].y : -Infinity;
        const right = slot < cards.length ? cards[slot].y : Infinity;
        const ok = song.y >= left && song.y <= right;
        let won = false;
        if (ok) {
            const nc = cards.slice();
            nc.splice(slot, 0, { t: song.t, a: song.a, y: song.y });
            const np = players.slice();
            np[turn] = { ...cur, cards: nc };
            setPlayers(np);
            if (nc.length >= win) { setWinner(np[turn]); won = true; }
        }
        const cx = Math.min(Math.max(x, 140), window.innerWidth - 140);
        const cy = Math.min(Math.max(y, 150), window.innerHeight - 150);
        setJudge({ ok, song, x: cx, y: cy, slot });
        setPhase('judge');
    };

    // ---------- setup screen ----------
    if (phase === 'setup') {
        const selCat = cats[0] ? catOf(cats[0]) : undefined;
        const selCustom = customs.find(c => c.id === cats[0]);
        return <div className="hit-root" dir="rtl">
            {toast && <div className="hit-toast">{toast}</div>}
            {importing && <ImportDialog onClose={() => setImporting(false)} onSave={addCustom} />}
            <div className="hit-setup">
                <div className="hit-logo">Timeliner</div>
                <div className="hit-sub">נחשו מתי זה קרה · מי שמשלים ראשון {win} כרטיסים על הציר מנצח</div>
                <label className="hit-cats-label" htmlFor="hit-cat-select">בחרו משחק:</label>
                <div className="hit-setup-row hit-cat-row">
                    <select id="hit-cat-select" className="hit-select" value={cats[0] || ''} onChange={e => setCats([e.target.value])}>
                        {!allCats.length && <option value="">אין משחקים, טענו קובץ CSV</option>}
                        {CATEGORIES.length > 0 && <optgroup label="משחקים">
                            {CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name} · {c.items.length}</option>)}
                        </optgroup>}
                        {customs.length > 0 && <optgroup label="נשמרו במכשיר הזה">
                            {customs.map(c => <option key={c.id} value={c.id}>{c.icon} {c.name} · {c.items.length}</option>)}
                        </optgroup>}
                    </select>
                    {selCustom && <button type="button" className="hit-btn hit-cat-del" aria-label={'מחיקת ' + selCustom.name} title="מחיקה מהמכשיר" onClick={() => removeCustom(selCustom)}>🗑</button>}
                </div>
                <div className="hit-setup-row hit-cat-tools">
                    <button type="button" className="hit-chip hit-cat-add" onClick={() => csvInput.current?.click()}>📄 טעינת משחק מקובץ CSV</button>
                    <button type="button" className="hit-chip hit-cat-add" onClick={() => setImporting(true)}>🎧 פלייליסט מ-Spotify / Apple Music</button>
                    <button type="button" className="hit-chip hit-cat-add" onClick={() => download('timeliner-תבנית.csv', TEMPLATE_CSV)}>⬇ תבנית CSV</button>
                    {selCat && <button type="button" className="hit-chip hit-cat-add" onClick={() => download(selCat.name + '.csv', toCategoryCsv(selCat.items))}>⬇ שמירת המשחק כ-CSV</button>}
                    <input ref={csvInput} type="file" accept=".csv,text/csv" hidden onChange={loadCsvFile} />
                </div>
                <div className="hit-setup-row">
                    <span>מספר שחקנים:</span>
                    {[2, 3, 4].map(n => <button key={n} type="button" className={'hit-chip' + (count === n ? ' on' : '')} onClick={() => setCount(n)}>{n}</button>)}
                </div>
                <div className="hit-setup-row">
                    <span>נקודות לניצחון:</span>
                    <button type="button" className="hit-step-btn" aria-label="פחות נקודות" onClick={() => setWin(w => Math.max(MIN_WIN, w - 1))}>−</button>
                    <span className="hit-step-val">{win}</span>
                    <button type="button" className="hit-step-btn" aria-label="עוד נקודות" onClick={() => setWin(w => Math.min(MAX_WIN, w + 1))}>+</button>
                </div>
                {Array.from({ length: count }, (_, i) => (
                    <div key={i} className="hit-setup-row">
                        <span className="hit-dot" style={{ background: COLORS[i] }} />
                        <input value={names[i]} maxLength={14}
                            onChange={e => { const n = names.slice(); n[i] = e.target.value; setNames(n); }}
                            onKeyDown={e => { if (e.key === 'Enter') startGame(); }} />
                        <span className="hit-side-label">{{ bottom: 'יושב/ת בתחתית', left: 'יושב/ת משמאל', top: 'יושב/ת למעלה', right: 'יושב/ת מימין' }[(SIDES[count] || SIDES[4])[i]]}</span>
                    </div>
                ))}
                <button type="button" className="hit-big-btn" onClick={startGame}>התחילו משחק</button>
                <button type="button" className="hit-btn hit-fs-setup" onClick={toggleFs}>{fs ? 'יציאה ממסך מלא' : 'מסך מלא'}</button>
                <div className="hit-hint">שמו את הטאבלט באמצע, כל שחקן בצד שלו. בכל תור מופיע כרטיס (או תקליט שמתנגן בהקשה). גוררים אותו למקום הנכון בציר הזמן שלכם לפי השנה.</div>
            </div>
        </div>;
    }

    // ---------- game board ----------
    const sideOf = (i: number): Side => sides[i];

    const renderPanel = (p: Player, i: number) => {
        const isActive = i === turn && phase !== 'gameover';
        const s = sideOf(i);
        const cls = 'hit-panel hit-panel-' + s + (isActive ? ' active' : ' dim') + (isActive && drag?.over ? ' drop' : '');
        const slot = isActive && drag?.over ? drag.slot : null;
        const n = p.cards.length;
        const gap = (k: number) => isActive && drag
            ? <div key={'gap' + k} ref={el => { gapEls.current[k] = el; }}
                className={'hit-gap' + (slot === k ? ' open' : '') + (slot === k && n > 0 && (k === 0 || k === n) ? ' edge' : '')}>
                <div className="hit-gap-disc" />
            </div>
            : null;
        return <div key={i} ref={el => { panelEls.current[i] = el; }} className={cls} style={{ ['--pc' as any]: p.color }}>
            <div className="hit-panel-head">
                <span className="hit-pname">{p.name}</span>
                <span className="hit-pscore">{p.cards.length}/{win}</span>
            </div>
            <div className="hit-strip" ref={el => { stripEls.current[i] = el; }}>
                <div className="hit-strip-inner">
                    {gap(0)}
                    {p.cards.map((c, ci) => <React.Fragment key={ci}>
                        <div ref={el => { cardEls.current[i + ':' + ci] = el; }}
                            className={'hit-mini' + (c.a ? '' : ' txt') + (phase === 'judge' && judge?.ok && i === turn && ci === judge.slot ? ' hit-new' : '')}>
                            <div className="hit-mini-disc"><span>{c.y}</span></div>
                            <div className="hit-mini-title">{c.t}</div>
                            {c.a && <div className="hit-mini-artist">{c.a}</div>}
                        </div>
                        {gap(ci + 1)}
                    </React.Fragment>)}
                    {p.cards.length === 0 && slot === null && <div className="hit-empty">{isActive ? 'גררו את הכרטיס לכאן' : ''}</div>}
                </div>
            </div>
        </div>;
    };

    const rot = SIDE_ROT[curSide];
    const ringR = 104;
    const ringC = 2 * Math.PI * ringR;

    const recordFace = (extra?: string) => <div className={'hit-vwrap ' + (extra || '')} style={{ ['--pc' as any]: cur?.color }}>
        <svg className="hit-ring" viewBox="0 0 240 240">
            <circle cx="120" cy="120" r={ringR} className="hit-ring-bg" />
            <circle cx="120" cy="120" r={ringR} className="hit-ring-fg"
                strokeDasharray={ringC} strokeDashoffset={ringC * (1 - Math.min(1, elapsed / MAXLISTEN))} />
        </svg>
        <div className="hit-vinyl"><div className="hit-vinyl-hole">{loading ? '…' : (engine.current.playing ? '❚❚' : '▶')}</div></div>
    </div>;

    const cat = song ? catOf(song.c) : undefined;
    // Over a timeline the dragged card shrinks to timeline-card size and floats just above the
    // strip (toward the middle of the board, in the player's own frame), so the gap stays visible.
    const ghostTransform = () => {
        if (!drag?.over) return `translate(-50%,-50%) rotate(${rot}deg)`;
        const P = panelEls.current[turn]?.offsetHeight || 120;
        const w = ghostEl.current?.offsetWidth || 200;
        return `translate(-50%,-50%) rotate(${rot}deg) translateY(${-Math.round(P * 0.7)}px) scale(${((P * 0.62) / w).toFixed(3)})`;
    };
    const textFace = (extra?: string) => song && <div className={'hit-card ' + (extra || '')} style={{ ['--pc' as any]: cur?.color }}>
        <div className="hit-card-cat">{cat?.icon} {cat?.name}</div>
        <div className="hit-card-title">{song.t}</div>
        {song.a && <div className="hit-card-sub">{song.a}</div>}
        <div className="hit-card-year">?</div>
    </div>;
    const isAudio = !!song?.u;

    return <div className="hit-root" dir="rtl">
        <div className={'hit-board n' + players.length + (axis === 'y' ? ' turn-y' : '')}>
            {players.map((p, i) => renderPanel(p, i))}

            <div className="hit-center">
                {toast && <div className="hit-toast in-game" style={{ transform: `translate(-50%,-50%) rotate(${rot}deg) translateY(calc(var(--rec) * -0.5 - 4.2em))` }}>{toast}</div>}
                <button type="button" className="hit-fs-btn" onClick={toggleFs}>{fs ? 'יציאה ממסך מלא' : 'מסך מלא'}</button>
                {phase !== 'gameover' && cur && <>
                    <div className="hit-stack" style={{ transform: `rotate(${rot}deg)` }}>
                        <div className="hit-turn" style={{ color: cur.color }}>התור של <b>{cur.name}</b></div>
                        <div className={(isAudio ? 'hit-record' : 'hit-record hit-record-card') + (drag ? ' away' : '') + (judge ? ' judged' : '')}
                            style={{ ['--pc' as any]: cur.color, boxShadow: `0 0 34px ${cur.color}66, 0 12px 32px rgba(0,0,0,0.45)` }}
                            onPointerDown={onRecordDown} onPointerMove={onRecordMove} onPointerUp={onRecordUp} onPointerCancel={() => { dragRef.current = null; stopAutoScroll(); setDrag(null); }}>
                            {isAudio ? recordFace() : textFace()}
                        </div>
                        <div className="hit-hint-sm">{loading ? 'טוען שיר…' : isAudio ? 'הקש לשמיעה · גרור לציר שלך' : 'גרור לציר שלך'}</div>
                    </div>

                    {judge && <div className={'hit-judge ' + (judge.ok ? 'ok' : 'bad')} onClick={advance}>
                        {!judge.ok && <div className={'hit-shatter' + (judge.song.u ? '' : ' card')} style={{ left: judge.x, top: judge.y }}><div className="hit-half left" /><div className="hit-half right" /></div>}
                        <div className="hit-judge-face" style={{ transform: `translate(-50%,-50%) rotate(${rot}deg)` }}>
                            {judge.ok
                                ? <div className="hit-chip-ok">✔ נכון! · {judge.song.y}</div>
                                : <div className="hit-chip-bad">✖ לא נכון · {judge.song.y}<br /><span>{judge.song.t}{judge.song.a ? ' · ' + judge.song.a : ''}</span></div>}
                            <div className="hit-next-hint">הקשה להמשך</div>
                        </div>
                    </div>}

                    {drag && <div ref={ghostEl} className={'hit-drag-ghost' + (drag.over ? ' mini' : '') + (isAudio ? '' : ' card')} style={{ left: drag.x, top: drag.y, transform: ghostTransform() }}>
                        {isAudio ? recordFace('ghost') : textFace('ghost')}
                    </div>}
                </>}

                {phase === 'gameover' && winner && <div className="hit-win">
                    <div className="hit-win-trophy">🏆</div>
                    <div className="hit-win-name" style={{ color: winner.color }}>{winner.name} ניצח/ה!</div>
                    <div className="hit-win-sub">{win} כרטיסים נכונים על ציר הזמן</div>
                    <button type="button" className="hit-btn primary big" onClick={() => setPhase('setup')}>משחק חדש</button>
                </div>}
            </div>
        </div>
    </div>;
}
