# Decisions

| # | Decision | Why |
|---|---|---|
| 1 | Compiled CSS and JS are committed, and `npm run build` skips when sources are unchanged | A host that omits devDependencies, or cannot run esbuild or Tailwind, still deploys. A test fails if the committed files are stale |
| 2 | Production packages are pure JavaScript only | Removes native build and glibc mismatches as a cause of failed deploys |
| 3 | No top-level `await` on the server | Some hosts load the entry file with `require()`, which rejects such modules |
| 4 | Helmet 8, not 9 | Version 9 requires Node 22. Version 8 also runs on Node 20 if that is selected by mistake |
| 5 | Header uses the logo's own mark and wordmark, cropped and set side by side | The stacked logo is unreadable at header height. No pixels were redrawn. The footer uses the full stacked logo |
| 6 | Header, hero, reviews and footer stay dark in both themes | Gold on white is faint. On the dark surface the logo reads as designed |
| 7 | Plus Jakarta Sans replaced Figtree | Figtree has no ₦ character |
| 8 | Theme follows the device until the visitor chooses, then a cookie remembers it | The server can render the right theme with no flash |
| 9 | 3D posters are rendered from the same scene as the live book | The change from image to 3D is not noticeable |
| 10 | Slow devices drop back from 3D to the poster | Measured from the first 60 frames |
| 11 | Hero cover opens a little on scroll, fully on tap or with the "Open the book" button | The button gives keyboard users the same feature |
| 12 | Links to later batches open a "Still being shelved" page | No dead ends during review. The list shrinks each batch |
| 13 | The newsletter form validates but stores nothing | Consent and email arrive in Phase 5. The message says so |
| 14 | Author portraits are illustrations, and journal images are renders of the demo books | No stock photos and no real people |
