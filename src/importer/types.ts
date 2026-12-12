/** A track as read from a streaming service, before enrichment. */
export type RawTrack = {
    title: string;
    artist: string;
    /** year of the album the track appears on (may be a compilation or remaster) */
    albumYear?: number;
    isrc?: string;
    /** 30-second preview url, when the source has one */
    preview?: string;
};

/** A track after looking up its original release year and a preview. */
export type ImportedTrack = RawTrack & {
    /** earliest release year found on MusicBrainz */
    mbYear?: number;
    /** the year the game will use; editable on the review screen */
    year?: number;
    include: boolean;
};

export type PlaylistLink =
    | { service: 'spotify'; id: string }
    | { service: 'apple'; storefront: string; id: string };

export type Progress = { stage: string; done: number; total: number };
