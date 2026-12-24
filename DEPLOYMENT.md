# Deploying to Hostinger hPanel

Covers the Phase 1 preview. Database, storage, cron, email and webhook steps are added as those phases land.

## Before you push
```bash
npm test
```
```bash
npm run check:deploy
```

## Web App settings

| Setting | Value |
|---|---|
| Framework | Express |
| Node version | 22 |
| Root directory | the repository root |
| Build command | `npm run build` (or leave empty; both work) |
| Output directory | leave empty |
| Entry file | `server.js` |
| Start command | `npm start` |
| `NODE_ENV` | `production` |
| `APP_URL` | `https://your-domain`, once SSL is active |

Do **not** set `PORT`. Hostinger supplies it. Do not add PM2 or cluster mode: Hostinger manages the process.

## Check it
Open `/health`. It should show `{"status":"ok"}`. Then open the home page.

## If something goes wrong

| You see | Likely cause | Do this |
|---|---|---|
| 503 | The app is not running, or the plan reached its process or memory limit | Read the runtime log in the dashboard. Confirm the entry file is `server.js` and Node is 22. Check resource usage. Restart |
| 403 | The domain points at an empty folder, not at the Web App | Check that the domain is attached to the Node.js app and that no old `public_html` site or `.htaccess` is in the way |
| Build failed | Wrong root directory, or `package-lock.json` missing | Point the root at the folder holding `package.json`. Commit the lock file |
| Page has no styling | `public/build` was not committed | Run `npm run build`, commit, push |
