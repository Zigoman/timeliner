# Timeliner

משחק ציר זמן סביב טאבלט אחד, ל-2 עד 4 שחקנים. בכל תור מופיע כרטיס (או תקליט שמתנגן), וכל שחקן גורר אותו למקום הנכון בציר הזמן שלו לפי השנה.

```bash
npm install
npm run dev     # פיתוח
npm test        # בדיקות
npm run build   # בנייה ל-dist/
```

## קטגוריות

כל קובץ CSV בתיקייה [`categories/`](categories/) הוא משחק, ושם הקובץ הוא שם המשחק ברשימה במסך הפתיחה. הפורמט (טקסט, שנה ועד שלושה לינקים לשיר) מוסבר ב-[`categories/README.md`](categories/README.md). אפשר גם לטעון קובץ CSV ישר מהמסך, או לייבא פלייליסט. כל משחק הוא מקטגוריה אחת.

## ייבוא פלייליסט מ-Spotify או Apple Music

במסך הפתיחה: **➕ פלייליסט מ-Spotify / Apple Music**. האפליקציה כולה רצה בדפדפן, בלי שרת:

1. השירים נקראים מהפלייליסט.
2. לשירים בלי קטע שמע (כל השירים מ-Spotify) נמצא preview ב-Apple Music לפי ISRC, או ב-iTunes Search לפי שם ואמן.
3. שנת ההוצאה המקורית נלקחת מ-MusicBrainz, והשנה במשחק היא המוקדמת מבין שנת האלבום והשנה ב-MusicBrainz, כדי שאוספים ורימאסטרים לא יטעו.
4. במסך הבדיקה אפשר לתקן שנים ולהסיר שירים. הקטגוריה נשמרת במכשיר.

חיפוש השנים מוגבל לשיר בשנייה, וחיפוש ב-iTunes לכ-20 בדקה, אז פלייליסט ארוך מ-Spotify לוקח כמה דקות.

### Spotify

1. יוצרים אפליקציה ב-[Spotify Developer Dashboard](https://developer.spotify.com/dashboard) (בעל האפליקציה צריך Premium).
2. מוסיפים Redirect URI: הכתובת המדויקת של המשחק, למשל `https://zigoman.github.io/timeliner/`, ולפיתוח `http://127.0.0.1:5173/`.
3. ב-User Management מוסיפים את חשבונות ה-Spotify של מי שיייבא פלייליסטים.
4. מדביקים את ה-Client ID בהגדרות החיבור בחלון הייבוא, או ב-`.env.local` כ-`VITE_SPOTIFY_CLIENT_ID`.

מגבלות של Spotify לאפליקציה במצב פיתוח (מאז פברואר 2026): אפשר לקרוא רק פלייליסטים שהמשתמש יצר או שותף בהם, ואין קטעי preview.

### Apple Music

דורש חשבון Apple Developer. יוצרים MusicKit key (קובץ `.p8`, לא להעלות ל-Git) ומייצרים אסימון:

```bash
node scripts/apple-token.mjs --key AuthKey_XXXX.p8 --kid KEY_ID --team TEAM_ID --origin https://zigoman.github.io --days 180
```

מדביקים את האסימון בהגדרות החיבור, או ב-`.env.local` כ-`VITE_APPLE_DEVELOPER_TOKEN`. האסימון תקף עד חצי שנה, ו-`--origin` מגביל אותו לאתר שלכם. פלייליסט אישי צריך להיות משותף (Share) כדי שאפשר יהיה לקרוא אותו.

### תנאי שימוש

קטעי ה-preview והנתונים שייכים ל-Spotify ול-Apple ולבעלי הזכויות, וכפופים לתנאי השימוש שלהם, שמגבילים שימוש במשחקים ובחידונים. בדקו אותם לפני פרסום ציבורי.
