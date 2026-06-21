#!/usr/bin/env python3
"""CSV → SQLite 一次性迁移脚本

将 history 目录下的 {symbol}.csv（日线）、{symbol}_financial.csv（财务）
以及 cache/securities.json（证券列表）灌入 market.db。

迁移过程中按日期排序去重，因此同时修复历史脏数据（乱序/重复行）。
默认保留原 CSV 文件（安全），可加 --delete-csv 在迁移成功后删除。

用法:
    python migrate_to_sqlite.py --data-dir /path/to/data/history
    python migrate_to_sqlite.py --data-dir /path/to/data/history --delete-csv
"""

import argparse
import csv
import json
import os
import sys

import marketdb


def _read_csv_rows(path: str):
    """读取 CSV 为 list[dict]，自动跳过空行。"""
    rows = []
    try:
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for r in reader:
                if r.get("date"):
                    rows.append(r)
    except Exception as e:
        print(json.dumps({
            "type": "progress", "current": 0, "total": 0,
            "message": f"读取 {os.path.basename(path)} 失败: {e}"
        }, ensure_ascii=False), flush=True)
    return rows


def migrate(data_dir: str, delete_csv: bool = False) -> dict:
    conn = marketdb.connect(data_dir)

    daily_files = []
    financial_files = []
    for fname in sorted(os.listdir(data_dir)):
        if not fname.endswith(".csv"):
            continue
        if fname.endswith("_financial.csv"):
            financial_files.append(fname)
        else:
            daily_files.append(fname)

    total = len(daily_files) + len(financial_files)
    done = 0
    daily_rows_total = 0
    financial_rows_total = 0

    # 日线
    for fname in daily_files:
        symbol = fname[:-len(".csv")]
        rows = _read_csv_rows(os.path.join(data_dir, fname))
        n = marketdb.upsert_daily(conn, symbol, rows)
        daily_rows_total += n
        done += 1
        print(json.dumps({
            "type": "progress", "current": done, "total": total,
            "message": f"迁移日线 {symbol} ({n} 行)"
        }, ensure_ascii=False), flush=True)

    # 财务
    for fname in financial_files:
        symbol = fname[:-len("_financial.csv")]
        rows = _read_csv_rows(os.path.join(data_dir, fname))
        n = marketdb.upsert_financial(conn, symbol, rows)
        financial_rows_total += n
        done += 1
        print(json.dumps({
            "type": "progress", "current": done, "total": total,
            "message": f"迁移财务 {symbol} ({n} 行)"
        }, ensure_ascii=False), flush=True)

    # 证券列表
    securities_count = 0
    cache_path = os.path.join(data_dir, "cache", "securities.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                records = json.load(f)
            securities_count = marketdb.replace_securities(conn, records)
        except Exception as e:
            print(json.dumps({
                "type": "progress", "current": done, "total": total,
                "message": f"迁移证券列表失败: {e}"
            }, ensure_ascii=False), flush=True)

    conn.close()

    # 可选删除 CSV
    deleted = 0
    if delete_csv:
        for fname in daily_files + financial_files:
            try:
                os.remove(os.path.join(data_dir, fname))
                deleted += 1
            except OSError:
                pass

    return {
        "daily_files": len(daily_files),
        "daily_rows": daily_rows_total,
        "financial_files": len(financial_files),
        "financial_rows": financial_rows_total,
        "securities": securities_count,
        "deleted_csv": deleted,
        "db_path": marketdb.get_db_path(data_dir),
    }


def main():
    parser = argparse.ArgumentParser(description="CSV → SQLite 迁移")
    parser.add_argument("--data-dir", required=True, help="history 数据目录")
    parser.add_argument("--delete-csv", action="store_true",
                        help="迁移成功后删除原 CSV 文件（默认保留）")
    args = parser.parse_args()

    if not os.path.isdir(args.data_dir):
        print(json.dumps({"type": "error", "message": f"目录不存在: {args.data_dir}"},
                         ensure_ascii=False))
        sys.exit(1)

    summary = migrate(args.data_dir, delete_csv=args.delete_csv)
    print(json.dumps({"type": "result", "data": summary}, ensure_ascii=False))


if __name__ == "__main__":
    main()
