#!/usr/bin/env python3
"""历史数据更新脚本

使用 Tushare API 下载 A 股历史日线数据、财务指标数据和基本信息，保存为 CSV/JSON 文件。

用法:
    python update_history.py --data-dir ./data/history --token XXX [--symbols 000001.SZ,600000.SH]
    python update_history.py --data-dir ./data/history --token XXX --refresh-financial
    python update_history.py --data-dir ./data/history --token XXX --refresh-basic
    python update_history.py --data-dir ./data/history --token XXX --local-only  # 仅更新本地已有股票
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime, timedelta

import pandas as pd

import marketdb

try:
    import tushare as ts
except ImportError:
    # 如果 tushare 未安装，输出错误信息
    result = {"type": "error", "message": "tushare 未安装，请运行: pip install tushare"}
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(1)


def normalize_date(d: str) -> str:
    """将日期统一为 YYYYMMDD 格式（Tushare API 要求）。

    接受 YYYY-MM-DD 或 YYYYMMDD 格式输入。
    """
    if not d:
        return d
    return d.replace("-", "")


def load_securities_list(data_dir: str) -> list[str]:
    """从 securities.json 缓存读取全部 A 股代码列表。

    如果缓存不存在，返回空列表，由调用方决定是否回退到 API 查询。
    """
    cache_path = os.path.join(data_dir, "cache", "securities.json")
    if os.path.exists(cache_path):
        try:
            with open(cache_path, "r", encoding="utf-8") as f:
                records = json.load(f)
            return [r["ts_code"] for r in records if "ts_code" in r]
        except Exception:
            pass
    return []


def load_local_symbols(data_dir: str, financial: bool = False) -> list[str]:
    """扫描 data_dir 下已有 CSV 文件，返回对应的股票代码列表。

    financial=False: 返回日线 CSV（排除 *_financial.csv）
    financial=True:  返回财务 CSV（仅 *_financial.csv）
    """
    if not os.path.isdir(data_dir):
        return []
    symbols: list[str] = []
    for fname in os.listdir(data_dir):
        if not fname.endswith(".csv"):
            continue
        is_financial = fname.endswith("_financial.csv")
        if financial and is_financial:
            symbols.append(fname[: -len("_financial.csv")])
        elif not financial and not is_financial:
            symbols.append(fname[: -len(".csv")])
    return sorted(symbols)


def find_gap_segments(dates_sorted: list[str], min_gap_days: int = 3) -> list[tuple[str, str]]:
    """在已升序排列的日期序列中，找出可能存在缺失的日期段。

    输入日期格式: YYYY-MM-DD
    输出段格式: [(YYYYMMDD, YYYYMMDD), ...]，表示 (gap_start, gap_end) 闭区间，
    供 Tushare API 查询使用。

    实际是否真有缺失（而非仅节假日）由 API 返回数据决定，调用方据此追加；
    若 API 返回空，说明这段时间确实没有交易日，无影响。
    """
    segments: list[tuple[str, str]] = []
    for i in range(1, len(dates_sorted)):
        try:
            prev = datetime.strptime(dates_sorted[i - 1], "%Y-%m-%d")
            curr = datetime.strptime(dates_sorted[i], "%Y-%m-%d")
        except (ValueError, TypeError):
            continue
        diff = (curr - prev).days
        if diff > min_gap_days:
            gap_start = (prev + timedelta(days=1)).strftime("%Y%m%d")
            gap_end = (curr - timedelta(days=1)).strftime("%Y%m%d")
            segments.append((gap_start, gap_end))
    return segments


def _to_iso_date(d: str) -> str:
    """YYYYMMDD → YYYY-MM-DD（日历查询函数要求 YYYY-MM-DD 格式）。"""
    if d and len(d) == 8 and "-" not in d:
        return f"{d[:4]}-{d[4:6]}-{d[6:]}"
    return d


def download_trade_calendar(
    token: str,
    data_dir: str,
    start_date: str = "20100101",
    end_date: str | None = None,
    exchange: str = "SSE",
) -> None:
    """从 Tushare 下载交易日历并写入数据库。

    策略（增量更新）：
        - 检查数据库中现有日历的末尾日期；
        - 若已覆盖到 end_date 则跳过；
        - 否则只下载尚未覆盖的区间，并向后延伸 90 天缓冲（覆盖已公告节假日）。

    is_open=1 表示交易日，is_open=0 表示非交易日（周末 / 法定假日）。
    """
    from datetime import date as _date

    ts.set_token(token)
    pro = ts.pro_api()

    start_date = normalize_date(start_date)
    if end_date is None:
        # 向后 90 天：覆盖已公告的休市安排
        end_date = (_date.today() + timedelta(days=90)).strftime("%Y%m%d")
    else:
        end_date = normalize_date(end_date)

    conn = marketdb.connect(data_dir)
    try:
        cal_start, cal_end, cal_count = marketdb.get_calendar_bounds(conn, exchange)
        cal_end_ts = cal_end.replace("-", "") if cal_end else ""

        progress = {
            "type": "progress",
            "current": 1,
            "total": 1,
            "message": f"正在检查交易日历 {exchange}（{start_date}~{end_date}）"
        }
        print(json.dumps(progress, ensure_ascii=False), flush=True)

        # 已覆盖 → 跳过
        if cal_end_ts and cal_end_ts >= end_date:
            result = {
                "type": "result",
                "data": {
                    "calendar_count": cal_count,
                    "exchange": exchange,
                    "message": f"交易日历已是最新（覆盖至 {cal_end}），跳过下载"
                }
            }
            print(json.dumps(result, ensure_ascii=False))
            return

        # 决定下载起始：从现有末尾续接
        fetch_start = start_date
        if cal_end_ts and cal_end_ts >= start_date:
            fetch_start = cal_end_ts  # 从已有末尾续接，Tushare 会包含端点

        progress["message"] = f"正在下载交易日历 {exchange}（{fetch_start}~{end_date}）"
        print(json.dumps(progress, ensure_ascii=False), flush=True)

        df = pro.trade_cal(exchange=exchange, start_date=fetch_start, end_date=end_date)
        if df is None or df.empty:
            result = {
                "type": "result",
                "data": {
                    "calendar_count": cal_count,
                    "exchange": exchange,
                    "message": "Tushare 返回空日历，未写入任何数据"
                }
            }
            print(json.dumps(result, ensure_ascii=False))
            return

        records = df.to_dict(orient="records")
        written = marketdb.upsert_trade_calendar(conn, records, exchange)
        _, new_end, new_count = marketdb.get_calendar_bounds(conn, exchange)
        result = {
            "type": "result",
            "data": {
                "calendar_count": new_count,
                "written": written,
                "exchange": exchange,
                "end_date": new_end,
                "message": f"交易日历已更新：共 {new_count} 条记录，最新至 {new_end}"
            }
        }
        print(json.dumps(result, ensure_ascii=False))
    finally:
        conn.close()


def _calendar_gaps(
    conn,
    symbol: str,
    start_iso: str,
    end_iso: str,
    financial: bool = False,
) -> list[tuple[str, str]]:
    """返回 [start_iso, end_iso] 内缺失交易日的 (start, end) 片段列表（YYYYMMDD 格式）。

    优先使用交易日历进行精确检测；若日历未覆盖该区间，日线数据降级为启发式
    find_gap_segments()，财务数据则返回空列表（不影响追加流程）。

    Args:
        financial: True 时针对 financial 表，False 时针对 daily 表。
    """
    try:
        if financial:
            missing = marketdb.find_missing_financial_days(conn, symbol, start_iso, end_iso)
        else:
            missing = marketdb.find_missing_days(conn, symbol, start_iso, end_iso)
        if not missing:
            return []
        all_td = marketdb.get_trading_days(conn, start_iso, end_iso)
        return marketdb.group_days_into_segments(missing, all_td)

    except RuntimeError:
        # 日历未就绪 ──────────────────────────────────────
        warn = {
            "type": "progress",
            "current": 0,
            "total": 0,
            "message": (
                f"[警告] 交易日历未覆盖 [{start_iso} ~ {end_iso}]，"
                "降级为启发式缺口检测（建议在设置中刷新交易日历）"
            )
        }
        print(json.dumps(warn, ensure_ascii=False), flush=True)

        if financial:
            # 财务数据无法从日期序列可靠推断缺口，直接跳过
            return []
        # 日线数据降级
        existing_dates = marketdb.get_daily_dates(conn, symbol)
        return find_gap_segments(sorted(existing_dates))


def _detect_adj_change(
    conn,
    symbol: str,
    pro,
    overlap_days: int = 10,
) -> bool:
    """检测自上次下载以来是否发生了复权调整（分红/除权）。

    原理：用最新的 qfq 因子重新拉取最近 overlap_days 个交易日的数据，
    与 DB 中已存储的收盘价逐条对比。只要有任意一天的价格不同（保留2位
    小数对比），说明复权系数已变化，需要全量重新下载。

    Args:
        conn: 数据库连接
        symbol: 股票代码
        pro: tushare pro_api 实例（未使用，保留签名一致性）
        overlap_days: 向前取多少个已有交易日作为对比窗口（默认10天）

    Returns:
        True  → 发生了复权调整，需要全量重新下载
        False → 无复权变化，仅追加即可
    """
    # 取 DB 中最近 overlap_days 条记录作为对比基准
    db_recent = marketdb.query_daily(conn, symbol, limit=overlap_days, tail=True)
    if not db_recent:
        return False  # 没有历史数据，直接追加即可

    # 构建 {date_str: close} 映射，date_str 格式为 YYYYMMDD（Tushare 格式）
    db_map: dict[str, float] = {}
    for row in db_recent:
        d = str(row["date"]).replace("-", "")
        try:
            db_map[d] = round(float(row["close"]), 2)
        except (TypeError, ValueError):
            pass

    if not db_map:
        return False

    oldest_date = min(db_map.keys())
    newest_date = max(db_map.keys())

    # 用当前 qfq 因子重新拉取同一窗口的数据
    try:
        df_fresh = ts.pro_bar(
            ts_code=symbol,
            start_date=oldest_date,
            end_date=newest_date,
            adj='qfq'
        )
    except Exception:
        return False  # API 报错，保守起见不触发全量重载

    if df_fresh is None or df_fresh.empty:
        return False

    # 逐条对比收盘价，保留2位小数——只要有任意一天不同就触发全量重载
    for _, row in df_fresh.iterrows():
        d = str(row.get("trade_date", "")).replace("-", "")
        fresh_close = round(float(row.get("close", 0) or 0), 2)
        db_close = db_map.get(d)
        if db_close is None or db_close == 0 or fresh_close == 0:
            continue
        if fresh_close != db_close:
            return True  # 任意一天价格不同 → 复权调整发生

    return False


def download_stock_data(
    token: str,
    data_dir: str,
    symbols: list[str] | None = None,
    start_date: str = "20200101",
    end_date: str | None = None,
    local_only: bool = False
) -> None:
    """下载股票历史数据并保存为 CSV。

    更新策略（qfq 前复权专用）：
        1. 拉取最近 10 个已存储交易日的最新 qfq 数据，与 DB 对比；
        2. 若收盘价偏差 > 0.1%（说明期间有分红/除权）→ 全量重新下载；
        3. 否则 → 仅追加 DB 末尾日期之后的新数据。

    为什么这样做：
        前复权价格随每次分红调整会整体向下平移，若只追加新数据，历史价格
        会和新价格之间产生"接缝断层"，导致均线/突破信号计算失真。全量重载
        可保证整条价格曲线使用同一套复权系数，与 JoinQuant 等平台行为一致。
    """
    ts.set_token(token)
    pro = ts.pro_api()

    # 日期格式归一化
    start_date = normalize_date(start_date)
    if end_date is not None:
        end_date = normalize_date(end_date)

    if end_date is None:
        end_date = time.strftime("%Y%m%d")

    conn = marketdb.connect(data_dir)

    # 如果未指定股票代码，决定来源
    if not symbols:
        if local_only:
            # 仅处理本地已有日线数据（从数据库读取）
            symbols = marketdb.get_daily_symbols(conn)
            if not symbols:
                # 本地为空：直接报告并退出，避免误下全市场
                result = {
                    "type": "result",
                    "data": {
                        "updated_symbols": 0,
                        "start_date": start_date,
                        "end_date": end_date,
                        "message": "本地没有任何股票数据，已跳过日线下载"
                    }
                }
                print(json.dumps(result, ensure_ascii=False))
                return
        else:
            # 优先从本地 securities.json 缓存读取
            symbols = load_securities_list(data_dir)

            if not symbols:
                # 缓存不存在，从 API 获取全部 A 股
                try:
                    df_basic = pro.stock_basic(
                        exchange="", list_status="L",
                        fields="ts_code"
                    )
                    symbols = df_basic["ts_code"].tolist() if df_basic is not None and not df_basic.empty else []
                except Exception:
                    symbols = []

            if not symbols:
                # 最终回退：使用一小部分默认股票
                symbols = [
                    "000001.SZ", "000002.SZ", "000063.SZ", "000333.SZ",
                    "600000.SH", "600016.SH", "600019.SH", "600036.SH",
                ]

    total = len(symbols)
    redownload_count = 0
    append_count = 0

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

            # 检查本地已有数据的边界
            db_start, db_end, db_count = marketdb.get_daily_bounds(conn, symbol)
            existing_start_date = db_start.replace("-", "") if db_start else None
            existing_end_date = db_end.replace("-", "") if db_end else start_date

            # ── 判断：追加 or 全量重新下载 ──────────────────────────
            need_full_redownload = False

            if db_count == 0:
                # 没有历史数据：直接全量下载，无需检测
                need_full_redownload = False  # 走正常追加流程即可（从 start_date 开始）
            elif existing_end_date >= end_date:
                # 数据末尾已是最新，但仍需检查：
                #   1. 是否有复权调整（需全量重载）
                #   2. 是否有历史缺口（existing_start > start_date，需向前回填）
                needs_history_backfill = bool(
                    existing_start_date and existing_start_date > start_date
                )
                adj_changed = _detect_adj_change(conn, symbol, pro)
                time.sleep(0.3)
                if adj_changed:
                    need_full_redownload = True
                elif not needs_history_backfill:
                    # 末尾最新、无复权变化、无历史缺口 → 真的不用动
                    continue
            else:
                # 有新数据需要追加，同时检查历史是否需要重算
                adj_changed = _detect_adj_change(conn, symbol, pro)
                time.sleep(0.3)
                if adj_changed:
                    need_full_redownload = True

            # ── 全量重新下载 ──────────────────────────────────────
            if need_full_redownload:
                progress["message"] = f"[复权重算] {symbol} 检测到分红调整，全量重新下载 ({i + 1}/{total})"
                print(json.dumps(progress, ensure_ascii=False), flush=True)
                # 清除旧数据
                marketdb.delete_symbol_daily(conn, symbol)
                existing_start_date = None
                existing_end_date = start_date
                redownload_count += 1
            else:
                append_count += 1

            # ── 决定实际下载范围 ──────────────────────────────────
            all_new_data = []
            fetch_start = start_date

            if existing_start_date and existing_start_date > start_date:
                # 现有数据起始偏晚，需要补充更早的历史
                try:
                    df_hist = ts.pro_bar(
                        ts_code=symbol,
                        start_date=start_date,
                        end_date=existing_start_date,
                        adj='qfq'
                    )
                    if df_hist is not None and not df_hist.empty:
                        all_new_data.append(df_hist)
                except Exception:
                    pass
                time.sleep(0.3)
                # 历史已回填，尾部追加只需从现有末尾往后取
                fetch_start = existing_end_date
            elif existing_start_date:
                # 已有数据从 start_date 开始，追加时只需下载 existing_end_date 之后
                fetch_start = existing_end_date

            # 补齐中间缺失交易日（精确日历检测，无日历时降级为启发式）
            if not need_full_redownload and db_count:
                check_start = _to_iso_date(existing_start_date or start_date)
                check_end   = _to_iso_date(end_date)
                gaps = _calendar_gaps(conn, symbol, check_start, check_end, financial=False)
                for gap_start, gap_end in gaps:
                    try:
                        df_gap = ts.pro_bar(
                            ts_code=symbol,
                            start_date=gap_start,
                            end_date=gap_end,
                            adj='qfq'
                        )
                        if df_gap is not None and not df_gap.empty:
                            all_new_data.append(df_gap)
                    except Exception:
                        pass
                    time.sleep(0.3)

            # 下载 fetch_start ~ end_date 的数据
            if fetch_start <= end_date:
                try:
                    df = ts.pro_bar(
                        ts_code=symbol,
                        start_date=fetch_start,
                        end_date=end_date,
                        adj='qfq'
                    )
                    if df is not None and not df.empty:
                        all_new_data.append(df)
                except Exception as e:
                    progress["message"] = f"下载 {symbol} 数据失败: {e}"
                    print(json.dumps(progress, ensure_ascii=False), flush=True)

            if not all_new_data:
                continue

            # 合并所有新数据
            df = pd.concat(all_new_data, ignore_index=True) if len(all_new_data) > 1 else all_new_data[0]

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

            # 按日期升序排列，去重
            df = df.sort_values("date").drop_duplicates("date").reset_index(drop=True)

            # UPSERT 写入数据库
            marketdb.upsert_daily(conn, symbol, df.to_dict(orient="records"))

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
    conn.close()
    result = {
        "type": "result",
        "data": {
            "updated_symbols": total,
            "redownloaded": redownload_count,
            "appended": append_count,
            "start_date": start_date,
            "end_date": end_date
        }
    }
    print(json.dumps(result, ensure_ascii=False))


def download_financial_data(
    token: str,
    data_dir: str,
    symbols: list[str] | None = None,
    start_date: str = "20200101",
    end_date: str | None = None,
    financial_dir: str | None = None,
    local_only: bool = False
) -> None:
    """下载股票每日估值指标（PE/PB/市值等）并保存为 CSV。

    使用 daily_basic API 获取每日估值数据，包括 pe, pe_ttm, pb, total_mv, circ_mv 等。
    """
    ts.set_token(token)
    pro = ts.pro_api()

    # 日期格式归一化
    start_date = normalize_date(start_date)
    if end_date is not None:
        end_date = normalize_date(end_date)

    if end_date is None:
        end_date = time.strftime("%Y%m%d")

    save_dir = financial_dir if financial_dir else data_dir
    os.makedirs(save_dir, exist_ok=True)

    conn = marketdb.connect(save_dir)

    # 如果未指定股票代码，决定来源
    if not symbols:
        if local_only:
            # 仅处理本地已有股票（以数据库中的日线为准）
            symbols = marketdb.get_daily_symbols(conn)
            if not symbols:
                conn.close()
                result = {
                    "type": "result",
                    "data": {
                        "financial_updated": 0,
                        "total_symbols": 0,
                        "start_date": start_date,
                        "end_date": end_date,
                        "message": "本地没有任何股票数据，已跳过财务下载"
                    }
                }
                print(json.dumps(result, ensure_ascii=False))
                return
        else:
            # 优先从本地 securities.json 缓存读取
            symbols = load_securities_list(data_dir)

            if not symbols:
                # 缓存不存在，从 API 获取
                try:
                    df_basic = pro.stock_basic(
                        exchange="", list_status="L",
                        fields="ts_code"
                    )
                    symbols = df_basic["ts_code"].tolist() if df_basic is not None and not df_basic.empty else []
                except Exception:
                    symbols = []

            if not symbols:
                symbols = [
                    "000001.SZ", "000002.SZ", "000063.SZ", "000333.SZ",
                    "600000.SH", "600016.SH", "600019.SH", "600036.SH",
                ]

    total = len(symbols)
    success_count = 0

    for i, symbol in enumerate(symbols):
        try:
            progress = {
                "type": "progress",
                "current": i + 1,
                "total": total,
                "message": f"正在下载估值数据 {symbol} ({i + 1}/{total})"
            }
            print(json.dumps(progress, ensure_ascii=False), flush=True)

            # 检查已有财务数据，确定需要下载的日期范围（从数据库读取）
            fin_start, fin_end, fin_count = marketdb.get_financial_bounds(conn, symbol)
            query_start = start_date
            query_end = end_date
            existing_dates: list[str] = []
            existing_start = fin_start.replace("-", "") if fin_start else None

            if fin_count:
                existing_end = fin_end.replace("-", "")
                existing_dates = marketdb.get_financial_dates(conn, symbol)
                # 增量下载：从已有数据的末尾开始
                if existing_end >= start_date:
                    query_start = existing_end

            all_fin_data = []

            # 如果需要补充历史数据（现有数据起始晚于请求起始）
            if existing_start and existing_start > start_date:
                try:
                    df_hist = pro.daily_basic(
                        ts_code=symbol,
                        start_date=start_date,
                        end_date=existing_start,
                        fields="ts_code,trade_date,pe,pe_ttm,pb,ps,ps_ttm,dv_ratio,total_mv,circ_mv"
                    )
                    if df_hist is not None and not df_hist.empty:
                        all_fin_data.append(df_hist)
                    time.sleep(0.3)
                except Exception:
                    pass

            # 补齐已有财务数据中的缺失交易日（精确日历检测，无日历时跳过）
            if fin_count and fin_start and fin_end:
                gaps = _calendar_gaps(
                    conn, symbol,
                    fin_start,                 # 已是 YYYY-MM-DD
                    fin_end,                   # 已是 YYYY-MM-DD
                    financial=True
                )
                for gap_start, gap_end in gaps:
                    try:
                        df_gap = pro.daily_basic(
                            ts_code=symbol,
                            start_date=gap_start,
                            end_date=gap_end,
                            fields="ts_code,trade_date,pe,pe_ttm,pb,ps,ps_ttm,dv_ratio,total_mv,circ_mv"
                        )
                        if df_gap is not None and not df_gap.empty:
                            all_fin_data.append(df_gap)
                    except Exception:
                        pass
                    time.sleep(0.3)

            # 下载增量数据
            if query_start <= query_end:
                df = pro.daily_basic(
                    ts_code=symbol,
                    start_date=query_start,
                    end_date=query_end,
                    fields="ts_code,trade_date,pe,pe_ttm,pb,ps,ps_ttm,dv_ratio,total_mv,circ_mv"
                )
                if df is not None and not df.empty:
                    all_fin_data.append(df)

            if not all_fin_data:
                continue

            df = pd.concat(all_fin_data, ignore_index=True) if len(all_fin_data) > 1 else all_fin_data[0]

            # 格式化列名：trade_date → date
            df = df.rename(columns={"trade_date": "date"})

            # 选择需要的列
            columns = ["date", "pe", "pe_ttm", "pb", "ps", "ps_ttm", "dv_ratio", "total_mv", "circ_mv"]
            df = df[[col for col in columns if col in df.columns]]

            # 日期格式转换：20250102 -> 2025-01-02
            df["date"] = pd.to_datetime(df["date"], format="%Y%m%d").dt.strftime("%Y-%m-%d")

            # 按日期升序排列
            df = df.sort_values("date").reset_index(drop=True)

            # UPSERT 写入数据库
            marketdb.upsert_financial(conn, symbol, df.to_dict(orient="records"))

            success_count += 1
            time.sleep(0.3)

        except Exception as e:
            error_msg = {
                "type": "progress",
                "current": i + 1,
                "total": total,
                "message": f"下载估值数据 {symbol} 失败: {str(e)}"
            }
            print(json.dumps(error_msg, ensure_ascii=False), flush=True)
            continue

    conn.close()
    result = {
        "type": "result",
        "data": {
            "financial_updated": success_count,
            "total_symbols": total,
            "start_date": start_date,
            "end_date": end_date
        }
    }
    print(json.dumps(result, ensure_ascii=False))


def download_stock_basic(
    token: str,
    data_dir: str
) -> None:
    """下载股票基本信息列表并保存为 JSON 缓存。"""
    ts.set_token(token)
    pro = ts.pro_api()

    progress = {
        "type": "progress",
        "current": 1,
        "total": 1,
        "message": "正在下载股票基本信息列表"
    }
    print(json.dumps(progress, ensure_ascii=False), flush=True)

    try:
        df = pro.stock_basic(
            exchange="",
            list_status="L",
            fields="ts_code,symbol,name,area,industry,list_date"
        )

        if df is None or df.empty:
            result = {
                "type": "result",
                "data": {
                    "basic_count": 0,
                    "error": "未获取到股票基本信息"
                }
            }
            print(json.dumps(result, ensure_ascii=False))
            return

        # 保存到 cache 子目录
        cache_dir = os.path.join(data_dir, "cache")
        os.makedirs(cache_dir, exist_ok=True)

        cache_path = os.path.join(cache_dir, "securities.json")
        records = df.to_dict(orient="records")

        # 确保 list_date 为字符串
        for record in records:
            if "list_date" in record and record["list_date"] is not None:
                record["list_date"] = str(record["list_date"])

        with open(cache_path, "w", encoding="utf-8") as f:
            json.dump(records, f, ensure_ascii=False, indent=2)

        # 同步写入数据库 securities 表
        try:
            conn = marketdb.connect(data_dir)
            marketdb.replace_securities(conn, records)
            conn.close()
        except Exception:
            pass

        result = {
            "type": "result",
            "data": {
                "basic_count": len(records),
                "cache_path": cache_path
            }
        }
        print(json.dumps(result, ensure_ascii=False))

    except Exception as e:
        result = {
            "type": "result",
            "data": {
                "basic_count": 0,
                "error": str(e)
            }
        }
        print(json.dumps(result, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser(description="更新历史数据")
    parser.add_argument("--data-dir", required=True, help="数据存储目录")
    parser.add_argument("--token", required=True, help="Tushare API Token")
    parser.add_argument("--symbols", default=None, help="股票代码，逗号分隔")
    parser.add_argument("--start-date", default="20100101", help="起始日期")
    parser.add_argument("--end-date", default=None, help="结束日期")
    parser.add_argument("--refresh-financial", action="store_true", help="下载财务指标数据")
    parser.add_argument("--refresh-basic", action="store_true", help="下载股票基本信息列表")
    parser.add_argument(
        "--refresh-calendar",
        action="store_true",
        help="下载/更新交易日历（SSE，从 --calendar-start 到今天 +90 天）"
    )
    parser.add_argument(
        "--calendar-start",
        default="20100101",
        help="交易日历起始日期，格式 YYYYMMDD（默认 20100101）"
    )
    parser.add_argument("--financial-dir", default=None, help="财务数据存储目录（默认使用 --data-dir）")
    parser.add_argument(
        "--local-only",
        action="store_true",
        help="仅处理本地已有 CSV 对应的股票，不会遍历整个市场"
    )
    parser.add_argument(
        "--force-redownload",
        action="store_true",
        help="清空数据库中本地股票的日线数据后，按起始日期重新下载"
    )
    parser.add_argument(
        "--ensure-warmup-days",
        type=int,
        default=0,
        metavar="N",
        help=(
            "确保 --start-date 前至少有 N 个交易日的历史数据（预热数据）。"
            " 当指定时，实际下载起始日会自动前推约 N*1.5 个日历天，"
            " 以保证策略 lookback 因子（均线/动量等）在起始日已可计算。"
            " 例：--start-date 20150101 --ensure-warmup-days 60"
            " 实际下载起始 ≈ 20141001。"
        )
    )
    args = parser.parse_args()

    # ── ensure-warmup-days：将 start_date 向前延伸 ──────────────────────────
    start_date = normalize_date(args.start_date)
    if args.ensure_warmup_days > 0:
        try:
            base_dt = datetime.strptime(start_date, "%Y%m%d")
            # 60 个交易日 ≈ 90 个日历天（留余量用 1.6 倍）
            calendar_days = int(args.ensure_warmup_days * 1.6)
            warmup_dt = base_dt - timedelta(days=calendar_days)
            warmup_start = warmup_dt.strftime("%Y%m%d")
            # 取较早的日期作为实际起始
            if warmup_start < start_date:
                print(
                    '{"type":"progress","current":0,"total":0,"message":'
                    f'"已将下载起始日从 {start_date} 前推至 {warmup_start}'
                    f'（ensure-warmup-days={args.ensure_warmup_days}）"}}',
                    flush=True
                )
                start_date = warmup_start
        except (ValueError, OverflowError):
            pass  # 日期解析失败则不调整

    symbols = None
    if args.symbols:
        symbols = [s.strip() for s in args.symbols.split(",") if s.strip()]

    # 确保数据目录存在
    os.makedirs(args.data_dir, exist_ok=True)

    # 强制重新下载：先取本地股票列表，再清空其日线数据（仅日线下载进程触发）
    if args.force_redownload and not args.refresh_basic and not args.refresh_financial:
        _conn = marketdb.connect(args.data_dir)
        try:
            local_syms = symbols or marketdb.get_daily_symbols(_conn)
            for _s in local_syms:
                marketdb.delete_symbol_daily(_conn, _s)
        finally:
            _conn.close()
        if local_syms:
            symbols = local_syms

    # 下载股票基本信息
    if args.refresh_basic:
        download_stock_basic(
            token=args.token,
            data_dir=args.data_dir
        )

    # 下载/更新交易日历
    if args.refresh_calendar:
        download_trade_calendar(
            token=args.token,
            data_dir=args.data_dir,
            start_date=args.calendar_start,
        )

    # 下载财务指标数据
    if args.refresh_financial:
        download_financial_data(
            token=args.token,
            data_dir=args.data_dir,
            symbols=symbols,
            start_date=start_date,        # 使用已应用 warmup 调整的起始日
            end_date=args.end_date,
            financial_dir=args.financial_dir,
            local_only=args.local_only
        )

    # 下载日线数据（当没有指定 refresh 标志时，保持原有默认行为）
    if not args.refresh_financial and not args.refresh_basic:
        download_stock_data(
            token=args.token,
            data_dir=args.data_dir,
            symbols=symbols,
            start_date=start_date,        # 使用已应用 warmup 调整的起始日
            end_date=args.end_date,
            local_only=args.local_only
        )


if __name__ == "__main__":
    main()
