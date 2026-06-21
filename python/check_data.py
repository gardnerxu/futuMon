#!/usr/bin/env python3
"""数据完整性检查与自动补全脚本

检查历史 CSV 数据是否有缺失交易日，并支持自动补全。

用法:
    # 仅检查
    python check_data.py --data-dir ./data/history [--symbol 000001.SZ]

    # 检查并自动补全缺失数据
    python check_data.py --data-dir ./data/history --token YOUR_TOKEN --auto-fix

    # 仅补全指定股票
    python check_data.py --data-dir ./data/history --token YOUR_TOKEN --auto-fix --symbol 000001.SZ
"""

import argparse
import csv
import os
import sys
import json
import time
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


def auto_fix_missing(data_dir: str, token: str, stocks_with_missing: list[dict]) -> None:
    """自动补全缺失的历史数据。

    遍历有缺失的股票，使用 Tushare API 下载缺失日期段的数据并追加到 CSV。

    Args:
        data_dir: 历史数据目录
        token: Tushare API Token
        stocks_with_missing: 有缺失日期的股票列表
    """
    try:
        import tushare as ts
        import pandas as pd
    except ImportError:
        error_msg = {"type": "error", "message": "tushare 未安装，无法自动补全"}
        print(json.dumps(error_msg, ensure_ascii=False))
        return

    ts.set_token(token)
    pro = ts.pro_api()

    total = len(stocks_with_missing)
    fixed_count = 0

    for i, stock_info in enumerate(stocks_with_missing):
        symbol = stock_info.get("symbol", "")
        missing_dates = stock_info.get("missing_dates", [])

        if not missing_dates or not symbol:
            continue

        # 找出缺失日期的连续段，合并为最小区间
        min_date = min(missing_dates).replace("-", "")
        max_date = max(missing_dates).replace("-", "")

        progress = {
            "type": "progress",
            "current": i + 1,
            "total": total,
            "message": f"正在补全 {symbol} ({i + 1}/{total})"
        }
        print(json.dumps(progress, ensure_ascii=False), flush=True)

        try:
            df = ts.pro_bar(
                ts_code=symbol,
                start_date=min_date,
                end_date=max_date,
                adj='qfq'
            )

            if df is None or df.empty:
                continue

            # 格式化数据
            df = df.rename(columns={
                "trade_date": "date",
                "vol": "volume"
            })
            columns = ["date", "open", "high", "low", "close", "volume", "amount"]
            df = df[[col for col in columns if col in df.columns]]
            df["date"] = pd.to_datetime(df["date"], format="%Y%m%d").dt.strftime("%Y-%m-%d")
            df = df.sort_values("date").reset_index(drop=True)

            # 读取已有数据并合并
            csv_path = os.path.join(data_dir, f"{symbol}.csv")
            if os.path.exists(csv_path):
                existing_df = pd.read_csv(csv_path)
                combined = pd.concat([existing_df, df], ignore_index=True)
                combined = combined.drop_duplicates(subset=["date"], keep="last")
                combined = combined.sort_values("date").reset_index(drop=True)
                combined.to_csv(csv_path, index=False)
            else:
                df.to_csv(csv_path, index=False)

            fixed_count += 1

            # 避免 API 限频
            time.sleep(0.3)

        except Exception as e:
            progress_msg = {
                "type": "progress",
                "current": i + 1,
                "total": total,
                "message": f"补全 {symbol} 失败: {str(e)}"
            }
            print(json.dumps(progress_msg, ensure_ascii=False), flush=True)
            continue

    result = {
        "type": "result",
        "data": {
            "auto_fix": True,
            "fixed_stocks": fixed_count,
            "total_to_fix": total
        }
    }
    print(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description="检查历史数据完整性")
    parser.add_argument("--data-dir", required=True, help="历史数据目录")
    parser.add_argument("--symbol", default=None, help="检查指定股票代码")
    parser.add_argument("--token", default=None, help="Tushare API Token（自动补全时需要）")
    parser.add_argument("--auto-fix", action="store_true", help="检查后自动补全缺失数据")
    args = parser.parse_args()

    data_dir = args.data_dir
    results = []

    if args.symbol:
        # 检查指定股票
        filepath = os.path.join(data_dir, f"{args.symbol}.csv")
        result = check_csv_file(filepath)
        results.append(result)
    else:
        # 检查目录下所有 CSV 文件（跳过财务数据文件）
        if not os.path.exists(data_dir):
            output = {"type": "result", "data": {"error": f"数据目录不存在: {data_dir}"}}
            print(json.dumps(output, ensure_ascii=False))
            return

        for filename in sorted(os.listdir(data_dir)):
            if filename.endswith(".csv") and not filename.endswith("_financial.csv"):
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

    # 自动补全
    if args.auto_fix:
        if not args.token:
            error_msg = {"type": "error", "message": "自动补全需要提供 --token 参数"}
            print(json.dumps(error_msg, ensure_ascii=False))
            return

        if stocks_with_missing:
            auto_fix_missing(data_dir, args.token, stocks_with_missing)
        else:
            result = {"type": "result", "data": {"auto_fix": True, "fixed_stocks": 0, "total_to_fix": 0}}
            print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
