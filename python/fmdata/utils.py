"""fmdata 工具函数模块

提供 CSV 读取、股票代码解析/转换、目录确保等基础工具。
支持聚宽和本地两种股票代码格式的互转。

聚宽代码格式：
    000001.XSHE  (深圳)
    600000.XSHG  (上海)

本地代码格式：
    000001.SZ    (深圳)
    600000.SH    (上海)
"""

import os
from typing import Tuple

import pandas as pd


# ── 股票代码格式转换 ──────────────────────────────────────────

def jq_code_to_local(code: str) -> str:
    """将聚宽代码格式转换为本地格式。

    支持已经是本地格式的代码（直接返回）。

    Examples:
        >>> jq_code_to_local('000001.XSHE')
        '000001.SZ'
        >>> jq_code_to_local('600000.XSHG')
        '600000.SH'
        >>> jq_code_to_local('000001.SZ')
        '000001.SZ'
    """
    if not code or '.' not in code:
        return code

    parts = code.split('.', 1)
    suffix = parts[1].upper()

    if suffix == 'XSHE':
        return f'{parts[0]}.SZ'
    elif suffix == 'XSHG':
        return f'{parts[0]}.SH'
    elif suffix in ('SZ', 'SH'):
        return code
    else:
        return code


def local_code_to_jq(code: str) -> str:
    """将本地代码格式转换为聚宽格式。

    Examples:
        >>> local_code_to_jq('000001.SZ')
        '000001.XSHE'
        >>> local_code_to_jq('600000.SH')
        '600000.XSHG'
        >>> local_code_to_jq('000001.XSHE')
        '000001.XSHE'
    """
    if not code or '.' not in code:
        return code

    parts = code.split('.', 1)
    suffix = parts[1].upper()

    if suffix == 'SZ':
        return f'{parts[0]}.XSHE'
    elif suffix == 'SH':
        return f'{parts[0]}.XSHG'
    elif suffix in ('XSHE', 'XSHG'):
        return code
    else:
        return code


def normalize_security_code(code: str) -> str:
    """标准化股票代码为本地格式（内部统一使用）。

    接受任意格式，统一转换为本地格式 (*.SZ / *.SH)。
    如果无法识别后缀，尝试从数字代码推断市场。

    Examples:
        >>> normalize_security_code('000001.XSHE')
        '000001.SZ'
        >>> normalize_security_code('000001.SZ')
        '000001.SZ'
        >>> normalize_security_code('000001')
        '000001.SZ'
        >>> normalize_security_code('600000')
        '600000.SH'
    """
    if not code:
        return code

    # 已有点号分隔
    if '.' in code:
        return jq_code_to_local(code)

    # 纯数字代码，根据编号推断市场
    code_num = code.strip()
    if code_num.startswith(('6', '9')):
        return f'{code_num}.SH'
    else:
        # 0/2/3 开头为深圳
        return f'{code_num}.SZ'


# ── CSV 读取 ──────────────────────────────────────────────

def read_csv(symbol: str) -> pd.DataFrame:
    """读取单只股票的历史行情（现从 SQLite market.db 读取）。

    函数名保留为 read_csv 以兼容现有调用方；数据源已迁移到数据库。
    支持聚宽和本地两种代码格式。

    Args:
        symbol: 股票代码（支持 000001.XSHE 或 000001.SZ 格式）

    Returns:
        DataFrame，列名为 date,open,high,low,close,volume,amount。
        date 为 datetime 且按升序排列。无数据时返回空 DataFrame。
    """
    import marketdb
    from fmdata.config import get_history_dir

    # 统一转为本地格式
    local_symbol = jq_code_to_local(symbol)
    history_dir = get_history_dir()

    try:
        df = marketdb.read_daily_df(history_dir, local_symbol)
        if df.empty:
            return pd.DataFrame()
        required_cols = ['date', 'open', 'high', 'low', 'close', 'volume']
        if not all(col in df.columns for col in required_cols):
            return pd.DataFrame()
        return df
    except Exception:
        return pd.DataFrame()


# ── 通用工具 ──────────────────────────────────────────────

def parse_symbol(symbol: str) -> Tuple[str, str]:
    """解析股票代码，拆分为代码和市场标识。

    Examples:
        >>> parse_symbol("000001.SZ")
        ('000001', 'SZ')
        >>> parse_symbol("600000.XSHG")
        ('600000', 'XSHG')
    """
    if '.' in symbol:
        code, market = symbol.split('.', 1)
        return code, market
    return symbol, ''


def ensure_dir(path: str) -> None:
    """确保目录存在。"""
    os.makedirs(path, exist_ok=True)


def safe_float(val, default: float = 0.0) -> float:
    """安全浮点数转换。"""
    try:
        return float(val)
    except (TypeError, ValueError):
        return default
