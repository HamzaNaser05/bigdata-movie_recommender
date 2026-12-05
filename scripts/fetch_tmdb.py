"""Download TMDB metadata for every movie in MovieLens links.csv.

Reads TMDB_API_KEY from the .env file in the project root (or from the environment).

Usage (from the project root):
    pip install requests
    python scripts/fetch_tmdb.py
    python scripts/fetch_tmdb.py data/raw/links_test.csv data/tmdb/test.jsonl   # small test

Output: JSON Lines (one movie per line), ready for Spark: spark.read.json("data/tmdb/")
Safe to stop (Ctrl+C) and re-run: movies already saved are skipped.
"""
import csv
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent


def load_env(path):
    """Tiny .env reader, so no extra package is needed."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ[key.strip()] = value.strip().strip('"').strip("'")  # .env wins over the terminal


load_env(ROOT / ".env")

API_KEY = os.environ.get("TMDB_API_KEY")
if not API_KEY or API_KEY == "your_key_here":
    sys.exit("TMDB_API_KEY is missing. Put it in the .env file in the project root.")

LINKS_CSV = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data/raw/links.csv"
OUT_FILE = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "data/tmdb/movies_tmdb.jsonl"
WORKERS = 8          # parallel requests
MAX_PER_SEC = 30     # stay under TMDB's limit (about 40-50/s)

session = requests.Session()


def fetch(movie_id, tmdb_id):
    url = f"https://api.themoviedb.org/3/movie/{tmdb_id}"
    params = {"api_key": API_KEY, "append_to_response": "credits"}
    for attempt in range(5):
        try:
            r = session.get(url, params=params, timeout=15)
        except requests.RequestException:
            time.sleep(2 ** attempt)
            continue
        if r.status_code == 200:
            d = r.json()
            return {
                "movieId": movie_id,
                "tmdbId": tmdb_id,
                "title": d.get("title"),
                "overview": d.get("overview"),
                "release_date": d.get("release_date"),
                "genres": [g["name"] for g in d.get("genres", [])],
                "vote_average": d.get("vote_average"),
                "poster_path": d.get("poster_path"),
                "backdrop_path": d.get("backdrop_path"),
                "cast": [c["name"] for c in d.get("credits", {}).get("cast", [])[:10]],
            }
        if r.status_code == 401:
            sys.exit("TMDB rejected the API key (401). Check TMDB_API_KEY in .env.")
        if r.status_code == 404:
            return {"movieId": movie_id, "tmdbId": tmdb_id, "not_found": True}
        if r.status_code == 429:
            time.sleep(int(r.headers.get("Retry-After", 2)))
            continue
        time.sleep(2 ** attempt)
    return None  # gave up, retried on the next run


def main():
    if not LINKS_CSV.exists():
        sys.exit(f"Can't find {LINKS_CSV}. Download MovieLens into data/raw/ first.")
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)

    done = set()
    if OUT_FILE.exists():
        with open(OUT_FILE, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    done.add(json.loads(line)["movieId"])

    todo = []
    with open(LINKS_CSV, newline="", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            mid = int(row["movieId"])
            if mid in done or not row["tmdbId"]:
                continue
            todo.append((mid, int(row["tmdbId"])))

    print(f"{len(done)} already done, {len(todo)} to fetch")
    delay = WORKERS / MAX_PER_SEC
    ok = failed = 0

    def job(pair):
        time.sleep(delay)
        return fetch(*pair)

    with open(OUT_FILE, "a", encoding="utf-8") as out, ThreadPoolExecutor(WORKERS) as pool:
        for result in pool.map(job, todo):
            if result is None:
                failed += 1
                continue
            out.write(json.dumps(result, ensure_ascii=False) + "\n")
            ok += 1
            if ok % 500 == 0:
                out.flush()
                print(f"{ok} fetched...")

    print(f"Finished: {ok} saved, {failed} failed (re-run to retry them)")


if __name__ == "__main__":
    main()
