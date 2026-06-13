"""fmdata 工具函数模块

提供 CSV 读取、股票代码解析、目录确保等基础工具。
"""

import os
from typing import Tuple

import pandas as pd


def read_csv(symbol: str) -> pd.DataFrame:
    """从 history/ 目录读取单只股票的历史行情 CSV。

    CSV 格式要求：首行为列名 date,open,high,low,close,volume,amount

    Args:
        symbol: 股票代码，如 "000001.SZ"

    Returns:
        DataFrame，列名为 date,open,high,low,close,volume,amount。
        若文件不存在或读取失败，返回空 DataFrame。
    """
    from fmdata.config import get_history_dir

    history_dir = get_history_dir()
    csv_path = os.path.join(history_dir, f'{symbol}.csv')

    if not os.path.exists(csv_path):
        return pd.DataFrame()

    try:
        df = pd.read_csv(csv_path, encoding='utf-8')
        # 确保列名一致
        required_cols = ['date', 'open', 'high', 'low', 'close', 'volume', 'amount']
        if not all(col in df.columns for col in required_cols):
            return pd.DataFrame()

        # 日期转 datetime 并排序
        df['date'] = pd.to_datetime(df['date'])
        df = df.sort_values('date').reset_index(drop=True)

        # 数值列转为 float
        for col in ['open', 'high', 'low', 'close', 'volume', 'amount']:
            df[col] = pd.to_numeric(df[col], errors='coerce').fillna(0.0)

        return df
    except Exception:
        return pd.DataFrame()


def parse_symbol(symbol: str) -> Tuple[str, str]:
    """解析股票代码，拆分为代码和市场标识。

    Args:
        symbol: 股票代码，如 "000001.SZ"

    Returns:
        (code, market) 元组，如 ("000001", "SZ")

    Examples:
        >>> parse_symbol("000001.SZ")
        ('000001', 'SZ')
        >>> parse_symbol("600000.SH")
        ('600000', 'SH')
    """
    if '.' in symbol:
        code, market = symbol.split('.', 1)
        return code, market
    return symbol, ''


def ensure_dir(path: str) -> None:
    """确保目录存在，若不存在则递归创建。

    Args:
        path: 目录路径
    """
    os.makedirs(path, exist_ok=True)


def safe_float(val, default: float = 0.0) -> float:
    """安全浮点数转换，转换失败时返回默认值。

    Args:
        val: 待转换的值
        default: 转换失败时的默认返回值

    Returns:
        转换后的浮点数
    """
    try:
        return float(val)
    except (TypeError, ValueError):
        return default
