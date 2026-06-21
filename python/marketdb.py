#!/usr/bin/env python3
"""marketdb — FutureMon 行情数据 SQLite 访问层

统一管理日线、财务（估值）、证券列表三类数据，取代原先按股票分散的 CSV 文件。

设计要点：
    - 纯标准库实现（sqlite3 + os + json），pandas 仅在需要时延迟导入，
      因此可被轻量查询脚本（query_db.py）直接 import 而不会拖慢启动。
    - 数据库文件位于 history 目录下：{history_dir}/market.db
    - date 列统一存储为 'YYYY-MM-DD' 字符串，字符串排序即等价日期排序。
    - daily / financial 表主键均为 (symbol, date)，写入使用 UPSERT，天然去重有序。

被以下模块共用：
    - update_history.py / check_data.py  （下载写入）
    - migrate_to_sqlite.py               （CSV 迁移）
    - query_db.py                        （Electron 端查询）
    - fmdata.utils / fmdata.data         （策略与回测读取）
"""

import os
import sqlite3
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Sequence

DB_FILENAME = "market.db"

# 日线列（不含 symbol/date 主键）
DAILY_VALUE_COLUMNS = ["open", "high", "low", "close", "volume", "amount"]
# 财务（估值）列
FINANCIAL_VALUE_COLUMNS = [
    "pe", "pe_ttm", "pb", "ps", "ps_ttm", "dv_ratio", "total_mv", "circ_mv"
]
# 证券列表列（不含主键 ts_code）
SECURITY_VALUE_COLUMNS = ["symbol", "name", "area", "industry", "list_date", "type"]
# 交易日历列（不含主键 exchange/date）
CALENDAR_VALUE_COLUMNS = ["is_open"]


# ── 路径与连接 ────────────────────────────────────────────

def get_db_path(history_dir: str) -> str:
    """根据 history 目录返回数据库文件路径。"""
    return os.path.join(history_dir, DB_FILENAME)


def connect(history_dir_or_db: str, *, init: bool = True) -> sqlite3.Connection:
    """打开数据库连接。

    Args:
        history_dir_or_db: history 目录路径，或直接以 .db 结尾的数据库文件路径。
        init: 是否自动建表（默认 True）。

    Returns:
        sqlite3.Connection（row_factory=sqlite3.Row）
    """
    if history_dir_or_db.endswith(".db"):
        db_path = history_dir_or_db
        parent = os.path.dirname(db_path)
        if parent:
            os.makedirs(parent, exist_ok=True)
    else:
        os.makedirs(history_dir_or_db, exist_ok=True)
        db_path = get_db_path(history_dir_or_db)

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    if init:
        init_schema(conn)
    return conn


