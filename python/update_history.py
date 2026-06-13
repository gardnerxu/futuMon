#!/usr/bin/env python3
"""历史数据更新脚本

使用 Tushare API 下载 A 股历史日线数据，保存为 CSV 文件。

用法:
    python update_history.py --data-dir ./data/history --token XXX [--symbols 000001.SZ,600000.SH]
"""

import argparse
import json
import os
import sys
import time

import pandas as pd

try:
    import tushare as ts
except ImportError:
    # 如果 tushare 未安装，输出错误信息
    result = {"type": "error", "message": "tushare 未安装，请运行: pip install tushare"}
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(1)


def download_stock_data(
    token: str,
    data_dir: str,
    symbols: list[str] | None = None,
    start_date: str = "20200101",
    end_date: str | None = None
) -> None:
    """下载股票历史数据并保存为 CSV。"""
    ts.set_token(token)
    pro = ts.pro_api()

    if end_date is None:
        end_date = time.strftime("%Y%m%d")

    # 如果未指定股票代码，获取沪深300成分股
    if not symbols:
        try:
            df = ts.pro_api().index_weight(
                index_code="399300.SZ",
                start_date=end_date,
                fields="con_code"
            )
            symbols = df["con_code"].tolist() if not df.empty else []
        except Exception:
            # 如果获取成分股失败，使用默认列表
            symbols = [
                "000001.SZ", "000002.SZ", "000063.SZ", "000333.SZ",
                "000338.SZ", "000425.SZ", "000538.SZ", "000568.SZ",
                "000625.SZ", "000651.SZ", "000858.SZ", "000895.SZ",
                "600000.SH", "600009.SH", "600016.SH", "600019.SH",
                "600028.SH", "600029.SH", "600030.SH", "600036.SH",
            ]

    total = len(symbols)

    for i, symbol in enumerate(symbols):
        try:
            # 输出进度
            progress = {
                "type": "progress",
                "current": i + 1,
                "total": total,
                "message": f"正在下载 {symbol} ({i + 1}/{total})"
            }
            print(json.dumps(progress, ensure_ascii=False), flush=True)

            # 检查是否已有最新数据
            csv_path = os.path.join(data_dir, f"{symbol}.csv")
            existing_end_date = start_date

            if os.path.exists(csv_path):
                try:
                    existing_df = pd.read_csv(csv_path)
                    if not existing_df.empty and "date" in existing_df.columns:
                        existing_end_date = existing_df["date"].max().replace("-", "")
                except Exception:
                    pass

            # 下载日线数据
            df = pro.daily(
                ts_code=symbol,
                start_date=existing_end_date,
                end_date=end_date
            )

            if df is None or df.empty:
                continue

            # 格式化数据：统一列名
            df = df.rename(columns={
                "trade_date": "date",
                "vol": "volume"
            })

            # 选择需要的列
            columns = ["date", "open", "high", "low", "close", "volume", "amount"]
            df = df[[col for col in columns if col in df.columns]]

            # 日期格式转换：20240101 -> 2024-01-01
            df["date"] = pd.to_datetime(df["date"], format="%Y%m%d").dt.strftime("%Y-%m-%d")

            # 按日期升序排列
            df = df.sort_values("date").reset_index(drop=True)

            # 保存或追加到 CSV
            if os.path.exists(csv_path):
                existing_df = pd.read_csv(csv_path)
                combined = pd.concat([existing_df, df], ignore_index=True)
                combined = combined.drop_duplicates(subset=["date"], keep="last")
                combined = combined.sort_values("date").reset_index(drop=True)
                combined.to_csv(csv_path, index=False)
            else:
                df.to_csv(csv_path, index=False)

            # 避免 API 限频
            time.sleep(0.3)

        except Exception as e:
            error_msg = {
                "type": "progress",
                "current": i + 1,
                "total": total,
                "message": f"下载 {symbol} 失败: {str(e)}"
            }
            print(json.dumps(error_msg, ensure_ascii=False), flush=True)
            continue

    # 输出最终结果
    result = {
        "type": "result",
        "data": {
            "updated_symbols": total,
            "start_date": start_date,
            "end_date": end_date
        }
    }
    print(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description="更新历史数据")
    parser.add_argument("--data-dir", required=True, help="数据存储目录")
    parser.add_argument("--token", required=True, help="Tushare API Token")
    parser.add_argument("--symbols", default=None, help="股票代码，逗号分隔")
    parser.add_argument("--start-date", default="20200101", help="起始日期")
    parser.add_argument("--end-date", default=None, help="结束日期")
    args = parser.parse_args()

    symbols = None
    if args.symbols:
        symbols = [s.strip() for s in args.symbols.split(",") if s.strip()]

    # 确保数据目录存在
    os.makedirs(args.data_dir, exist_ok=True)

    download_stock_data(
        token=args.token,
        data_dir=args.data_dir,
        symbols=symbols,
        start_date=args.start_date,
        end_date=args.end_date
    )


if __name__ == "__main__":
    main()
