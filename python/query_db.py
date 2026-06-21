#!/usr/bin/env python3
"""query_db — Electron 主进程数据查询脚本（轻量、纯标准库）

通过子命令向渲染层提供 market.db 中的只读数据。不依赖 pandas，启动快。
所有输出为单行 JSON：{"type":"result","data":...}

子命令:
    overview  --data-dir DIR
        数据概况汇总（总股票数、日期范围、缺失统计）

    stocks    --data-dir DIR
        股票列表（含日线起止、行数、缺失天数估算、名称）

    detail    --data-dir DIR --symbol CODE
        单只股票详情（日线/财务摘要 + 财务预览 + 精确缺失日期）

    daily     --data-dir DIR --symbol CODE [--start YYYY-MM-DD] [--end ...] [--limit N] [--offset N]
        日线 K 线数据（按日期升序）
"""

import argparse
import json
import os
import sys

import marketdb


def _emit(data) -> None:
    print(json.dumps({"type": "result", "data": data}, ensure_ascii=False))


def cmd_overview(conn) -> None:
    rows = marketdb.get_overview_rows(conn)
    name_map = marketdb.get_security_name_map(conn)
    total_securities = len(name_map)

    starts = [r["start"] for r in rows if r["start"]]
    ends = [r["end"] for r in rows if r["end"]]

    missing_stats = []
    for r in rows:
        cnt = marketdb.estimate_missing_count(r["start"], r["end"], r["rows"])
        if cnt > 0:
            missing_stats.append({"symbol": r["symbol"], "count": cnt})
    missing_stats.sort(key=lambda x: x["count"], reverse=True)

    # 股票总数：以证券列表为准（无列表时回退到有日线的股票数）
    total_stocks = total_securities if total_securities > 0 else len(rows)

    _emit({
        "totalStocks": total_stocks,
        "dateRange": {
            "start": min(starts) if starts else "",
            "end": max(ends) if ends else "",
        },
        "missingStats": missing_stats,
        "updateFrequency": "每日更新" if rows else "未更新",
    })


def cmd_stocks(conn) -> None:
    overview_rows = marketdb.get_overview_rows(conn)
    overview_map = {r["symbol"]: r for r in overview_rows}
    securities = marketdb.get_securities(conn)

    result = []
    seen = set()

    def make_entry(symbol: str, name: str):
        ov = overview_map.get(symbol)
        if ov:
            start, end, rows = ov["start"], ov["end"], ov["rows"]
            missing = marketdb.estimate_missing_count(start, end, rows)
        else:
            start, end, rows, missing = "", "", 0, 0
        return {
            "symbol": symbol,
            "name": name or symbol,
            "startDate": start or "",
            "endDate": end or "",
            "totalRows": rows,
            "missingDates": [],
            "missingCount": missing,
            "lastUpdate": "",
        }

    # 以证券列表为主序
    if securities:
        for sec in securities:
            ts_code = sec.get("ts_code") or ""
            if not ts_code:
                continue
            result.append(make_entry(ts_code, sec.get("name") or ts_code))
            seen.add(ts_code)
        # 补充仅在 daily 中存在、证券列表里没有的股票
        for symbol in overview_map:
            if symbol not in seen:
                result.append(make_entry(symbol, symbol))
    else:
        for symbol in sorted(overview_map):
            result.append(make_entry(symbol, symbol))

    _emit(result)


def cmd_detail(conn, symbol: str) -> None:
    name_map = marketdb.get_security_name_map(conn)
    name = name_map.get(symbol, symbol)

    d_start, d_end, d_rows = marketdb.get_daily_bounds(conn, symbol)
    f_start, f_end, f_rows = marketdb.get_financial_bounds(conn, symbol)

    missing_dates = []
    if d_rows > 0:
        dates = marketdb.get_daily_dates(conn, symbol)
        missing_dates = marketdb.find_missing_trade_days(dates)

    preview = marketdb.get_financial_preview(conn, symbol, limit=10)

    _emit({
        "symbol": symbol,
        "name": name,
        "dailyComplete": d_rows > 0 and len(missing_dates) == 0,
        "dailyRows": d_rows,
        "dailyStartDate": d_start,
        "dailyEndDate": d_end,
        "financialRows": f_rows,
        "financialStartDate": f_start,
        "financialEndDate": f_end,
        "missingDates": missing_dates,
        "financialPreview": preview,
    })


def cmd_daily(conn, symbol: str, start, end, limit, offset) -> None:
    total = marketdb.count_daily(conn, symbol)
    filtered_total = marketdb.count_daily(conn, symbol, start=start, end=end)

    if offset is not None:
        rows = marketdb.query_daily(conn, symbol, start=start, end=end,
                                    limit=limit, offset=offset)
    else:
        # 默认取范围内最新 limit 行
        rows = marketdb.query_daily(conn, symbol, start=start, end=end,
                                    limit=limit, tail=True)

    _emit({
        "symbol": symbol,
        "rows": rows,
        "total": total,
        "filteredTotal": filtered_total,
    })


def main():
    parser = argparse.ArgumentParser(description="market.db 查询")
    parser.add_argument("command", choices=["overview", "stocks", "detail", "daily"])
    parser.add_argument("--data-dir", required=True, help="history 数据目录")
    parser.add_argument("--symbol", default=None)
    parser.add_argument("--start", default=None)
    parser.add_argument("--end", default=None)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--offset", type=int, default=None)
    args = parser.parse_args()

    db_path = marketdb.get_db_path(args.data_dir)
    if not os.path.exists(db_path):
        # 数据库尚未建立：返回空结果而非报错，便于前端首次启动
        empty = {
            "overview": {"totalStocks": 0, "dateRange": {"start": "", "end": ""},
                         "missingStats": [], "updateFrequency": "未更新"},
            "stocks": [],
            "detail": {"symbol": args.symbol or "", "name": args.symbol or "",
                       "dailyComplete": False, "dailyRows": 0, "dailyStartDate": "",
                       "dailyEndDate": "", "financialRows": 0, "financialStartDate": "",
                       "financialEndDate": "", "missingDates": [], "financialPreview": []},
            "daily": {"symbol": args.symbol or "", "rows": [], "total": 0, "filteredTotal": 0},
        }
        _emit(empty[args.command])
        return

    conn = marketdb.connect(db_path, init=False)
    try:
        marketdb.init_schema(conn)
        if args.command == "overview":
            cmd_overview(conn)
        elif args.command == "stocks":
            cmd_stocks(conn)
        elif args.command == "detail":
            if not args.symbol:
                _emit({"error": "缺少 --symbol"})
            else:
                cmd_detail(conn, args.symbol)
        elif args.command == "daily":
            if not args.symbol:
                _emit({"error": "缺少 --symbol"})
            else:
                cmd_daily(conn, args.symbol, args.start, args.end, args.limit, args.offset)
    finally:
        conn.close()


if __name__ == "__main__":
    main()
