#!/usr/bin/env python3
"""Verify Zenodo v7 and stage its documented site collections as Parquet."""
import argparse
import hashlib
import json
import pathlib
import shutil
import subprocess
import tempfile
import zipfile

PUBLISHED_MD5 = "02f85309d966092ea130ca0797aea795"
ARCHIVE_ENTRY = "ThePublicJiraDataset/3. DataDump/mongodump-JiraReposAnon.archive"
SITE_COLLECTIONS = (
    "Apache", "Hyperledger", "IntelDAOS", "JFrog", "Jira", "JiraEcosystem", "MariaDB", "Mindville",
    "Mojang", "MongoDB", "Qt", "RedHat", "Sakai", "SecondLife", "Sonatype", "Spring",
)


def verify(path):
    with path.open("rb") as source:
        digest = hashlib.file_digest(source, "md5").hexdigest()
    if digest != PUBLISHED_MD5:
        raise SystemExit(f"Archive checksum mismatch: {digest}")
    with zipfile.ZipFile(path) as source:
        member = source.getinfo(ARCHIVE_ENTRY)
    print(json.dumps({"archive_md5": digest, "dump_bytes": member.file_size}))


def restore(archive, uri, database):
    # Refuse any restore destination outside a dedicated local Odds database.
    from pymongo import MongoClient
    if not uri.startswith(("mongodb://127.0.0.1:", "mongodb://localhost:")) or not database.startswith("OddsIntake_"):
        raise SystemExit("Use a dedicated local mongod and an OddsIntake_ database.")
    with MongoClient(uri, serverSelectionTimeoutMS=5000) as client:
        if database in client.list_database_names():
            raise SystemExit("The intake database already exists. Choose a new OddsIntake_ name.")
    verify(archive)
    with zipfile.ZipFile(archive) as zipped, zipped.open(ARCHIVE_ENTRY) as source:
        args = ["mongorestore", "--uri", uri, "--archive", "--gzip",
                "--nsFrom", "JiraReposAnon.*", "--nsTo", f"{database}.*"]
        with subprocess.Popen(args, stdin=subprocess.PIPE) as restore_process:
            try:
                shutil.copyfileobj(source, restore_process.stdin, length=1024 * 1024)
            finally:
                restore_process.stdin.close()
            if restore_process.wait() != 0:
                raise SystemExit("mongorestore did not complete.")


def stage(uri, database, output):
    import duckdb
    output.mkdir(parents=True, exist_ok=True)
    counts = {}
    with duckdb.connect() as db, tempfile.TemporaryDirectory(dir=output) as temporary:
        path = pathlib.Path(temporary) / "issues.jsonl"
        for site in SITE_COLLECTIONS:
            output_file = output / (site.lower() + ".parquet")
            if output_file.exists():
                raise SystemExit(f"Will not overwrite {output_file}")
            subprocess.run(["mongoexport", "--uri", uri, "--db", database, "--collection", site,
                            "--out", str(path), "--query", '{"id":{"$exists":true}}'], check=True)
            query = """SELECT CAST(id AS VARCHAR) AS issue_id, CAST(key AS VARCHAR) AS issue_key,
              fields, changelog FROM read_json(?, format='newline_delimited',
              columns={id:'VARCHAR', key:'VARCHAR', fields:'JSON', changelog:'JSON'})"""
            if path.stat().st_size:
                parquet = db.sql(query, params=[str(path)])
                counts[site] = parquet.count("*").fetchone()[0]
                parquet.write_parquet(str(output_file), compression="ZSTD")
            else:
                counts[site] = 0
            path.unlink()
    (output / "intake-counts.json").write_text(json.dumps(counts, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    checksum = sub.add_parser("verify")
    checksum.add_argument("archive", type=pathlib.Path)
    store = sub.add_parser("restore")
    store.add_argument("archive", type=pathlib.Path)
    normalize = sub.add_parser("parquet")
    normalize.add_argument("output", type=pathlib.Path)
    for command in (store, normalize):
        command.add_argument("--uri", default="mongodb://127.0.0.1:47109")
        command.add_argument("--database", default="OddsIntake_V7")
    args = parser.parse_args()
    if args.command == "verify":
        verify(args.archive)
    elif args.command == "restore":
        restore(args.archive, args.uri, args.database)
    else:
        stage(args.uri, args.database, args.output)


if __name__ == "__main__":
    main()
