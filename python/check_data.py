#!/usr/bin/env python3
"""数据完整性检查脚本

检查历史 CSV 数据是否有缺失交易日。

用法:
    python check_data.py --data-dir ./data/history [--symbol 000001.SZ]
"""

import argparse
import csv
import os
import sys
import json
from datetime import datetime, timedelta


def is_trading_day(date_str: str) -> bool:
    """简单判断是否为交易日（跳过周末）。精确判断需要交易日历。"""
    try:
        dt = datetime.strptime(date_str, "%Y-%m-%d")
        return dt.weekday() < 5  # 0-4 为周一至周五
    except ValueError:
        return False


def get_trading_days_between(start_date: str, end_date: str) -> list[str]:
    """获取两个日期之间的所有工作日（近似交易日）。"""
    trading_days = []
    start = datetime.strptime(start_date, "%Y-%m-%d")
    end = datetime.strptime(end_date, "%Y-%m-%d")
    current = start
    while current <= end:
        if current.weekday() < 5:
            trading_days.append(current.strftime("%Y-%m-%d"))
        current += timedelta(days=1)
    return trading_days


def check_csv_file(filepath: str) -> dict:
    """检查单个 CSV 文件的完整性。"""
    filename = os.path.basename(filepath)
    symbol = filename.replace(".csv", "")

    if not os.path.exists(filepath):
        return {
            "symbol": symbol,
            "error": f"文件不存在: {filepath}",
            "missing_dates": [],
            "total_rows": 0
        }

    dates = []
    total_rows = 0
    try:
        with open(filepath, "r", encoding="utf-8") as f:
            reader = csv.reader(f)
            header = next(reader, None)  # 跳过标题行
            for row in reader:
                if row and row[0]:
                    dates.append(row[0].strip())
                    total_rows += 1
    except Exception as e:
        return {
            "symbol": symbol,
            "error": str(e),
            "missing_dates": [],
            "total_rows": 0
        }

    if len(dates) < 2:
        return {
            "symbol": symbol,
            "start_date": dates[0] if dates else "",
            "end_date": dates[-1] if dates else "",
            "missing_dates": [],
            "total_rows": total_rows
        }

    # 找出缺失的交易日
    start_date = dates[0]
    end_date = dates[-1]
    expected_trading_days = set(get_trading_days_between(start_date, end_date))
    actual_dates = set(dates)
    missing = sorted(expected_trading_days - actual_dates)

    return {
        "symbol": symbol,
        "start_date": start_date,
        "end_date": end_date,
        "total_rows": total_rows,
        "missing_dates": missing,
        "missing_count": len(missing)
    }


def main():
    parser = argparse.ArgumentParser(description="检查历史数据完整性")
    parser.add_argument("--data-dir", required=True, help="历史数据目录")
    parser.add_argument("--symbol", default=None, help="检查指定股票代码")
    args = parser.parse_args()

    data_dir = args.data_dir
    results = []

    if args.symbol:
        # 检查指定股票
        filepath = os.path.join(data_dir, f"{args.symbol}.csv")
        result = check_csv_file(filepath)
        results.append(result)
    else:
        # 检查目录下所有 CSV 文件
        if not os.path.exists(data_dir):
            output = {"type": "result", "data": {"error": f"数据目录不存在: {data_dir}"}}
            print(json.dumps(output, ensure_ascii=False))
            return

        for filename in sorted(os.listdir(data_dir)):
            if filename.endswith(".csv"):
                filepath = os.path.join(data_dir, filename)
                result = check_csv_file(filepath)
                results.append(result)

    # 汇总
    total_stocks = len(results)
    stocks_with_missing = [r for r in results if r.get("missing_count", 0) > 0]
    total_missing = sum(r.get("missing_count", 0) for r in results)

    summary = {
        "total_stocks": total_stocks,
        "stocks_with_missing": len(stocks_with_missing),
        "total_missing_dates": total_missing,
        "details": results
    }

    output = {"type": "result", "data": summary}
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
