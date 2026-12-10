"""
Builds the replay file for NiFi.

Takes the latest N ratings from ratings.csv (by timestamp), sorts them
by time, and writes them to data/replay/ratings_replay.csv.
Prints first_ts, last_ts and speedup for the NiFi Parameter Context.

Run from the project root:
    python scripts/prepare_replay.py
"""
import argparse
from pathlib import Path

import numpy as np
import pandas as pd

CHUNK = 2_000_000  # rows read per batch, keeps memory low

parser = argparse.ArgumentParser()
parser.add_argument("--input", default="data/raw/ratings.csv")
parser.add_argument("--output", default="data/replay/ratings_replay.csv")
parser.add_argument("--rows", type=int, default=2_000_000, help="how many ratings to replay")
parser.add_argument("--rate", type=int, default=500, help="NiFi send rate, ratings per second")
args = parser.parse_args()

# Pass 1: read only the timestamp column and find the cut-off
print("Pass 1: reading timestamps...")
stamps = np.concatenate([
    chunk["timestamp"].to_numpy()
    for chunk in pd.read_csv(args.input, usecols=["timestamp"],
                             dtype={"timestamp": "int64"}, chunksize=CHUNK)
])
cutoff = np.partition(stamps, len(stamps) - args.rows)[len(stamps) - args.rows]
del stamps
print(f"  cut-off timestamp: {cutoff}")

# Pass 2: keep only ratings at or after the cut-off
print("Pass 2: collecting the latest ratings...")
dtypes = {"userId": "int32", "movieId": "int32", "rating": "float32", "timestamp": "int64"}
parts = [
    chunk[chunk["timestamp"] >= cutoff]
    for chunk in pd.read_csv(args.input, dtype=dtypes, chunksize=CHUNK)
]
replay = pd.concat(parts, ignore_index=True)

# Sort by time (stable, so equal timestamps keep their order)
replay = replay.sort_values("timestamp", kind="mergesort").tail(args.rows)

out = Path(args.output)
out.parent.mkdir(parents=True, exist_ok=True)
replay.to_csv(out, index=False)

# Numbers for NiFi
first_ts = int(replay["timestamp"].iloc[0])
last_ts = int(replay["timestamp"].iloc[-1])
replay_seconds = len(replay) / args.rate
speedup = round((last_ts - first_ts) / replay_seconds)

print(f"\nWrote {len(replay):,} ratings to {out}")
print(f"first_ts = {first_ts}")
print(f"last_ts  = {last_ts}")
print(f"span     = {(last_ts - first_ts) / 86400:.1f} days")
print(f"replay   = {replay_seconds / 60:.0f} minutes at {args.rate}/s")
print(f"speedup  = {speedup}")