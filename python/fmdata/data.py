"""fmdata 数据查询模块

提供与聚宽对齐的数据查询 API：
    - get_price: 获取单只股票历史行情
    - get_all_securities: 获取全市场股票列表
    - get_extras: 获取 ST 状态等额外信息
    - history: 批量获取最近 N 期数据

回测模式下支持数据截断：
    - set_backtest_cutoff: 设置回测截止时间
    - clear_backtest_cutoff: 清除回测截止时间
    防止回测中看到未来数据
"""

import json
import os
from typing import List, Optional, Union

import pandas as pd

from fmdata.config import (
    get_securities_cache_file,
    get_history_dir,
)
from fmdata.utils import read_csv, parse_symbol


class FmdataError(Exception):
    """fmdata 自定义异常基类。"""
    pass


# 回测数据截断状态
_backtest_cutoff: Optional[str] = None  # 'YYYY-MM-DD' 或 None


def set_backtest_cutoff(dt: Optional[str]) -> None:
    """设置回测截止时间。

    回测模式下，get_price() 等函数会截断到此日期，
    防止策略看到未来数据。

    Args:
        dt: 截止日期字符串 'YYYY-MM-DD'，None 表示不截断
    """
    global _backtest_cutoff
    _backtest_cutoff = dt


def clear_backtest_cutoff() -> None:
    """清除回测截止时间。"""
    global _backtest_cutoff
    _backtest_cutoff = None


def get_backtest_cutoff() -> Optional[str]:
    """获取当前回测截止时间。

    Returns:
        截止日期字符串或 None
    """
    return _backtest_cutoff


def get_price(
    security: str,
    count: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    fields: Optional[List[str]] = None,
) -> pd.DataFrame:
    """获取单只股票的历史行情数据。

    从本地 CSV 文件读取，支持按数量、起止日期过滤，支持指定字段。
    回测模式下，若 end_date 未指定，自动使用 current_dt 作为截止日期。

    Args:
        security: 股票代码，如 "000001.SZ"
        count: 返回最近 N 条记录（与 start_date 互斥，优先使用 count）
        start_date: 起始日期，格式 "YYYY-MM-DD"
        end_date: 结束日期，格式 "YYYY-MM-DD"
        fields: 需要返回的字段列表，如 ["open", "close"]。
                默认返回全部字段 (date,open,high,low,close,volume,amount)

    Returns:
        DataFrame，行索引为 date，列为请求字段。
        文件不存在或数据为空时返回空 DataFrame。
    """
    df = read_csv(security)
    if df.empty:
        return pd.DataFrame()

    # 按日期过滤
    if start_date is not None:
        start_dt = pd.to_datetime(start_date)
        df = df[df['date'] >= start_dt]

    # 回测模式：自动截断到 current_dt
    if end_date is not None:
        end_dt = pd.to_datetime(end_date)
        df = df[df['date'] <= end_dt]
    elif _backtest_cutoff is not None:
        # 未指定 end_date 时，在回测模式下自动截断
        cutoff_dt = pd.to_datetime(_backtest_cutoff)
        df = df[df['date'] <= cutoff_dt]

    # 按数量截取最近 N 条
    if count is not None:
        df = df.tail(count)

    # 重置索引
    df = df.reset_index(drop=True)

    # 设置 date 为行索引
    df = df.set_index('date')

    # 字段过滤
    if fields is not None:
        available_fields = [f for f in fields if f in df.columns]
        df = df[available_fields]

    return df


def get_all_securities(
    types: Optional[List[str]] = None,
    date: Optional[str] = None,
) -> pd.DataFrame:
    """获取全市场股票列表。

    优先读取 <dataPath>/cache/securities.json 缓存文件；
    若缓存不存在则扫描 history/ 目录下的 CSV 文件名。

    Args:
        types: 证券类型过滤列表，如 ["stock"]。目前仅支持 "stock"。
        date: 指定日期的股票列表（暂未实现日期过滤，保留参数兼容）

    Returns:
        DataFrame，列名为 code, display_name, start_date, end_date, type。
        索引为股票代码（如 "000001.SZ"）。
    """
    if types is None:
        types = ['stock']

    # 尝试从缓存加载
    securities_df = _load_securities_cache()
    if securities_df is not None and not securities_df.empty:
        # 按类型过滤
        if 'stock' in types:
            filtered = securities_df[securities_df['type'] == 'stock']
        else:
            filtered = securities_df[securities_df['type'].isin(types)]
        return filtered

    # 缓存不存在，扫描 history 目录
    return _scan_history_dir()


