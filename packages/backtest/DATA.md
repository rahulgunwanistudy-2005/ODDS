# Dataset intake

Montgomery, Lüders and Maalej, The Public Jira Dataset, version 7, 2025-06-23. CC BY 4.0. Cite the specific version, DOI 10.5281/zenodo.15719919, alongside the series DOI 10.5281/zenodo.5882881. The downloadable archive is about 5.8 GB and publishes MD5 `02f85309d966092ea130ca0797aea795`. Modification consists of filtering, remapping identifiers, masking evidence and reconstructing as-of snapshots.

No qualifying import or evaluation is included. Current Jira version state, date and version lists cannot by themselves establish the timestamp a version actually released, or the historical date on which a deadline was set. Source-to-normalized mapping must demonstrate those fields against the restored schema before accepting a version cohort. Track omissions by site and cause. 

## Observed schema

The ZIP directory lists a single gzip-compressed MongoDB archive under `3. DataDump/`. The embedded README documents about 60 GB after the restore. The BSON prelude lists 16 collections under `JiraReposAnon`, one per public Jira site. In a bounded sample from the `Jira` collection, issue documents contained `id`, `key`, `fields` and `changelog`. The latter contains `startAt`, `maxResults`, `total` and `histories`. Match the total to the actual history count before using it. BSON tools can encode counts as extended JSON `$numberInt` objects.

The sample showed `fields.duedate`, `fields.comments` as an array, `fields.issuelinks`, `fields.fixVersions` and `fields.versions`. Entries in `fields.versions` exposed a `releaseDate` field and a current `released` flag. This does not establish the actual release timestamp. Verify full version and issue chronology against the complete archive and an attributable event source. The complete archive has not been checksum-verified or restored. The download timed out; a resumable partial file remains in the ignored `eval/data/` directory.

## Reproduction

1. Download the archive from the Zenodo record into `eval/data/public-jira-v7.zip`.
2. Verify with `python3 packages/backtest/src/intake.py verify eval/data/public-jira-v7.zip`.
3. Start an isolated local `mongod` on port 47109. Run intake `restore` with Python `pymongo` installed, then intake `parquet eval/data/parquet` with `duckdb` installed. The restore refuses an existing Odds intake database.
4. Prepare timestamped site facts as documented by `factSchema` in `src/extract.ts`, then run `npm run evaluate:extract -- eval/data/facts.jsonl eval/data/cases.jsonl` to apply the eligibility and resolution rules. Record raw source provenance, observation boundaries and exclusion counts. Use source-verified chronology for resolved times and snapshots. Parquet staging alone does not produce those cases.
5. After the exact protocol has been committed, run `npm run evaluate -- requests eval/data/cases.jsonl`. The offline context client requires an API credential and an explicit maximum USD budget. Run it with `npm run evaluate:context -- eval/data/context-requests.json eval/data/context-cache.json MAX_USD`.
6. Run `npm run evaluate -- report eval/data/cases.jsonl eval/data/context-cache.json`. This writes the proof once and exports suitably attributed replay episodes if at least six qualified version questions are available. Maintain a separate Forge parity protocol and recorded run before making platform equivalence claims.

## Outside-view data

The published result uses a second source, collected on 22 December 2026 with `src/collect.ts` from the public REST APIs of `issues.apache.org/jira` (8,777 issues with a due date) and `jira.mongodb.org` (451). Each record keeps the project key, timestamps, status changes and due-date changes. Names, comments and issue text are not requested or are dropped before saving. The raw files stay out of the repository. Their SHA-256 digests, collection times and exclusion counts are in `eval/results/proof.json`.
