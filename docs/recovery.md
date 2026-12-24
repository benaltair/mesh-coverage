# Community report recovery

Use the revision journal to review an edit or roll back abuse. Use a snapshot if the live data or journal is missing. Recovery is an operator task. The public Worker exposes no history or restore endpoint.

## What is saved

| Record | When | Retention |
| --- | --- | --- |
| D1 antenna_revisions | Baseline and every committed publication, undo, restore or deletion | No automatic expiry |
| KV community-v1/changes | Next 15-minute check after the set of public reports changes | 14 days |
| KV community-v1/daily | First successful check of the day | 14 days |
| KV community-v1/weekly | First successful check of the week starting Monday | 42 days |
| KV community-v1/monthly | First successful check of the calendar month | 400 days |

The extra days cover irregular month lengths and provide overlap. Dates follow the timeline’s UTC−7 boundary. Each snapshot contains all current public reports, including reports for missing or relocated repeaters. The D1 journal records each individual edit even when several happen between polls. The initial baseline carries each existing report’s own timestamp. It cannot recreate edits overwritten before the migration.

Each report stores the station ID, height, original coordinates, optional refined pin and a version timestamp. Neither the journal nor the KV copies include network addresses, rate-limit identifiers, undo secrets, local previews or imported measurements. The journal cannot identify the person behind an edit.

The map’s raw directory remains separate. Its end-of-day KV copies use 14 days, 42 days for Mondays and 400 days for the first of the month. D1 coverage_days retains daily map snapshots. A moderation rollback does not rewrite past daily archives. The next scheduled refresh reflects the corrected report.

## Review and undo

Use the existing Cloudflare connection to inspect D1, or run the following commands in the project with the local deployment configuration and a scoped CLOUDFLARE_API_TOKEN supplied through the environment. D1 read is sufficient for review, D1 edit is required to apply. KV read is sufficient to list and download copies. Keep exports under the ignored private directory.

```sh
npm run community -- history
npm run community -- history 0123456789ABCDEF
npm run community -- undo 41 42 45
```

The numbers above are example revision IDs. The preview shows the old and proposed values by station. Select all the unwanted revisions at the end of each affected station’s history. Edits to other stations are independent. If a newer unselected edit exists on the same station, the tool stops. Review it before acting. To preserve part of a later valid edit, use the normal map editor to publish just the intended correction.

After reviewing the preview, repeat the same command with `--apply` and inspect history again.

```sh
npm run community -- undo 41 42 45 --apply
npm run community -- history
```

Each station is a separate guarded write. A conflicting version stops the run. Previously successful stations stay restored. Review the new journal rows before retrying. Undoing the first report resets the station to the assumed height and original position. A baseline cannot be undone. Each restore receives a fresh version, clears old undo credentials, preserves publishing limits and adds a new restore revision. That revision can itself be undone.

## Recover from a snapshot

```sh
npm run community -- backups
mkdir -p private/recovery
umask 077
npm run --silent community -- download community-v1/monthly/2026-12 > private/recovery/month.json
npm run community -- restore 0123456789ABCDEF 45 --snapshot private/recovery/month.json
```

Substitute an actual key, the station ID and its latest journal revision. Use 0 only when both the current report and that station’s journal are absent. Review the proposed change before adding `--apply`. Only a station present in the copy can be restored. A missing entry never authorizes removal. The normal location and height rules still apply. Check the site on the map after the next browser refresh.

For a read-only offline preview, export `SELECT id,station,kind,changed,metres,lon,lat,pin FROM antenna_revisions ORDER BY id` as a complete JSON array. Add `--journal private/recovery/revisions.json` to history, undo or restore. Offline previews cannot write.

## Wider incidents

If D1 is lost, check [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) first. It covers seven days on Workers Free and thirty days on Workers Paid. A database-wide rewind affects unrelated edits too. Preserve the current state and review that impact first. If rebuilding an empty database, apply the migrations in order, check the journal triggers and restore the reviewed stations from KV.

D1 and KV are separate stores in one Cloudflare account. Losing the entire account could affect both. Keep sensitive exports out of Git. For an independent copy, download a snapshot and export the journal to access-controlled storage outside Cloudflare.
