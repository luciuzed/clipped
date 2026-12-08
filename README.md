<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/wordmark-dark.svg">
    <img src="frontend/public/wordmark.svg" width="175" alt="Clipped">
  </picture>
</h1>

<p align="center"><em>Upload, edit, and share video clips from your own server.</em></p>

<p align="center">
  <a href="https://hub.docker.com/r/luciuzed/clipped/tags"><img src="https://img.shields.io/badge/Docker_Hub-luciuzed%2Fclipped-2496ED?style=flat-square&amp;logo=docker&amp;logoColor=white" alt="Docker Hub image"></a>
  <a href="#installation"><img src="https://img.shields.io/badge/Install-Docker_Compose-386BED?style=flat-square" alt="Install with Docker Compose"></a>
  <a href="CONTRIBUTING.md"><img src="https://img.shields.io/badge/Contribute-Local_setup-386BED?style=flat-square&amp;logo=github&amp;logoColor=white" alt="Contributing to Clipped"></a>
</p>

<p align="center"><img src="docs/images/clipped-overview.jpg" width="1200" alt="Clipped's dark-mode video editor and clip library"></p>

## About Clipped

Clipped is a self-hosted video library and editor. Upload a recording, cut out the parts you want to keep and share a watch link. Your original stays on your server, so you can change the edit or restore the full recording.

For example, split a match into highlights, crop a clip for a phone screen and add it to a public group. Viewers can move between the shared clips without signing in. Private clips stay out of the public list.

<br>

## Built with

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-43853D?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-20232A?style=for-the-badge&logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169A0?style=for-the-badge&logo=postgresql&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-286B24?style=for-the-badge&logo=ffmpeg&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-187DC5?style=for-the-badge&logo=docker&logoColor=white)

Fastify serves the React app and API on one port. Uploads use tus so you can resume a transfer. PostgreSQL stores workspace data and queues jobs with pg-boss. FFmpeg prepares playback files, thumbnails and saved edits.

<br>

## Installation

