# Phase 2G.3 — Disposable Supabase Validation Evidence

**PR:** [#1 — Fix MangaUpdates ingestion privileges](https://github.com/shafy56/project-epsilon/pull/1)
**Branch:** `fix/manga-total-service-role-grant` @ `efc8be9`
**Migration under test:** `20261210000000_project_epsilon_manga_ingestion.sql`
SHA-256: `767429603282dd044b0b8cac2316cef44b19eb8e9dff53f023c808d6867788a1`

> **Evidence basis:** the outcomes below are the recorded results of the disposable
> Supabase runtime validation completed in GitHub Codespaces, as summarized in
> PR #1. They are recorded test *outcomes*, not independently attached raw logs —
> no transcripts, timestamps, or per-test output files are included in this
> repository. Static verification (hashes, signature/grant diffs, typecheck,
> lint, build) was performed separately and is described in PR #1.

## Migrations applied (disposable database only, in dependency order)

1. `20261208000000_project_epsilon_core.sql`
2. `0001_add_media_title_archiving.sql`
3. `20261208010000_project_epsilon_jikan_catalog_ingestion.sql`
4. `20261209000000_project_epsilon_provider_neutral_ingestion.sql`
5. `20261210000000_project_epsilon_manga_ingestion.sql` (under test)

## Recorded results

### Service-role-only privilege matrix — verified

`epsilon_set_manga_total(uuid, integer)` EXECUTE privilege:

| Role | EXECUTE | Expected |
|---|---|---|
| `anon` | denied | denied ✅ |
| `authenticated` | denied | denied ✅ |
| `service_role` | allowed | allowed ✅ |

### Cross-media rejection — verified

- MangaUpdates provider presented to the **anime** ingestion path: **rejected**
  (no enabled `mangaupdates`/`anime` per-media eligibility).
- Jikan provider presented to the **manga** ingestion path: **rejected**
  (no enabled `jikan`/`manga` per-media eligibility).

### Verified manga addition — verified

- Verified manga library addition (`epsilon_add_verified_manga_to_library`) **succeeded**
  for a trusted, non-archived MangaUpdates manga title.
- Duplicate manga addition **rejected** (already-in-library).

### Ownership isolation and progress — verified

- Cross-user progress update **rejected** (a user cannot update another user's
  manga progress).
- Owner progress update **succeeded**, with progress history recorded.

### Anime/Jikan regression — passed

- Anime/Jikan permission regression checks passed in the disposable validation.
- The PR does not modify anime function bodies, grants, routes, or the Jikan compatibility wrapper.

## Production safety confirmation

- **Production was untouched.** The disposable validation ran against an isolated
  Codespaces Supabase instance only.
- **The migration has NOT been applied to production.** Applying it to production
  requires a separate, explicit approval after review of this evidence.

## Evidence limitations

- No raw test logs, timestamps, or per-test output transcripts are attached to
  this repository; the results above are the recorded outcomes from the
  Codespaces session as summarized in PR #1.
- Static verification performed independently of the Codespaces run: migration
  SHA-256, insertions-only diff for the `epsilon_set_manga_total` fix,
  signature/grant/assertion matrix checks, TypeScript, ESLint, and production
  build (manga library route registered).
