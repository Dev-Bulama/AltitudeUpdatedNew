// The feelings staff can give a book, and the book finder asks about.
export const MOODS = { calm: ['Calm', 'Slow me down'], hopeful: ['Hopeful', 'Lift me up'], braver: ['Braver', 'Push me to begin'], comforted: ['Comforted', 'Keep me company'], curious: ['Curious', 'Teach me something'], moved: ['Moved', 'Stay with me after'] };
// Hours a reader or listener would need. Reading is counted at 40 pages an hour.
export const TIMES = { short: ['A few evenings', 'Up to 5 hours', 0, 5], week: ['A week or two', '5 to 9 hours', 5, 9], long: ['As long as it takes', 'Over 9 hours', 9, Infinity] };
export const WAYS = { read: ['Read', 'In print or on a screen'], listen: ['Listen', 'As an audiobook'] };
export const hoursFor = (book, way) => { const f = (t) => book.formats.find((x) => x.type === t); const pages = f('physical')?.pages || f('ebook')?.pages, minutes = f('audiobook')?.duration_minutes; return way === 'listen' ? (minutes ? minutes / 60 : null) : pages ? pages / 40 : null; };
