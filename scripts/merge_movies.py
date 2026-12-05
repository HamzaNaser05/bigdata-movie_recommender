"""Merge MovieLens movies.csv + links.csv with the TMDB data into one enriched movies file.

Safe by design:
  - never modifies the input files
  - checks every input file and column before doing anything
  - writes to a temporary file, verifies it, then swaps it in (no half-written output)

Usage (from the project root, inside the venv):
    pip install pandas
    python scripts/merge_movies.py

Inputs:  data/raw/movies.csv, data/raw/links.csv, data/tmdb/movies_tmdb.jsonl
Output:  data/processed/movies_enriched.jsonl (one movie per line)
"""
import json
import os
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
MOVIES_CSV = ROOT / "data/raw/movies.csv"
LINKS_CSV = ROOT / "data/raw/links.csv"
TMDB_JSONL = ROOT / "data/tmdb/movies_tmdb.jsonl"
OUT_FILE = ROOT / "data/processed/movies_enriched.jsonl"
TMP_FILE = OUT_FILE.with_suffix(".jsonl.tmp")

TMDB_FIELDS = ["overview", "release_date", "vote_average", "poster_path", "backdrop_path", "cast"]


def fail(msg):
    sys.exit(f"ERROR: {msg}")


def require(path, columns, df):
    missing = [c for c in columns if c not in df.columns]
    if missing:
        fail(f"{path.name} is missing columns: {missing}")


# 1. Check the input files exist
for p in (MOVIES_CSV, LINKS_CSV, TMDB_JSONL):
    if not p.exists():
        fail(f"can't find {p.relative_to(ROOT)}")

# 2. Load MovieLens movies + links (links gives every movie its tmdbId)
movies = pd.read_csv(MOVIES_CSV)
require(MOVIES_CSV, ["movieId", "title", "genres"], movies)
links = pd.read_csv(LINKS_CSV, usecols=["movieId", "tmdbId"])
if movies["movieId"].duplicated().any():
    fail("movies.csv has duplicate movieId values")
print(f"movies.csv: {len(movies)} movies")

# 3. Clean title, year and genres
movies["year"] = movies["title"].str.extract(r"\((\d{4})\)\s*$")[0].astype("Int64")
movies["title"] = movies["title"].str.replace(r"\s*\(\d{4}\)\s*$", "", regex=True).str.strip()
movies["genres"] = movies["genres"].apply(
    lambda g: [] if g == "(no genres listed)" else g.split("|")
)
movies = movies.merge(links.drop_duplicates("movieId"), on="movieId", how="left")
movies["tmdbId"] = movies["tmdbId"].astype("Int64")

# 4. Load TMDB data: keep found movies, only the new fields, one row per movie
tmdb = pd.read_json(TMDB_JSONL, lines=True)
require(TMDB_JSONL, ["movieId"], tmdb)
if "not_found" in tmdb.columns:
    tmdb = tmdb[tmdb["not_found"] != True]
for col in TMDB_FIELDS:
    if col not in tmdb.columns:
        tmdb[col] = None
tmdb = tmdb[["movieId"] + TMDB_FIELDS].drop_duplicates("movieId", keep="last")
print(f"TMDB: {len(tmdb)} movies with details")

# 5. Left join on movieId: every MovieLens movie is kept
merged = movies.merge(tmdb, on="movieId", how="left")
if len(merged) != len(movies):
    fail(f"row count changed during the merge ({len(movies)} -> {len(merged)})")

# 6. Write to a temp file first
OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
clean = merged.astype(object).where(merged.notna(), None)  # NaN -> null
with open(TMP_FILE, "w", encoding="utf-8") as f:
    for row in clean.to_dict(orient="records"):
        f.write(json.dumps(row, ensure_ascii=False) + "\n")

# 7. Verify the temp file, then swap it in
with open(TMP_FILE, encoding="utf-8") as f:
    written = sum(1 for _ in f)
if written != len(movies):
    TMP_FILE.unlink()
    fail(f"wrote {written} lines but expected {len(movies)}; output not replaced")
os.replace(TMP_FILE, OUT_FILE)

no_details = merged["overview"].isna().sum()
no_image = merged["backdrop_path"].isna().sum()
print(f"Saved {len(merged)} movies to {OUT_FILE.relative_to(ROOT)}")
print(f"  without TMDB details: {no_details}")
print(f"  without backdrop image: {no_image}")
