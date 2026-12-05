# Cloud backup (`lib/googleDrive.ts`) reference

Moved out of `CLAUDE.md`.

## Why Drive, and the scope

- **Each user's backup lives in their own Google Drive** — works for every user
  without us hosting, paying for, or being responsible for anyone's data. A
  default endpoint on our own backend was considered and rejected; don't
  reintroduce one.
- **Scope is `drive.file`**: the app sees only the file it created, which keeps
  the project out of Google's OAuth verification (`drive`/`drive.appdata` are
  sensitive). Widening it is not a small change.
- `CLIENT_ID` is empty in the repo and the card degrades to a note. It's public
  by design, so committing a real one is fine.

## Format

- **Manual push/pull, never automatic.** Drive uploads exactly the blob
  `serializeBackup` writes to a file and restores through the same
  `readBackupBlob` + `parseBackup` + replace path. One format, one pair of
  functions.
- **Gzipped JSON, but reading sniffs** the gzip magic bytes and falls back to
  plain JSON, so older backups and pushes from un-updated devices still restore.
- **The Drive file stays named `kanjii-backup.json`** even though it's gzip — the
  name is `findFile`'s lookup key; renaming it hides every existing backup and
  invites a push that orphans the real one. The *downloaded* file is `.json.gz`.
- **The multipart upload body must stay a `Blob`.** As a string it re-encodes
  bytes above 0x7f and uploads corrupt, silently.

## Tokens

- **Tokens last an hour and are persisted in `kanjii:cloud`.** Memory-only
  dropped the connection on every refresh, and silent re-auth needs a hidden
  Google iframe that cookie partitioning often blocks. The storage cache *is* the
  token state — no module-level copy.
- **Nothing may request a token except a button press.** `prompt: ""` falls back
  to a popup when Google can't reuse a session, so auto-reconnect on mount threw
  login windows at people opening Settings. The silent retry lives in
  `accessToken()`, reached only from Back up / Restore; the GSI script isn't
  fetched until then.
- **Token requests share one in-flight promise.** StrictMode double-invokes the
  reconnect effect; a rejecting "one at a time" guard marked the app disconnected
  while a valid token arrived.

## Guards and state

- Push warns when `remote.exportedAt > lastSyncedAt` (overwriting a backup this
  device never pulled). The only stale-push guard; don't drop it.
- `exportedAt` is mirrored into the Drive file's `appProperties` so the check
  reads the listing instead of downloading the backup.
- Sync state lives in `kanjii:cloud`, **not** `kanjii:settings` — settings are
  replaced on restore; `connected`/`lastSyncedAt` are device-local.

## Why no autosync

Don't add it without building a merge first. Nothing merges today, so safety
rests on every transfer being user-initiated. Blockers:

- `progress` is `Record<char, status>` with no timestamps (a winner would have to
  come from the newest `KanjiEvent` per char).
- `mergeVocab` prefers *existing* srs — the wrong merge for sync.
- Deletes have no tombstones, so they'd resurrect.
- Browser OAuth gives no refresh token; after an hour renewal may need a popup,
  and a popup needs a user gesture. Persisting the token doesn't change that.