def get_extras(
    info: str,
    securities: List[str],
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> pd.DataFrame:
    """获取额外信息（如 ST 状态）。

    目前仅支持 info='is_st'，从证券列表缓存中匹配名称含 "ST" 的股票。

    Args:
        info: 信息类型，目前仅支持 "is_st"
        securities: 股票代码列表，如 ["000001.SZ", "000002.SZ"]
        start_date: 起始日期（保留参数，暂未实现）
        end_date: 结束日期（保留参数，暂未实现）

    Returns:
        DataFrame，列名为 securities 中的代码，行索引为日期，
        值为布尔型表示是否为 ST。
    """
    if info != 'is_st':
        return pd.DataFrame()

    # 从缓存中获取股票列表
    all_securities = _load_securities_cache()
    if all_securities is None or all_securities.empty:
        # 没有缓存，全部返回 False
        return pd.DataFrame(columns=securities)

    # 找出名称含 ST 的股票
    st_set = set()
    if 'display_name' in all_securities.columns:
        for idx, row in all_securities.iterrows():
            name = str(row.get('display_name', ''))
            # code 在索引中
            code = str(idx)
            if 'ST' in name.upper():
                st_set.add(code)

    # 构建结果 DataFrame
    result_data = {}
    for security in securities:
        result_data[security] = security in st_set

    df = pd.DataFrame([result_data])
    # 使用当前日期作为索引
    today = pd.Timestamp.now().strftime('%Y-%m-%d')
    df.index = [today]
    df.index.name = 'date'

    return df


def history(
    count: int,
    unit: str = '1d',
    field: str = 'close',
    security_list: Optional[List[str]] = None,
    df: bool = True,
) -> Union[pd.DataFrame, dict]:
    """批量获取最近 N 期行情数据。

    对齐聚宽 history(count, unit, field, security_list, df) 接口。

    Args:
        count: 获取最近 N 期数据
        unit: 时间周期，目前仅支持 "1d"（日线）
        field: 查询字段，如 "close", "open", "high", "low", "volume"
        security_list: 股票代码列表，如 ["000001.SZ", "600000.SH"]
        df: 是否返回 DataFrame 格式。True 返回 DataFrame，False 返回 dict

    Returns:
        df=True 时：DataFrame，列索引为 security code，行索引为 date
        df=False 时：dict，{security: {date: value}}
    """
    if security_list is None:
        return pd.DataFrame() if df else {}

    if unit != '1d':
        # 目前仅支持日线
        return pd.DataFrame() if df else {}

    result_dict = {}
    for security in security_list:
        price_df = get_price(security, count=count, fields=[field])
        if not price_df.empty:
            # price_df 的索引是 date，列是 field
            code, _ = parse_symbol(security)
            result_dict[code] = price_df[field]

    if not result_dict:
        return pd.DataFrame() if df else {}

    # 构建结果 DataFrame：列索引为 security code，行索引为 date
    result_df = pd.DataFrame(result_dict)
    result_df.index.name = 'date'

    if df:
        return result_df
    else:
        return result_df.to_dict()


def _load_securities_cache() -> Optional[pd.DataFrame]:
    """从 securities.json 缓存加载股票列表。

    缓存文件格式：
    [
        {"code": "000001.SZ", "display_name": "平安银行", "start_date": "1991-04-03",
         "end_date": "2200-01-01", "type": "stock"},
        ...
    ]

    Returns:
        DataFrame 或 None（缓存不存在时）
    """
    cache_file = get_securities_cache_file()
    if not os.path.exists(cache_file):
        return None

    try:
        with open(cache_file, 'r', encoding='utf-8') as f:
            data = json.load(f)

        if not data:
            return None

        df = pd.DataFrame(data)

        # 确保必要的列存在
        required = ['code', 'display_name', 'start_date', 'end_date', 'type']
        for col in required:
            if col not in df.columns:
                return None

        # 设置 code 为索引
        df = df.set_index('code')
        return df
    except (json.JSONDecodeError, OSError):
        return None


def _scan_history_dir() -> pd.DataFrame:
    """扫描 history/ 目录下的 CSV 文件名，构建股票列表。

    当 securities.json 缓存不存在时的回退方案。
    从文件名提取股票代码，CSV 第一行获取起始和结束日期。

    Returns:
        DataFrame，列名为 code, display_name, start_date, end_date, type。
        索引为股票代码。
    """
    history_dir_path = get_history_dir()
    if not os.path.exists(history_dir_path):
        return pd.DataFrame(columns=['code', 'display_name', 'start_date', 'end_date', 'type'])

    records = []
    for filename in os.listdir(history_dir_path):
        if not filename.endswith('.csv'):
            continue

        symbol = filename[:-4]  # 去掉 .csv
        code, market = parse_symbol(symbol)

        # 尝试读取 CSV 获取日期范围
        csv_path = os.path.join(history_dir_path, filename)
        start_date = ''
        end_date = ''

        try:
            with open(csv_path, 'r', encoding='utf-8') as f:
                lines = f.readlines()
            if len(lines) >= 2:
                # 第一行是列名，第二行是第一条数据
                parts = lines[1].strip().split(',')
                if parts:
                    start_date = parts[0]
                # 最后一行是最新数据
                parts = lines[-1].strip().split(',')
                if parts:
                    end_date = parts[0]
        except (OSError, IndexError):
            pass

        records.append({
            'code': symbol,
            'display_name': symbol,  # 无缓存时用代码替代名称
            'start_date': start_date,
            'end_date': end_date,
            'type': 'stock',
        })

    if not records:
        return pd.DataFrame(columns=['code', 'display_name', 'start_date', 'end_date', 'type'])

    df = pd.DataFrame(records)
    df = df.set_index('code')
    return df


def _code_to_symbol(code: str, securities_df: pd.DataFrame) -> Optional[str]:
    """将 code 转换为 symbol 格式。

    在 securities_df 的索引中查找匹配的 code。

    Args:
        code: 股票代码，可能是 "000001.SZ" 或 "000001"
        securities_df: 股票列表 DataFrame

    Returns:
        完整的 symbol 或 None
    """
    # 先尝试直接匹配索引
    if code in securities_df.index:
        return code

    # 尝试带后缀匹配
    for idx in securities_df.index:
        idx_code, _ = parse_symbol(str(idx))
        if idx_code == code:
            return str(idx)

    return None
