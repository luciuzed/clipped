# Contributing to Clipped

Use a separate checkout and a few short videos you can share. Keep personal uploads, production databases and real setup links out of tests and bug reports.

## Start a development workspace

Use Docker with Compose 2.24.4 or later. The development stack has its own project name, `clipped-dev`. It binds the app to loopback on port 3000 and PostgreSQL to loopback on port 5434.

For a new checkout, copy the templates in the project root and fill in the passwords in a text editor.

- Copy [.env.database.example](.env.database.example) to `.env.database`. Use different random passwords for `POSTGRES_PASSWORD` and `CLIPPED_DB_PASSWORD`.
- Copy [.env.example](.env.example) to `.env`. Paste the same `CLIPPED_DB_PASSWORD` here and leave `LOCAL_DATABASE=true`.

> [!TIP]
> To generate a random password with OpenSSL, run this command and paste the result after `=`. Run it once for each password.
>
> ```sh
> openssl rand -hex 32
> ```

Keep both files private. Changing a password in a file does not update an existing database.

<details>
<summary><strong>Run everything in Docker</strong></summary>

```sh
docker compose -f docker-compose.dev.yml --profile app up -d --build --wait
docker compose -f docker-compose.dev.yml logs app
```

Open the newest **First-run setup** link and create a test administrator. Edit files under `frontend/src`, `backend/src` or `shared` to see changes. Rebuild after changing dependencies or migrations.

```sh
docker compose -f docker-compose.dev.yml --profile app stop
```

</details>

<details>
<summary><strong>Run Node.js locally with PostgreSQL in Docker</strong></summary>

Use Node.js 24 or later, npm, FFmpeg 5.1 or later and FFprobe. Check that both media tools are on your PATH.

```sh
docker compose -f docker-compose.dev.yml up -d --wait db
npm install
npm run dev
```

Open the setup link in the terminal. The app stores media under `data/`. Docker development stores media in a volume. Stick with one approach for each database so its file paths stay valid.

For an existing PostgreSQL database, put its connection URL in `DATABASE_URL` in `.env` and skip the database container. Use a separate empty database owned by the application role.

</details>

Open [Clipped](http://localhost:3000) and check [workspace health](http://localhost:3000/api/health). The backend runs migrations on startup.

## Where to work

| Path | What lives here |
| --- | --- |
| `frontend/src` | React pages, upload dialog, player, editor and styles |
| `backend/src/api.ts` | Workspace setup, sessions, registration and settings |
| `backend/src/videos.ts` and `video-queue.ts` | Resumable transfers and background jobs |
| `backend/src/media.ts` and `edit-media.ts` | FFprobe, encoding and edit rendering |
| `backend/src/groups.ts` and `watch.ts` | Group membership, public pages and media access |
| `backend/migrations` | Ordered PostgreSQL migrations and their journal |
| `shared` | API types and link helpers |

Add new migrations to the journal in order. Leave applied migrations intact and test against both an empty database and a disposable copy with existing clips.

## Check a change

Run these from the root after `npm install`.

```sh
npm test
npm run lint
npm run build
```

To focus on a single file, run `npx tsx --test frontend/src/edit-model.test.ts` or `npx tsx --test backend/test/watch.test.ts`. Keep each test about one behavior. For a save operation, reopen the clip or group and check the result.

For interface changes, check the affected page at desktop and phone widths, switch themes and navigate with the keyboard. For changes that touch uploads, groups or playback, try the following.

1. Interrupt a transfer, select the same file and finish the upload.
2. Open a shared clip while signed out. Make it private and verify its media URL stops working in that session.
3. Add a private clip and a shared clip to a public group. Check the list from another account.
4. Split a segment, adjust the crop with the arrow keys, add audio and save. Reload the editor and revert to the original.

## Report a bug or send a change

Include the installation method, browser, operating system, steps to reproduce, expected result and what happened. For media issues, include the container format, codecs and duration. Remove passwords, cookies, setup tokens, private links and personal media.

Keep pull requests focused. Explain the user-visible change, list the checks you ran and include screenshots for layout changes. Call out migration, storage or configuration changes that affect existing installations.
