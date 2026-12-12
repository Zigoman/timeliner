/** One thing that can be placed on a timeline. */
export type Item = {
    /** title shown on the card */
    t: string;
    /** optional second line (artist, place, ...) */
    a?: string;
    /** the year the card is judged by */
    y: number;
    /** up to three links to the same song, tried in order: cards with links are played as a record */
    u?: string[];
};

export type Category = {
    id: string;
    name: string;
    icon: string;
    /** where the category came from: a file in the categories folder, or one made on this device */
    origin: 'file' | 'device';
    items: Item[];
};
