/** One thing that can be placed on a timeline. */
export type Item = {
    /** title shown on the card */
    t: string;
    /** optional second line (artist, place, ...) */
    a?: string;
    /** the year the card is judged by */
    y: number;
    /** optional audio preview url: cards with one are played as a record */
    u?: string;
};

export type Category = {
    id: string;
    name: string;
    icon: string;
    items: Item[];
};
