import os

os.environ["TURN_PACE_SECONDS"] = "0"  # tests do not wait between turns
os.environ["DB_PATH"] = ":memory:"  # accounts and history: a fresh database per test run