Choose one method. Both production Compose files run PostgreSQL 17 and Clipped on [port 3000](http://localhost:3000). They share the same volume names and settings. Use Docker with Compose 2.24.4 or later.

The default port mapping accepts network connections. For access from this computer only, change it to `"127.0.0.1:3000:3000"`. For access from other devices, set `PUBLIC_URL` to the address those devices use.

<details>
<summary><strong>Docker Compose with the Docker Hub image</strong></summary>

Save [compose.yml](compose.yml) in a new folder and open a terminal there. Docker pulls [luciuzed/clipped:latest](https://hub.docker.com/r/luciuzed/clipped/tags), which includes FFmpeg and FFprobe.

Create two files next to `compose.yml` and fill in the blanks in a text editor.

**`.env.database`**

```env
POSTGRES_PASSWORD=
CLIPPED_DB_PASSWORD=
```

**`.env.production`**

```env
PUBLIC_URL=http://localhost:3000
CLIPPED_DB_PASSWORD=
SESSION_SECRET=
```

Use the same `CLIPPED_DB_PASSWORD` in both files. Give `POSTGRES_PASSWORD` and `SESSION_SECRET` their own random values. The session secret must be at least 32 characters long. Set `PUBLIC_URL` to the address you use to open Clipped.

> [!TIP]
> To generate a random password or session secret with OpenSSL, run this command and paste the result after `=`. Run it once for each of the three values.
>
> ```sh
> openssl rand -hex 32
> ```

Keep both files private and reuse them for updates. Start Clipped from the same folder.

```sh
docker compose -f compose.yml up -d --wait
docker compose -f compose.yml logs app
```

Open the latest **First-run setup** link. To stop Clipped, run `docker compose -f compose.yml stop`.

</details>

<details>
<summary><strong>Docker Compose from source</strong></summary>

Download the repository and open a terminal in its root. [docker-compose.yml](docker-compose.yml) builds the app using the [Dockerfile](Dockerfile).

For a new installation, copy the two templates in the project root and open the copies in a text editor.

- Copy [.env.database.example](.env.database.example) to `.env.database`. Fill in `POSTGRES_PASSWORD` and `CLIPPED_DB_PASSWORD` with different random passwords.
- Copy [.env.production.example](.env.production.example) to `.env.production`. Paste the same `CLIPPED_DB_PASSWORD` here, set `SESSION_SECRET` to a separate random value of at least 32 characters and set `PUBLIC_URL` to the address you use to open Clipped.

> [!TIP]
> To generate a random password or session secret with OpenSSL, run this command and paste the result after `=`. Run it once for each of the three values.
>
> ```sh
> openssl rand -hex 32
> ```

Keep both files private and reuse them for updates. Build and start Clipped from the project root.

```sh
docker compose -f docker-compose.yml up -d --build --wait
docker compose -f docker-compose.yml logs app
```

Open the latest **First-run setup** link. To stop the stack, run `docker compose -f docker-compose.yml stop`.

</details>

<details>
<summary><strong>Run locally for development</strong></summary>

Use Node.js 24 or later, npm, PostgreSQL 17, FFmpeg 5.1 or later and FFprobe. Create an empty database owned by your Clipped user. Copy [.env.example](.env.example) to `.env` and set `DATABASE_URL` to its PostgreSQL connection URL. Run these commands from the project root.

```sh
npm install
npm run dev
```

Open the setup link in the terminal. For a containerized development workspace or a local database on port 5434, follow the [development guide](CONTRIBUTING.md#start-a-development-workspace).

</details>

<details>
<summary><strong>Build and run with Node.js</strong></summary>

Use the local prerequisites above. Set `NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET`, `PUBLIC_URL` and a writable `DATA_DIR` for the running service. Use a random value of at least 32 characters for `SESSION_SECRET`. Run the build with development dependencies installed.

```sh
npm ci --include=dev
npm run build
npm start
```

The server binds to loopback by default. Set `HOST` to the interface your proxy connects to. Check [workspace health](http://localhost:3000/api/health) for the database status and instance ID.

</details>

<br>

## First use

1. Open the private **First-run setup** link and create the administrator. The link changes if you restart before completing setup. Registration starts closed.
2. Choose **Upload video** and drop a short recording into the dialog. New uploads default to **Anyone with the link**. Choose **Private** before selecting the file to keep it to yourself.
3. Save the title and description. If the transfer stops, choose **Resume upload** and select the same file. Clipped removes incomplete uploads after 24 hours of inactivity.
4. Once the card shows **Ready**, choose **Play** or **Edit video**. Trim a segment, adjust the crop and choose **Save edits**. The current version stays available while the new one renders.
5. Use **Copy link** on a shared clip and open it in a signed-out browser. Anyone with the URL can forward it. Switching to **Private** blocks future anonymous requests. External services can retain cached previews.

<br>

## Configuration

In Compose, set app options in `.env.production`. The database administrator password stays in `.env.database`. The app uses a separate database role. Changing the password in an environment file alone does not rotate a PostgreSQL password.

| Setting | Default or purpose |
| --- | --- |
| `PUBLIC_URL` | Initial workspace address, including the scheme and port, without a path |
| `SESSION_SECRET` | At least 32 characters in production. Changing it signs everyone out |
| `CLIPPED_DB_PASSWORD` | Password for the Clipped database role. Match it in both files |
| `DATABASE_URL` | Explicit PostgreSQL URL, which takes precedence over the Compose password |
| `MAX_UPLOAD_MB` | 2048 MiB per video |
| `MAX_DURATION_MIN` | 120 minutes per video |
| `DISCORD_EMBED_MAX_MB` | 80 MiB target for inline previews |
| `TRUST_PROXY` | Comma-separated trusted addresses or networks. Empty by default in production |
| `DATA_DIR` | `/data` in Docker or `./data` locally |

The administrator can open **Settings** to allow sign-ups or change the saved public URL. Choose **Check domain** to confirm that the address reaches this workspace, then save. Keep `PUBLIC_URL` in sync. To change the host port, edit the left side of the Compose port mapping.

<details>
<summary><strong>Reverse proxies, Cloudflare Tunnel and Discord</strong></summary>

Point your HTTPS proxy or [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/get-started/) at the app on port 3000. Preserve the public Host header, allow 50 MiB upload chunks and pass through HEAD, PATCH and Range requests. Verify the public URL in **Settings**. A proxy login page can block anonymous viewers and Discord previews.

Use a public HTTPS watch link for Discord. Clipped tries a smaller MP4 for large clips and falls back to a thumbnail if necessary. To check playback with [ClippedBot](https://github.com/luciuzed/clipped-bot), open `/api/watch/SLUG` for a shared clip, append its `videoUrl` to the public origin and use that MP4 address with the bot's playback probe.

</details>

<br>

## Updates and backups

<details>
<summary><strong>Update Clipped</strong></summary>

Wait for transfers and renders to finish and take a backup. Keep the same project name, settings files and volumes. The app applies database migrations on startup.

For the Docker Hub image, run

```sh
docker compose -f compose.yml pull app
docker compose -f compose.yml up -d --wait
```

For a source build, replace the source files and run

```sh
docker compose -f docker-compose.yml up -d --build --wait
```

Open an existing clip and check that it plays.

</details>

<details>
<summary><strong>Back up and restore your workspace</strong></summary>

Keep a matching copy of PostgreSQL, the media files and both private settings files. Run these commands from the install folder with new backup filenames. For a source build, use `-f docker-compose.yml` throughout.

```sh
umask 077
mkdir -p backups
docker compose -f compose.yml stop app
docker compose -f compose.yml exec -T db pg_dump -U postgres -d clipped -Fc > backups/clipped.dump
docker compose -f compose.yml run --rm --no-deps -T --entrypoint tar app -C /data -czf - . > backups/media.tar.gz
docker compose -f compose.yml start app
```

Restore into **empty volumes** using the same release and saved settings. Start the database first.

```sh
docker compose -f compose.yml up -d --wait db
docker compose -f compose.yml exec -T db pg_restore -U postgres -d clipped --no-owner --role=clipped --exit-on-error < backups/clipped.dump
docker compose -f compose.yml run --rm --no-deps -T --entrypoint tar app -C /data -xzf - < backups/media.tar.gz
docker compose -f compose.yml up -d --wait
```

For a local installation, back up the PostgreSQL database, `.env` and the entire media directory together.

</details>

<br>

## Contributing

See [Contributing to Clipped](CONTRIBUTING.md) for development setup, focused tests and bug reports.

## License

[MIT](LICENSE)