def init_schema(conn: sqlite3.Connection) -> None:
    """创建表与索引（幂等）。"""
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS daily (
            symbol TEXT NOT NULL,
            date   TEXT NOT NULL,
            open   REAL,
            high   REAL,
            low    REAL,
            close  REAL,
            volume REAL,
            amount REAL,
            PRIMARY KEY (symbol, date)
        );

        CREATE TABLE IF NOT EXISTS financial (
            symbol   TEXT NOT NULL,
            date     TEXT NOT NULL,
            pe       REAL,
            pe_ttm   REAL,
            pb       REAL,
            ps       REAL,
            ps_ttm   REAL,
            dv_ratio REAL,
            total_mv REAL,
            circ_mv  REAL,
            PRIMARY KEY (symbol, date)
        );

        CREATE TABLE IF NOT EXISTS securities (
            ts_code   TEXT PRIMARY KEY,
            symbol    TEXT,
            name      TEXT,
            area      TEXT,
            industry  TEXT,
            list_date TEXT,
            type      TEXT DEFAULT 'stock'
        );

        CREATE INDEX IF NOT EXISTS idx_daily_date ON daily(date);
        CREATE INDEX IF NOT EXISTS idx_financial_symbol_date ON financial(symbol, date);

        CREATE TABLE IF NOT EXISTS trade_calendar (
            exchange TEXT NOT NULL,
            date     TEXT NOT NULL,
            is_open  INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (exchange, date)
        );

        CREATE INDEX IF NOT EXISTS idx_calendar_exchange_date ON trade_calendar(exchange, date);
        """
    )
    conn.commit()


# ── 写入（UPSERT）────────────────────────────────────────

def _to_float(val) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def upsert_daily(conn: sqlite3.Connection, symbol: str, rows: Sequence[dict]) -> int:
    """写入/更新某只股票的日线数据。

    Args:
        rows: 每行为含 date 及 DAILY_VALUE_COLUMNS 键的 dict（date 为 'YYYY-MM-DD'）。

    Returns:
        写入的行数。
    """
    if not rows:
        return 0
    cols = ["symbol", "date"] + DAILY_VALUE_COLUMNS
    placeholders = ",".join("?" for _ in cols)
    update_set = ",".join(f"{c}=excluded.{c}" for c in DAILY_VALUE_COLUMNS)
    sql = (
        f"INSERT INTO daily ({','.join(cols)}) VALUES ({placeholders}) "
        f"ON CONFLICT(symbol, date) DO UPDATE SET {update_set}"
    )
    payload = []
    for r in rows:
        date = str(r.get("date") or "").strip()
        if not date:
            continue
        payload.append(
            [symbol, date] + [_to_float(r.get(c)) for c in DAILY_VALUE_COLUMNS]
        )
    if not payload:
        return 0
    conn.executemany(sql, payload)
    conn.commit()
    return len(payload)


def upsert_financial(conn: sqlite3.Connection, symbol: str, rows: Sequence[dict]) -> int:
    """写入/更新某只股票的财务（估值）数据。"""
    if not rows:
        return 0
    cols = ["symbol", "date"] + FINANCIAL_VALUE_COLUMNS
    placeholders = ",".join("?" for _ in cols)
    update_set = ",".join(f"{c}=excluded.{c}" for c in FINANCIAL_VALUE_COLUMNS)
    sql = (
        f"INSERT INTO financial ({','.join(cols)}) VALUES ({placeholders}) "
        f"ON CONFLICT(symbol, date) DO UPDATE SET {update_set}"
    )
    payload = []
    for r in rows:
        date = str(r.get("date") or "").strip()
        if not date:
            continue
        payload.append(
            [symbol, date] + [_to_float(r.get(c)) for c in FINANCIAL_VALUE_COLUMNS]
        )
    if not payload:
        return 0
    conn.executemany(sql, payload)
    conn.commit()
    return len(payload)


def replace_securities(conn: sqlite3.Connection, records: Sequence[dict]) -> int:
    """全量替换证券列表。

    records 每项至少含 ts_code，其余字段缺省为空。
    """
    conn.execute("DELETE FROM securities")
    cols = ["ts_code"] + SECURITY_VALUE_COLUMNS
    placeholders = ",".join("?" for _ in cols)
    sql = f"INSERT OR REPLACE INTO securities ({','.join(cols)}) VALUES ({placeholders})"
    payload = []
    for r in records:
        ts_code = str(r.get("ts_code") or "").strip()
        if not ts_code:
            continue
        row = [ts_code]
        for c in SECURITY_VALUE_COLUMNS:
            v = r.get(c)
            row.append(None if v is None else str(v))
        payload.append(row)
    if payload:
        conn.executemany(sql, payload)
    conn.commit()
    return len(payload)


def delete_symbol_daily(conn: sqlite3.Connection, symbol: str) -> None:
    """删除某只股票的全部日线数据。"""
    conn.execute("DELETE FROM daily WHERE symbol=?", (symbol,))
    conn.commit()


def clear_all_daily(conn: sqlite3.Connection) -> None:
    """清空全部日线数据（用于强制重新下载）。"""
    conn.execute("DELETE FROM daily")
    conn.commit()


# ── 查询（标准库，返回 dict/list）─────────────────────────

def get_daily_symbols(conn: sqlite3.Connection) -> List[str]:
    """返回 daily 表中所有股票代码（升序）。"""
    cur = conn.execute("SELECT DISTINCT symbol FROM daily ORDER BY symbol")
    return [row[0] for row in cur.fetchall()]


def get_daily_dates(conn: sqlite3.Connection, symbol: str) -> List[str]:
    """返回某只股票的全部交易日（升序）。"""
    cur = conn.execute(
        "SELECT date FROM daily WHERE symbol=? ORDER BY date", (symbol,)
    )
    return [row[0] for row in cur.fetchall()]


def get_daily_bounds(conn: sqlite3.Connection, symbol: str):
    """返回 (start_date, end_date, count)。无数据时返回 ('', '', 0)。"""
    cur = conn.execute(
        "SELECT MIN(date), MAX(date), COUNT(*) FROM daily WHERE symbol=?", (symbol,)
    )
    row = cur.fetchone()
    if not row or row[2] == 0:
        return "", "", 0
    return row[0] or "", row[1] or "", row[2]


def query_daily(
    conn: sqlite3.Connection,
    symbol: str,
    *,
    start: Optional[str] = None,
    end: Optional[str] = None,
    limit: Optional[int] = None,
    offset: Optional[int] = None,
    tail: bool = False,
) -> List[dict]:
    """查询日线数据，结果始终按日期升序返回。

    Args:
        start/end: 日期范围闭区间（'YYYY-MM-DD'）。
        limit: 返回行数上限。
        offset: 配合 limit 的偏移。
        tail: 为 True 且指定 limit 时，取范围内最后 limit 行（最新）。
    """
    where = ["symbol=?"]
    params: List[object] = [symbol]
    if start:
        where.append("date>=?")
        params.append(start)
    if end:
        where.append("date<=?")
        params.append(end)
    where_sql = " AND ".join(where)
    cols = "date," + ",".join(DAILY_VALUE_COLUMNS)

    if tail and limit is not None and offset is None:
        # 取最后 N 行：先降序取，再反转
        sql = f"SELECT {cols} FROM daily WHERE {where_sql} ORDER BY date DESC LIMIT ?"
        rows = conn.execute(sql, params + [limit]).fetchall()
        rows = list(reversed(rows))
    else:
        sql = f"SELECT {cols} FROM daily WHERE {where_sql} ORDER BY date ASC"
        if limit is not None:
            sql += " LIMIT ?"
            params.append(limit)
            if offset is not None:
                sql += " OFFSET ?"
                params.append(offset)
        rows = conn.execute(sql, params).fetchall()

    return [dict(r) for r in rows]


def count_daily(conn: sqlite3.Connection, symbol: str,
                start: Optional[str] = None, end: Optional[str] = None) -> int:
    """统计某股票（可选日期范围）日线行数。"""
    where = ["symbol=?"]
    params: List[object] = [symbol]
    if start:
        where.append("date>=?")
        params.append(start)
    if end:
        where.append("date<=?")
        params.append(end)
    sql = "SELECT COUNT(*) FROM daily WHERE " + " AND ".join(where)
    return conn.execute(sql, params).fetchone()[0]


def get_financial_bounds(conn: sqlite3.Connection, symbol: str):
    """返回财务数据 (start_date, end_date, count)。"""
    cur = conn.execute(
        "SELECT MIN(date), MAX(date), COUNT(*) FROM financial WHERE symbol=?", (symbol,)
    )
    row = cur.fetchone()
    if not row or row[2] == 0:
        return "", "", 0
    return row[0] or "", row[1] or "", row[2]


def get_financial_dates(conn: sqlite3.Connection, symbol: str) -> List[str]:
    """返回某只股票的全部财务数据日期（升序）。"""
    cur = conn.execute(
        "SELECT date FROM financial WHERE symbol=? ORDER BY date", (symbol,)
    )
    return [row[0] for row in cur.fetchall()]


def get_financial_preview(conn: sqlite3.Connection, symbol: str, limit: int = 10) -> List[dict]:
    """返回某股票最近 limit 条财务数据（按日期升序）。"""
    cols = "date," + ",".join(FINANCIAL_VALUE_COLUMNS)
    rows = conn.execute(
        f"SELECT {cols} FROM financial WHERE symbol=? ORDER BY date DESC LIMIT ?",
        (symbol, limit),
    ).fetchall()
    return [dict(r) for r in reversed(rows)]


def get_overview_rows(conn: sqlite3.Connection) -> List[dict]:
    """按股票聚合日线概况：symbol, start, end, count。一条 SQL 完成，适合列表页。"""
    rows = conn.execute(
        "SELECT symbol, MIN(date) AS start, MAX(date) AS end, COUNT(*) AS rows "
        "FROM daily GROUP BY symbol"
    ).fetchall()
    return [dict(r) for r in rows]


def get_securities(conn: sqlite3.Connection) -> List[dict]:
    """返回全部证券列表记录。"""
    rows = conn.execute(
        "SELECT ts_code, symbol, name, area, industry, list_date, type FROM securities"
    ).fetchall()
    return [dict(r) for r in rows]


def get_security_name_map(conn: sqlite3.Connection) -> Dict[str, str]:
    """返回 ts_code → name 映射。"""
    rows = conn.execute("SELECT ts_code, name FROM securities").fetchall()
    return {r[0]: (r[1] or r[0]) for r in rows}


def get_all_trade_days(conn: sqlite3.Connection,
                       start: Optional[str] = None,
                       end: Optional[str] = None) -> List[str]:
    """返回全市场出现过的所有交易日（升序去重）。"""
    where = []
    params: List[object] = []
    if start:
        where.append("date>=?")
        params.append(start)
    if end:
        where.append("date<=?")
        params.append(end)
    sql = "SELECT DISTINCT date FROM daily"
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY date"
    return [row[0] for row in conn.execute(sql, params).fetchall()]


def get_day_rows(conn: sqlite3.Connection, date: str) -> List[dict]:
    """返回某一交易日全部股票的行（用于回测构造当日行情）。"""
    cols = "symbol,date," + ",".join(DAILY_VALUE_COLUMNS)
    rows = conn.execute(
        f"SELECT {cols} FROM daily WHERE date=?", (date,)
    ).fetchall()
    return [dict(r) for r in rows]


def has_any_daily(conn: sqlite3.Connection) -> bool:
    """数据库是否已有任何日线数据。"""
    row = conn.execute("SELECT 1 FROM daily LIMIT 1").fetchone()
    return row is not None


# ── 交易日历 ─────────────────────────────────────────────

def upsert_trade_calendar(
    conn: sqlite3.Connection, records: Sequence[dict], exchange: str = "SSE"
) -> int:
    """写入/更新交易日历。

    records 每项至少含 cal_date（YYYYMMDD 或 YYYY-MM-DD）和 is_open（0/1）。
    统一转为 YYYY-MM-DD 后写入，保证与 daily 表 date 格式一致。
    """
    if not records:
        return 0
    sql = (
        "INSERT INTO trade_calendar (exchange, date, is_open) VALUES (?,?,?) "
        "ON CONFLICT(exchange, date) DO UPDATE SET is_open=excluded.is_open"
    )
    payload = []
    for r in records:
        raw_date = str(r.get("cal_date") or r.get("date") or "").strip()
        if not raw_date:
            continue
        # 统一转 YYYY-MM-DD
        if len(raw_date) == 8 and "-" not in raw_date:
            date_str = f"{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:]}"
        else:
            date_str = raw_date
        is_open = int(r.get("is_open", 0) or 0)
        exch = str(r.get("exchange") or exchange)
        payload.append((exch, date_str, is_open))
    if not payload:
        return 0
    conn.executemany(sql, payload)
    conn.commit()
    return len(payload)


def get_calendar_bounds(
    conn: sqlite3.Connection, exchange: str = "SSE"
) -> tuple:
    """返回日历 (start_date, end_date, count)。无数据时返回 ('', '', 0)。"""
    cur = conn.execute(
        "SELECT MIN(date), MAX(date), COUNT(*) FROM trade_calendar WHERE exchange=?",
        (exchange,),
    )
    row = cur.fetchone()
    if not row or (row[2] == 0):
        return "", "", 0
    return row[0] or "", row[1] or "", row[2]


def get_trading_days(
    conn: sqlite3.Connection,
    start: str,
    end: str,
    exchange: str = "SSE",
) -> List[str]:
    """返回 [start, end] 闭区间内所有交易日（is_open=1，升序，YYYY-MM-DD 格式）。"""
    cur = conn.execute(
        "SELECT date FROM trade_calendar "
        "WHERE exchange=? AND date>=? AND date<=? AND is_open=1 "
        "ORDER BY date",
        (exchange, start, end),
    )
    return [row[0] for row in cur.fetchall()]


def has_calendar_coverage(
    conn: sqlite3.Connection,
    start: str,
    end: str,
    exchange: str = "SSE",
) -> bool:
    """检查日历是否完整覆盖 [start, end] 区间（宽松判断：该区间有任意记录即视为覆盖）。"""
    cal_start, cal_end, cal_count = get_calendar_bounds(conn, exchange)
    if cal_count == 0:
        return False
    return cal_start <= start and cal_end >= end


def find_missing_days(
    conn: sqlite3.Connection,
    symbol: str,
    start: str,
    end: str,
    exchange: str = "SSE",
) -> List[str]:
    """对比交易日历与 daily 表，返回精确缺失的交易日列表（YYYY-MM-DD，升序）。

    若日历未覆盖该区间则抛出 RuntimeError，调用方应先确保日历已下载。
    """
    if not has_calendar_coverage(conn, start, end, exchange):
        raise RuntimeError(
            f"交易日历未覆盖 [{start}, {end}]，请先下载日历（--refresh-calendar）"
        )

    trading_days = set(get_trading_days(conn, start, end, exchange))
    existing = set(get_daily_dates(conn, symbol))
    # 只关心 [start, end] 内的现有日期
    existing_in_range = {d for d in existing if start <= d <= end}
    missing = sorted(trading_days - existing_in_range)
    return missing


def find_missing_financial_days(
    conn: sqlite3.Connection,
    symbol: str,
    start: str,
    end: str,
    exchange: str = "SSE",
) -> List[str]:
    """同 find_missing_days，但针对 financial 表。"""
    if not has_calendar_coverage(conn, start, end, exchange):
        raise RuntimeError(
            f"交易日历未覆盖 [{start}, {end}]，请先下载日历（--refresh-calendar）"
        )

    trading_days = set(get_trading_days(conn, start, end, exchange))
    existing = set(get_financial_dates(conn, symbol))
    existing_in_range = {d for d in existing if start <= d <= end}
    missing = sorted(trading_days - existing_in_range)
    return missing


def group_days_into_segments(
    days: List[str],
    all_trading_days: List[str],
) -> List[tuple]:
    """将交易日列表按日历相邻性分组为 (start_YYYYMMDD, end_YYYYMMDD) 片段列表。

    相邻定义：两个日期在 all_trading_days 中的索引差为 1。
    这样可把连续缺失段合并为一次 API 请求，节省调用次数。
    """
    if not days:
        return []
    idx_map = {d: i for i, d in enumerate(all_trading_days)}
    sorted_days = sorted(days)

    segments: List[tuple] = []
    seg_start = sorted_days[0]
    seg_prev = sorted_days[0]

    for day in sorted_days[1:]:
        prev_idx = idx_map.get(seg_prev, -1)
        curr_idx = idx_map.get(day, -1)
        if prev_idx >= 0 and curr_idx == prev_idx + 1:
            seg_prev = day  # 相邻，延伸当前片段
        else:
            segments.append(
                (seg_start.replace("-", ""), seg_prev.replace("-", ""))
            )
            seg_start = day
            seg_prev = day
    segments.append((seg_start.replace("-", ""), seg_prev.replace("-", "")))
    return segments


# ── 缺失交易日计算 ────────────────────────────────────────

def find_missing_trade_days(dates_sorted: List[str], min_gap_days: int = 3) -> List[str]:
    """在升序日期序列中，按工作日规则找出疑似缺失的交易日。

    与原 CSV 方案的启发式保持一致：相邻间隔超过 min_gap_days 时，
    补全中间的非周末日期。
    """
    if len(dates_sorted) < 2:
        return []
    date_set = set(dates_sorted)
    missing: List[str] = []
    for i in range(1, len(dates_sorted)):
        try:
            prev = datetime.strptime(dates_sorted[i - 1], "%Y-%m-%d")
            curr = datetime.strptime(dates_sorted[i], "%Y-%m-%d")
        except (ValueError, TypeError):
            continue
        if (curr - prev).days > min_gap_days:
            d = prev + timedelta(days=1)
            while d < curr:
                if d.weekday() < 5:
                    ds = d.strftime("%Y-%m-%d")
                    if ds not in date_set:
                        missing.append(ds)
                d += timedelta(days=1)
    return missing


def estimate_missing_count(start: str, end: str, count: int) -> int:
    """估算缺失交易日数量 = 区间内工作日数 - 实际行数（用于列表页，避免逐日扫描）。"""
    if not start or not end or count <= 0:
        return 0
    try:
        s = datetime.strptime(start, "%Y-%m-%d")
        e = datetime.strptime(end, "%Y-%m-%d")
    except (ValueError, TypeError):
        return 0
    workdays = 0
    d = s
    while d <= e:
        if d.weekday() < 5:
            workdays += 1
        d += timedelta(days=1)
    diff = workdays - count
    return diff if diff > 0 else 0


# ── pandas 适配（供 fmdata 使用，延迟导入 pandas）─────────

# 进程内只读连接缓存：避免在慢速卷上对每只股票反复开/关数据库连接。
# 回测时策略会对数千只股票各调一次 read_daily_df，复用连接可大幅提速。
_READ_CONN_CACHE: Dict[str, sqlite3.Connection] = {}


def get_read_conn(history_dir_or_db: str) -> Optional[sqlite3.Connection]:
    """返回缓存的只读连接（按 db 路径复用），数据库不存在时返回 None。"""
    if history_dir_or_db.endswith(".db"):
        db_path = history_dir_or_db
    else:
        db_path = get_db_path(history_dir_or_db)
    if not os.path.exists(db_path):
        return None
    conn = _READ_CONN_CACHE.get(db_path)
    if conn is not None:
        return conn
    conn = connect(db_path, init=False)
    _READ_CONN_CACHE[db_path] = conn
    return conn


def close_read_conns() -> None:
    """关闭并清空所有缓存的只读连接。"""
    for conn in _READ_CONN_CACHE.values():
        try:
            conn.close()
        except Exception:
            pass
    _READ_CONN_CACHE.clear()


def read_daily_df(history_dir: str, symbol: str):
    """读取某股票全部日线为 DataFrame（列：date,open,high,low,close,volume,amount）。

    date 为 pandas datetime，按日期升序。无数据返回空 DataFrame。
    """
    import pandas as pd

    conn = get_read_conn(history_dir)
    if conn is None:
        return pd.DataFrame()
    rows = query_daily(conn, symbol)
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame(rows)
    df["date"] = pd.to_datetime(df["date"])
    for col in DAILY_VALUE_COLUMNS:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)
        else:
            df[col] = 0.0
    df = df.sort_values("date").reset_index(drop=True)
    return df


def read_financial_df(history_dir: str, symbol: str):
    """读取某股票全部财务数据为 DataFrame。date 为 datetime，按日期升序。"""
    import pandas as pd

    conn = get_read_conn(history_dir)
    if conn is None:
        return pd.DataFrame()
    cols = "date," + ",".join(FINANCIAL_VALUE_COLUMNS)
    rows = conn.execute(
        f"SELECT {cols} FROM financial WHERE symbol=? ORDER BY date", (symbol,)
    ).fetchall()
    data = [dict(r) for r in rows]
    if not data:
        return pd.DataFrame()
    df = pd.DataFrame(data)
    df["date"] = pd.to_datetime(df["date"])
    return df


# ── CSV → SQLite 自动迁移 ─────────────────────────────────

def _read_csv_dicts(path: str) -> List[dict]:
    """用标准库 csv 读取 CSV 为 list[dict]（仅保留含 date 的行）。"""
    import csv

    rows: List[dict] = []
    try:
        with open(path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for r in reader:
                if r.get("date"):
                    rows.append(r)
    except Exception:
        pass
    return rows


def migrate_csv_directory(conn: sqlite3.Connection, data_dir: str) -> dict:
    """将 data_dir 下的 CSV 与 securities.json 灌入数据库（静默，无进度输出）。"""
    daily_rows = 0
    financial_rows = 0
    daily_files = 0
    financial_files = 0

    if os.path.isdir(data_dir):
        for fname in sorted(os.listdir(data_dir)):
            if not fname.endswith(".csv"):
                continue
            path = os.path.join(data_dir, fname)
            if fname.endswith("_financial.csv"):
                symbol = fname[:-len("_financial.csv")]
                financial_rows += upsert_financial(conn, symbol, _read_csv_dicts(path))
                financial_files += 1
            else:
                symbol = fname[:-len(".csv")]
                daily_rows += upsert_daily(conn, symbol, _read_csv_dicts(path))
                daily_files += 1

    securities_count = 0
    cache_path = os.path.join(data_dir, "cache", "securities.json")
    if os.path.exists(cache_path):
        try:
            import json
            with open(cache_path, "r", encoding="utf-8") as f:
                records = json.load(f)
            securities_count = replace_securities(conn, records)
        except Exception:
            pass

    return {
        "daily_files": daily_files,
        "daily_rows": daily_rows,
        "financial_files": financial_files,
        "financial_rows": financial_rows,
        "securities": securities_count,
    }


def _has_csv_files(data_dir: str) -> bool:
    if not os.path.isdir(data_dir):
        return False
    for fname in os.listdir(data_dir):
        if fname.endswith(".csv"):
            return True
    return False


def ensure_db_ready(data_dir: str) -> str:
    """确保数据库可用：若日线为空但目录存在 CSV，则自动迁移。

    用于读取入口（回测、查询脚本），让旧 CSV 用户无需手动迁移即可使用。

    Returns:
        数据库文件路径。
    """
    conn = connect(data_dir)
    try:
        if not has_any_daily(conn) and _has_csv_files(data_dir):
            migrate_csv_directory(conn, data_dir)
    finally:
        conn.close()
    return get_db_path(data_dir)
