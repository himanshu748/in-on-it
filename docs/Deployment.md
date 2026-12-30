# Running a private listener

Choose the smallest environment that answers your question. The released source contains the synthetic example library and its prepared files. It excludes all account settings, runtime caches, personal imports and model weights.

| Environment | What actually runs |
| --- | --- |
| Standalone HTML | A self-contained replay of fictional films, local interaction rules and prepared search scores. No accounts or network calls. |
| Web preview | Static files with relative paths, requested as needed. No service calls, owner controls or real access checks. |
| Clean Node installation | A loopback server with the sample library, real media range requests, controls, search rules and in-session voice-note receipts. No external services are required. |
| Mac with inference | A private personal inbox, CLIP comparisons, optional Florence-2 suggestions, E5, FFmpeg, macOS system speech, local recordings and a teachable album. |
| Connected Fly Sprite | A persistent service with Box file revisions, Deepgram transcription and narration, Pinecone image and text retrieval, and optional WorkOS staging authentication. |

## Web preview

With the project dependencies and FFmpeg installed, run `npm run build:site`. This packages only the example kit. It copies the AAC track from the original wedding MP4 into an audio-only file and emits separate media with filenames derived from each file’s contents. The index includes the styling, fonts, player and the fictional text. All example files, even the demo note, are readable by anyone with the static files. Never replace them with a private archive.

```sh
npm run test:site
python3 scripts/release.py ../In-On-It-Web.zip --site
python3 -m http.server 8189 --bind 127.0.0.1 --directory dist/site
```

