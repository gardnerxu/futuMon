#!/usr/bin/env python3
"""一次性快速 CSV → SQLite 全量迁移（单事务，适配慢速外置卷）。

与 migrate_to_sqlite.py 等价，但：
    - 全程单事务，结束时一次性 commit（避免逐文件 fsync）
    - synchronous=OFF + journal_mode=MEMORY，最大化批量写入吞吐
仅用于本地重建，不删除任何 CSV。

用法:
    python fast_migrate.py --data-dir /path/to/data/history
"""

import argparse
import csv
import json
import os
import sys

import marketdb


def _read_rows(path):
    rows = []
    try:
        with open(path, "r", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                if r.get("date"):
                    rows.append(r)
    except Exception:
        pass
    return rows


def _payload(symbol, rows, value_cols):
    out = []
    for r in rows:
        date = str(r.get("date") or "").strip()
        if not date:
            continue
        out.append([symbol, date] + [marketdb._to_float(r.get(c)) for c in value_cols])
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", required=True)
    args = parser.parse_args()

    data_dir = args.data_dir
    if not os.path.isdir(data_dir):
        print(f"目录不存在: {data_dir}")
        sys.exit(1)

    conn = marketdb.connect(data_dir)
    conn.execute("PRAGMA synchronous=OFF")

    daily_files, fin_files = [], []
    for fname in sorted(os.listdir(data_dir)):
        if not fname.endswith(".csv"):
            continue
        (fin_files if fname.endswith("_financial.csv") else daily_files).append(fname)

    # 日线 SQL
    dcols = ["symbol", "date"] + marketdb.DAILY_VALUE_COLUMNS
    dsql = (
        f"INSERT INTO daily ({','.join(dcols)}) VALUES ({','.join('?' for _ in dcols)}) "
        f"ON CONFLICT(symbol, date) DO UPDATE SET "
        + ",".join(f"{c}=excluded.{c}" for c in marketdb.DAILY_VALUE_COLUMNS)
    )
    fcols = ["symbol", "date"] + marketdb.FINANCIAL_VALUE_COLUMNS
    fsql = (
        f"INSERT INTO financial ({','.join(fcols)}) VALUES ({','.join('?' for _ in fcols)}) "
        f"ON CONFLICT(symbol, date) DO UPDATE SET "
        + ",".join(f"{c}=excluded.{c}" for c in marketdb.FINANCIAL_VALUE_COLUMNS)
    )

    daily_rows = fin_rows = 0
    total = len(daily_files) + len(fin_files)
    done = 0

    conn.execute("BEGIN")
    for fname in daily_files:
        symbol = fname[:-len(".csv")]
        p = _payload(symbol, _read_rows(os.path.join(data_dir, fname)), marketdb.DAILY_VALUE_COLUMNS)
        if p:
            conn.executemany(dsql, p)
            daily_rows += len(p)
        done += 1
        if done % 500 == 0:
            print(f"progress {done}/{total} daily_rows={daily_rows}", flush=True)

    for fname in fin_files:
        symbol = fname[:-len("_financial.csv")]
        p = _payload(symbol, _read_rows(os.path.join(data_dir, fname)), marketdb.FINANCIAL_VALUE_COLUMNS)
        if p:
            conn.executemany(fsql, p)
            fin_rows += len(p)
        done += 1
        if done % 500 == 0:
            print(f"progress {done}/{total} fin_rows={fin_rows}", flush=True)

    # 证券列表
    sec_count = 0
    cache_path = os.path.join(data_dir, "cache", "securities.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                records = json.load(f)
            sec_count = marketdb.replace_securities(conn, records)
        except Exception as e:
            print(f"证券列表迁移失败: {e}", flush=True)

    conn.commit()
    conn.close()

    print(json.dumps({
        "daily_files": len(daily_files), "daily_rows": daily_rows,
        "financial_files": len(fin_files), "financial_rows": fin_rows,
        "securities": sec_count,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