Open [the local static preview](http://127.0.0.1:8189/). The test uses its own temporary loopback server with partial media requests and a nested path. It checks the asset hashes, decodes the opening audio, follows the story, checks which network requests occur and tries four direct links with JavaScript off. The ZIP includes the HTML and exactly the assets referenced by this build. It excludes obsolete files left over in the build directory.

Use a static host with byte ranges, correct MP4, M4A, WAV, text and WebVTT types, and an index document served from a directory URL ending in a slash. There is no backend or analytics script in this edition. Its noindex request is a search preference. It does not restrict access. The single-file build is the easiest way to open the demo directly from disk.

## Local preparation

Use Node 22.12+ and npm. Start from the source root. Commands assume a Unix shell. The optional media setup uses curl, FFmpeg and Python 3.12 via uv or a local Python installation. The helper installs an imageio-ffmpeg binary inside the project if no FFmpeg is found.

```sh
npm ci --ignore-scripts
npm run check
npm run setup
npm run doctor
npm start
```

`npm run setup` downloads [pinned files](../scripts/models.json) and checks each size and SHA-256 digest. It takes about 502 MB of model downloads in addition to the Python environment. Leave room for decoded frames, exports and input copies. The default URL is [the listening route](http://127.0.0.1:8492/#listen). Run the server from this directory. Restart after changing settings in [the example environment](../.env.example).

The default loopback installation assumes one trusted user of the machine. Any browser on that machine with access to this port can select the local listener. Treat it like a personal desktop app. Use a clean data directory and `LOCAL_INBOX=0 WATCH_INBOX=0 npm start` for a tour without local owner controls. A tour never grants access to a WorkOS identity.

### Data on disk

The default data directory is `private/`. Set `DATA_DIR` before starting to use another directory. The agent keeps working inputs, editions, cached voice, settings, reviewed images, recording files and search state. **Forgetting a picture only stops future matches.** It leaves previously created films, input copies and downloads intact. Stop the server before moving or archiving its data. Do not put runtime files in a public repository or ship them with a demo.

- `private/inbox` accepts MP4 and MOV. Finish copying before opening the player. The watcher checks up to 25 matching filenames per scan while running.
- `WATCH_INBOX=0` turns off the local filesystem watcher. The Box watcher is controlled separately.
- In local mode the model code runs on this computer. No cloud speech recognition is assumed. On macOS the system voice reads newly approved lines. The example films use existing narration.
- In connected mode Box receives the source and described copies, Deepgram processes the audio or supplied words, and Pinecone receives search documents and embeddings. A spoken query can use permitted names as recognition hints. WorkOS processes identity and authorization. Use dedicated accounts and synthetic data to evaluate this prototype. A local permission change cannot retract media a recipient has already downloaded.

## Fly Sprite

The [Hack-mas brief](https://fly.io/hackmas/) asks for a personal agent running on a Sprite using at least one connector. Three services use the [Sprites connector gateway](https://docs.fly.io/sprites/sprites-2/connectors). WorkOS is a separate integration. No partner keys are embedded in the source.

This recipe is for a **fresh, already owned Sprite** with an authenticated flyctl, Node, curl and uv or Python 3.12 available. Keep the service private. Review compute, storage and provider allowances before running connected tests. Connecting services, requesting an index, rendering a video or leaving a service awake can consume quota. The deployment helper does not create a Sprite, change billing, or expose a public port.

1. Connect Box with folder, file, download, upload and version support, Deepgram with listening and speech synthesis, and Pinecone with Documents operations. The server discovers them at startup using `sprite-env connectors find`. Restart after changing connections.
2. From a clean source copy, set `SPRITE_NAME` to the target, then run the following. The helper refuses to replace an existing application directory. Use a fresh service name space.
   
   ```sh
   bash scripts/deploy-private.sh "$SPRITE_NAME"
   flyctl sprites proxy -s "$SPRITE_NAME" 8787:8787
   ```

3. In a separate shell **inside the Sprite**, use the working directory and variables below. The service configuration includes the same data and model locations. The default index is `in-on-it`. Its schema uses a full-text `body` and a 512-dimensional cosine `embedding`. The Pinecone Documents API version is `2026-10`. If no such index exists, `node scripts/connectors.mjs --create-index` explicitly requests one after you have checked your plan.

   ```sh
   cd /home/sprite/in-on-it
   export SPRITES_MODE=1 DATA_DIR="$PWD/data" PORT=8787
   export APP_ORIGIN=http://127.0.0.1:8787
   node scripts/connectors.mjs
   node scripts/prepare.mjs --sprite
   ```

   The preparation step creates or updates the fictional films in the app-owned Box folder and prepares real service outputs. The four samples can play from the bundle before this step, so playback alone is insufficient evidence of connected processing. See `data/proofs/` after the run.

4. To turn on revision checks, run `node scripts/folder-test.mjs --start`. This also enables processing and sets timing to “during”. Use `node scripts/folder-test.mjs --stop` to turn off Box polling. The service checks at startup and every 90 seconds **while the Sprite is awake**. There is no scheduled wake or uptime guarantee. The proxy points to [the private listener](http://127.0.0.1:8787/#listen).

Box creates `In On It · <suffix>` with `01 · Incoming` and `02 · Described`. Only the app folder is scanned. Keep a test inbox small, with up to 20 matching videos. Inputs that need review are withheld. Source files are read separately from exported movies and scripts. A changed input can produce a new version. Old Box versions remain subject to the account’s own retention and sharing settings.

## WorkOS staging

The SDK integration only accepts test configuration. Keep settings in a private, owner-readable file, `.env` for the local server or `data/auth.env` on the Sprite. Supply them through a trusted configuration channel. They do not belong in the source copy.

- Set `WORKOS_CLIENT_ID` and `WORKOS_API_KEY` for the test environment and a random `COOKIE_PASSWORD` of at least 32 characters. Use the exact `APP_ORIGIN`. Register that origin plus `/callback` in AuthKit. The default local callback is `http://127.0.0.1:8492/callback` and the tunnel callback uses port 8787.
- Configure the FGA resource type `ioi-recording`, permission `ioi-recording:listen` and role `ioi-listener` with that permission on a resource. The [staging exercise](../scripts/verify-access.mjs) shows how a resource is derived from an organization, a note ID and the exact revision, and how a role is granted to an active membership.
- Only an explicitly configured `LISTENER_USER_ID` in `FAMILY_ORG_ID` is an owner in signed-in mode. A recording grant is still required. Set `DEMO_MODE=0` to disable the fictional listener switch. The shared example films are still available. Never substitute confidential media for the example files.
- Restart the service after changes. The [AuthKit session and FGA implementation](../src/auth.mjs) checks access again as media is requested. No production authentication or public hosting is configured by this guide.

## Connected verification

In the private Sprite shell, using the variables above, run these only against dedicated staging services.

```sh
node scripts/verify-retrieval.mjs --fixtures
node scripts/verify-box.mjs --fixtures
node --env-file=data/auth.env scripts/verify-access.mjs --staging
```

The retrieval comparison creates and clears synthetic test documents. The Box exercise leaves a versioned fictional file set. The WorkOS check creates a temporary organization, non-delivering test users and a recording grant, verifies withdrawal, then cleans up the test objects. Check the `stagingCleaned` result. Run `npm run proof:mic` on the Mac with the proxy on port 8787 for the Chrome synthetic microphone exercise. No physical microphone is used by that test.

Use `python3 scripts/release.py ../In-On-It-Source.zip` to create a distribution from a clean source tree. The packer uses a fixed list of source folders and checks text files and extracted bytes. Always review the contents and any new recordings before distributing a copy.
