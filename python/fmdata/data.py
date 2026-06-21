"""fmdata 数据查询模块

提供完全兼容聚宽的数据查询 API：
    - get_price: 获取历史行情（兼容聚宽参数签名）
    - get_bars: 获取历史 bar 数据
    - get_all_securities: 获取全市场股票列表
    - get_extras: 获取 ST 状态等额外信息
    - get_fundamentals: 获取财务基本面数据
    - history: 批量获取最近 N 期数据
    - attribute_history: 获取多字段历史数据
    - get_current_data: 获取当前 tick 数据
    - get_trade_days: 获取交易日列表
    - get_security_info: 获取单只证券信息
    - get_index_stocks: 获取指数成分股
    - get_industry_stocks: 获取行业成分股
    - get_industries: 获取行业列表
    - normalize_code: 股票代码标准化

回测模式下支持数据截断防止未来数据泄漏。
"""

import json
import os
from typing import Dict, List, Optional, Union

import pandas as pd

from fmdata.config import (
    get_securities_cache_file,
    get_history_dir,
    get_financial_dir,
)
from fmdata.utils import (
    read_csv, parse_symbol, safe_float,
    jq_code_to_local, local_code_to_jq, normalize_security_code,
)


# ── 回测数据截断 ──────────────────────────────────────────

_backtest_cutoff: Optional[str] = None

# ── 回测数据缓存 ──────────────────────────────────────────
# 在回测模式下，同一只股票的完整日线会被反复查询（每周买入扫描时）。
# 用模块级缓存保存完整 DataFrame（以 DatetimeIndex 存储），只从磁盘读一次。
_backtest_df_cache: Dict[str, pd.DataFrame] = {}


def _get_cached_df(local_symbol: str) -> pd.DataFrame:
    """回测模式专用：返回带 DatetimeIndex 的完整日线 DataFrame，进程内只读一次磁盘。"""
    if local_symbol not in _backtest_df_cache:
        import marketdb
        history_dir = get_history_dir()
        df = marketdb.read_daily_df(history_dir, local_symbol)
        if df.empty:
            _backtest_df_cache[local_symbol] = df
        else:
            # 字段映射：amount → money（聚宽兼容）已在上层处理，这里只需 DatetimeIndex
            df = df.set_index('date').sort_index()
            _backtest_df_cache[local_symbol] = df
    return _backtest_df_cache[local_symbol]


def clear_data_cache() -> None:
    """清空回测数据缓存（回测结束后调用，释放内存）。"""
    _backtest_df_cache.clear()


def set_backtest_cutoff(dt: Optional[str]) -> None:
    """设置回测截止时间（防止策略看到未来数据）。"""
    global _backtest_cutoff
    _backtest_cutoff = dt


def clear_backtest_cutoff() -> None:
    """清除回测截止时间。"""
    global _backtest_cutoff
    _backtest_cutoff = None


def get_backtest_cutoff() -> Optional[str]:
    """获取当前回测截止时间。"""
    return _backtest_cutoff


# ── 聚宽兼容 API ──────────────────────────────────────────

def normalize_code(code: str) -> str:
    """股票代码标准化 — 兼容聚宽 normalize_code。

    将各种格式的股票代码转为聚宽标准格式。
    本系统内部使用本地格式，此函数仅做格式转换展示用。

    聚宽用法:
        normalize_code('SZ000001')  → '000001.XSHE'
        normalize_code('000001')    → '000001.XSHE'

    本系统:
        normalize_code('000001.XSHE') → '000001.XSHE' (不变)
        normalize_code('000001.SZ')   → '000001.XSHE'
        normalize_code('000001')      → '000001.XSHE'

    Args:
        code: 任意格式的股票代码

    Returns:
        聚宽标准格式代码
    """
    if not code:
        return code

    # 处理 SZ000001 / SH600000 格式
    upper = code.upper()
    if upper.startswith('SZ'):
        return f'{upper[2:]}.XSHE'
    elif upper.startswith('SH'):
        return f'{upper[2:]}.XSHG'

    # 统一到本地格式再转聚宽
    local = normalize_security_code(code)
    return local_code_to_jq(local)


def get_price(
    security: Union[str, List[str]],
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    frequency: str = 'daily',
    fields: Optional[List[str]] = None,
    skip_paused: bool = False,
    fq: str = 'pre',
    count: Optional[int] = None,
    panel: bool = True,
    fill_paused: bool = True,
) -> pd.DataFrame:
    """获取历史行情 — 完全兼容聚宽 get_price。

    聚宽用法:
        # 获取单只股票
        df = get_price('000001.XSHE', start_date='2024-01-01', end_date='2024-12-31')
        df = get_price('000001.XSHE', count=20, end_date='2024-12-31')

        # 获取多只股票（返回 panel 或 DataFrame）
        df = get_price(['000001.XSHE', '600000.XSHG'], count=20, fields=['close'])

    Args:
        security: 单只股票代码(str)或多只股票列表(list)
        start_date: 起始日期 'YYYY-MM-DD'
        end_date: 结束日期 'YYYY-MM-DD'
        frequency: 'daily' / '1d' / 'minute' / '1m'（目前仅支持日线）
        fields: 字段列表 ['open','close','high','low','volume','money']
        skip_paused: 是否跳过停牌日
        fq: 复权方式 'pre'前复权 / 'post'后复权 / None不复权
        count: 返回最近 N 条
        panel: 多股票时是否返回 Panel 格式（已废弃，忽略）
        fill_paused: 是否填充停牌数据

    Returns:
        单只股票: DataFrame (index=date, columns=fields)
        多只股票: DataFrame (index=date, columns=MultiIndex(field, security))
    """
    # 处理多只股票
    if isinstance(security, (list, tuple)):
        return _get_price_multiple(
            list(security), start_date=start_date, end_date=end_date,
            count=count, fields=fields,
        )

    # 单只股票
    local_code = jq_code_to_local(security)

    # 回测模式：用模块级缓存，整只股票只从磁盘读一次
    if _backtest_cutoff is not None or end_date is not None:
        in_backtest = _backtest_cutoff is not None
        if in_backtest:
            df_full = _get_cached_df(local_code)
            if df_full.empty:
                return pd.DataFrame()
            # 先按截止日过滤（end_date 优先，否则用 cutoff）
            cutoff = end_date if end_date is not None else _backtest_cutoff
            cutoff_dt = pd.to_datetime(cutoff)
            df = df_full.loc[:cutoff_dt].copy()
            # start_date 过滤
            if start_date is not None:
                start_dt = pd.to_datetime(start_date)
                df = df.loc[start_dt:]
        else:
            # 非回测但指定了 end_date，走普通路径
            df = read_csv(local_code)
            if df.empty:
                return pd.DataFrame()
            df = df.set_index('date').sort_index()
            if start_date is not None:
                df = df.loc[pd.to_datetime(start_date):]
            if end_date is not None:
                df = df.loc[:pd.to_datetime(end_date)]
    else:
        # 实盘模式（无截止时间）
        df = read_csv(local_code)
        if df.empty:
            return pd.DataFrame()
        df = df.set_index('date').sort_index()
        if start_date is not None:
            df = df.loc[pd.to_datetime(start_date):]

        # 实盘模式：融合当日实时数据
        today_row = _get_realtime_today_row(local_code)
        if today_row is not None:
            today_dt = today_row['date']
            if today_dt in df.index:
                df = df.drop(today_dt)
            row_df = pd.DataFrame([today_row]).set_index('date')
            df = pd.concat([df, row_df]).sort_index()

    # 按数量截取
    if count is not None:
        df = df.tail(count)

    df = df.copy()
    df.index.name = 'date'

    # 聚宽字段名映射: money = amount
    if fields is not None:
        field_map = {'money': 'amount'}
        mapped_fields = [field_map.get(f, f) for f in fields]
        available = [f for f in mapped_fields if f in df.columns]
        df = df[available]
        # 恢复聚宽字段名
        reverse_map = {'amount': 'money'} if 'money' in fields else {}
        if reverse_map:
            df = df.rename(columns=reverse_map)

    return df


def get_bars(
    security: str,
    count: int,
    unit: str = '1d',
    fields: Optional[List[str]] = None,
    include_now: bool = False,
    end_dt: Optional[str] = None,
    fq_ref_date: Optional[str] = None,
    df: bool = True,
) -> pd.DataFrame:
    """获取历史 bar 数据 — 兼容聚宽 get_bars。

    Args:
        security: 股票代码
        count: 获取 N 根 bar
        unit: '1d' / '1m' / '5m' 等
        fields: 字段列表
        include_now: 是否包含当前未完成的 bar
        end_dt: 结束时间
        fq_ref_date: 复权基准日期
        df: 是否返回 DataFrame

    Returns:
        DataFrame (index=date, columns=fields)
    """
    return get_price(security, count=count, end_date=end_dt, fields=fields)


def get_all_securities(
    types: Optional[Union[str, List[str]]] = None,
    date: Optional[str] = None,
) -> pd.DataFrame:
    """获取全市场股票列表 — 兼容聚宽 get_all_securities。

    聚宽用法:
        df = get_all_securities(['stock'])
        df = get_all_securities('stock', date='2024-01-01')

    Args:
        types: 证券类型，'stock' / 'fund' / 'index' 或列表
        date: 指定日期的股票列表

    Returns:
        DataFrame (index=code, columns=[display_name, name, start_date, end_date, type])
    """
    if types is None:
        types = ['stock']
    elif isinstance(types, str):
        types = [types]

    securities_df = _load_securities_cache()
    if securities_df is not None and not securities_df.empty:
        if 'stock' in types:
            if 'type' in securities_df.columns:
                filtered = securities_df[securities_df['type'] == 'stock']
            else:
                filtered = securities_df
        else:
            if 'type' in securities_df.columns:
                filtered = securities_df[securities_df['type'].isin(types)]
            else:
                filtered = securities_df
        return filtered

    return _scan_history_dir()


def get_extras(
    info: str,
    security_list: Union[str, List[str]] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    df: bool = True,
    count: Optional[int] = None,
) -> pd.DataFrame:
    """获取额外信息 — 兼容聚宽 get_extras。

    目前支持:
        info='is_st': 返回是否 ST
        info='acc_net_value': 基金累计净值（暂不支持）

    聚宽用法:
        df = get_extras('is_st', ['000001.XSHE', '000002.XSHE'],
                        start_date='2024-01-01', end_date='2024-12-31')

    Args:
        info: 信息类型
        security_list: 股票代码列表（也接受单个字符串）
        start_date: 起始日期
        end_date: 结束日期
        df: 是否返回 DataFrame
        count: 返回最近 N 条

    Returns:
        DataFrame (index=date, columns=securities, values=bool)
    """
    # 兼容旧参数名 securities
    if security_list is None:
        return pd.DataFrame()

    if isinstance(security_list, str):
        security_list = [security_list]

    # 转换为本地代码
    local_codes = [jq_code_to_local(s) for s in security_list]

    if info != 'is_st':
        return pd.DataFrame()

    all_securities = _load_securities_cache()
    st_set = set()
    if all_securities is not None and not all_securities.empty:
        if 'display_name' in all_securities.columns:
            for idx, row in all_securities.iterrows():
                name = str(row.get('display_name', ''))
                if 'ST' in name.upper():
                    st_set.add(str(idx))

    result_data = {}
    for code in local_codes:
        result_data[code] = code in st_set

    result_df = pd.DataFrame([result_data])
    today = pd.Timestamp.now().strftime('%Y-%m-%d')
    result_df.index = [today]
    result_df.index.name = 'date'

    return result_df


def history(
    count: int,
    unit: str = '1d',
    field: str = 'close',
    security_list: Optional[List[str]] = None,
    df: bool = True,
    skip_paused: bool = True,
    fq: str = 'pre',
) -> Union[pd.DataFrame, dict]:
    """批量获取最近 N 期数据 — 兼容聚宽 history。

    聚宽用法:
        # 获取多只股票最近20天收盘价
        df = history(20, '1d', 'close', ['000001.XSHE', '600000.XSHG'])

    Args:
        count: 获取最近 N 期
        unit: '1d' 日线
        field: 查询字段 'close'/'open'/'high'/'low'/'volume'/'money'
        security_list: 股票代码列表
        df: 是否返回 DataFrame
        skip_paused: 是否跳过停牌
        fq: 复权方式

    Returns:
        df=True: DataFrame (index=date, columns=security codes)
        df=False: dict
    """
    if security_list is None:
        return pd.DataFrame() if df else {}

    if unit != '1d':
        return pd.DataFrame() if df else {}

    # 字段映射
    local_field = 'amount' if field == 'money' else field

    result_dict = {}
    for security in security_list:
        local_code = jq_code_to_local(security)
        price_df = get_price(local_code, count=count, fields=[local_field])
        if not price_df.empty:
            col = local_field if local_field in price_df.columns else field
            if col in price_df.columns:
                result_dict[security] = price_df[col]

    if not result_dict:
        return pd.DataFrame() if df else {}

    result_df = pd.DataFrame(result_dict)
    result_df.index.name = 'date'

    if df:
        return result_df
    else:
        return result_df.to_dict()


def attribute_history(
    security: str,
    count: int,
    unit: str = '1d',
    fields: Optional[List[str]] = None,
    skip_paused: bool = True,
    df: bool = True,
    fq: str = 'pre',
) -> Union[pd.DataFrame, dict]:
    """获取多字段历史数据 — 兼容聚宽 attribute_history。

    聚宽用法:
        df = attribute_history('000001.XSHE', 20, '1d', ['open', 'close', 'volume'])

    Args:
        security: 股票代码
        count: 获取最近 N 期
        unit: '1d' 日线
        fields: 字段列表
        skip_paused: 是否跳过停牌
        df: 是否返回 DataFrame
        fq: 复权方式

    Returns:
        DataFrame (index=date, columns=fields)
    """
    if unit != '1d':
        return pd.DataFrame() if df else {}

    all_fields = fields if fields else ['open', 'high', 'low', 'close', 'volume', 'money']
    result = get_price(security, count=count, fields=all_fields)

    if df:
        return result
    return result.to_dict()


def get_current_data() -> dict:
    """获取当前 tick 数据 — 兼容聚宽 get_current_data。

    聚宽用法:
        current_data = get_current_data()
        price = current_data['000001.XSHE'].last_price
        paused = current_data['000001.XSHE'].paused

    回测模式下返回当前回测日的开盘价等数据。

    Returns:
        {security: SecurityUnitData} 格式字典
    """
    from fmdata.context import SecurityUnitData

    # 回测模式：从历史数据构造当天行情
    if _backtest_cutoff is not None:
        import marketdb

        result = {}
        history_dir = get_history_dir()
        db_path = marketdb.get_db_path(history_dir)
        if not os.path.exists(db_path):
            return {}

        # 使用缓存：只有新的 cutoff 日期才重新查询
        cache_key = f'_current_data_cache_{_backtest_cutoff}'
        if hasattr(get_current_data, '_cache_key') and get_current_data._cache_key == cache_key:
            return get_current_data._cache_data

        cutoff_date = pd.to_datetime(_backtest_cutoff).strftime('%Y-%m-%d')
        conn = marketdb.connect(db_path, init=False)
        try:
            day_rows = marketdb.get_day_rows(conn, cutoff_date)
        finally:
            conn.close()

        for row in day_rows:
            symbol = row.get('symbol', '')
            if not symbol:
                continue
            data = SecurityUnitData(
                day_open=float(row.get('open') or 0),
                last_price=float(row.get('close') or 0),
                high_limit=float(row.get('high') or 0),
                low_limit=float(row.get('low') or 0),
                paused=False,
                is_st=False,
                name=symbol,
            )
            result[symbol] = data
            jq_code = local_code_to_jq(symbol)
            if jq_code != symbol:
                result[jq_code] = data

        get_current_data._cache_key = cache_key
        get_current_data._cache_data = result
        return result

    # 实盘模式：从 realtime_cache.json 读取
    from fmdata.config import get_realtime_file

    realtime_file = get_realtime_file()
    if not os.path.exists(realtime_file):
        return {}

    try:
        with open(realtime_file, 'r', encoding='utf-8') as f:
            quotes = json.load(f)

        result = {}
        for quote in quotes:
            symbol = quote.get('symbol', '')
            if symbol:
                data = SecurityUnitData(
                    day_open=safe_float(quote.get('open', 0)),
                    last_price=safe_float(quote.get('price', 0)),
                    high_limit=safe_float(quote.get('high', 0)),
                    low_limit=safe_float(quote.get('low', 0)),
                    paused=False,
                    is_st=False,
                    name=quote.get('name', ''),
                )
                result[symbol] = data
                jq_code = local_code_to_jq(symbol)
                if jq_code != symbol:
                    result[jq_code] = data
        return result
    except (json.JSONDecodeError, OSError):
        return {}


def get_trade_days(start_date: Optional[str] = None,
                   end_date: Optional[str] = None) -> List[str]:
    """获取交易日列表 — 兼容聚宽 get_trade_days。

    聚宽用法:
        days = get_trade_days(start_date='2024-01-01', end_date='2024-12-31')

    Args:
        start_date: 起始日期
        end_date: 结束日期

    Returns:
        交易日列表 ['YYYY-MM-DD', ...]
    """
    import marketdb
    history_dir = get_history_dir()
    db_path = marketdb.get_db_path(history_dir)
    if not os.path.exists(db_path):
        return []

    conn = marketdb.connect(db_path, init=False)
    try:
        dates = marketdb.get_all_trade_days(conn, start=start_date, end=end_date)
    finally:
        conn.close()
    return dates


def get_security_info(code: str) -> Optional[object]:
    """获取单只证券详细信息 — 兼容聚宽 get_security_info。

    聚宽用法:
        info = get_security_info('000001.XSHE')
        print(info.display_name)  # 平安银行
        print(info.start_date)    # 1991-04-03

    Args:
        code: 股票代码

    Returns:
        具有 display_name, name, start_date, end_date, type 属性的对象
    """
    local_code = jq_code_to_local(code)
    all_securities = _load_securities_cache()
    if all_securities is None or all_securities.empty:
        return None

    if local_code in all_securities.index:
        row = all_securities.loc[local_code]
    else:
        return None

    class SecurityInfo:
        pass

    info = SecurityInfo()
    info.code = local_code
    info.display_name = row.get('display_name', local_code)
    info.name = row.get('display_name', local_code)
    info.start_date = row.get('start_date', '')
    info.end_date = row.get('end_date', '')
    info.type = row.get('type', 'stock')
    return info


def get_index_stocks(index_symbol: str, date: Optional[str] = None) -> List[str]:
    """获取指数成分股 — 兼容聚宽 get_index_stocks。

    聚宽用法:
        stocks = get_index_stocks('000300.XSHG')  # 沪深300成分股

    Args:
        index_symbol: 指数代码
        date: 查询日期

    Returns:
        成分股代码列表

    Note:
        当前实现从本地 cache/index_stocks/ 目录读取。
        如果缓存不存在，返回空列表。
    """
    from fmdata.config import get_data_path

    local_code = jq_code_to_local(index_symbol)
    data_path = get_data_path()
    cache_file = os.path.join(data_path, 'cache', 'index_stocks', f'{local_code}.json')

    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                stocks = json.load(f)
            return stocks if isinstance(stocks, list) else []
        except (json.JSONDecodeError, OSError):
            return []

    return []


def get_industry_stocks(industry_code: str, date: Optional[str] = None) -> List[str]:
    """获取行业成分股 — 兼容聚宽 get_industry_stocks。

    Args:
        industry_code: 行业代码
        date: 查询日期

    Returns:
        成分股代码列表
    """
    from fmdata.config import get_data_path

    data_path = get_data_path()
    cache_file = os.path.join(data_path, 'cache', 'industry_stocks', f'{industry_code}.json')

    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                stocks = json.load(f)
            return stocks if isinstance(stocks, list) else []
        except (json.JSONDecodeError, OSError):
            return []

    return []


def get_industries(name: str = 'sw_l1', date: Optional[str] = None) -> pd.DataFrame:
    """获取行业列表 — 兼容聚宽 get_industries。

    聚宽用法:
        df = get_industries('sw_l1')  # 申万一级行业

    Args:
        name: 行业分类 'sw_l1'/'sw_l2'/'sw_l3'/'jq_l1'/'jq_l2'/'zjw'
        date: 查询日期

    Returns:
        DataFrame (index=industry_code, columns=[name, start_date])
    """
    from fmdata.config import get_data_path

    data_path = get_data_path()
    cache_file = os.path.join(data_path, 'cache', f'industries_{name}.json')

    if os.path.exists(cache_file):
        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if isinstance(data, list) and data:
                df = pd.DataFrame(data)
                if 'code' in df.columns:
                    df = df.set_index('code')
                df = df.sort_index()  # 按代码排序，和聚宽一致
                return df
        except (json.JSONDecodeError, OSError):
            pass

    return pd.DataFrame(columns=['name', 'start_date'])


def get_fundamentals(
    table: str = 'indicator',
    security: Optional[str] = None,
    date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    fields: Optional[List[str]] = None,
) -> pd.DataFrame:
    """获取财务基本面数据 — 兼容聚宽 get_fundamentals。

    聚宽用法:
        # 基本用法
        df = get_fundamentals(query(valuation).filter(valuation.pe_ratio < 20))

    本系统简化接口:
        df = get_fundamentals(table='indicator', security='000001.SZ',
                            date='2024-01-01', fields=['pe', 'pb'])

    Args:
        table: 财务表名
        security: 股票代码
        date: 查询日期
        start_date: 起始日期
        end_date: 结束日期
        fields: 字段列表

    Returns:
        DataFrame
    """
    if security is None:
        return pd.DataFrame()

    local_code = jq_code_to_local(security)

    import marketdb
    history_dir = get_history_dir()

    try:
        raw_df = marketdb.read_financial_df(history_dir, local_code)
        if raw_df.empty:
            return pd.DataFrame()

        if 'date' not in raw_df.columns:
            return pd.DataFrame()

        # read_financial_df 已将 date 转为 datetime 并升序
        if start_date is not None:
            raw_df = raw_df[raw_df['date'] >= pd.to_datetime(start_date)]
        if end_date is not None:
            raw_df = raw_df[raw_df['date'] <= pd.to_datetime(end_date)]

        if _backtest_cutoff is not None and end_date is None:
            raw_df = raw_df[raw_df['date'] <= pd.to_datetime(_backtest_cutoff)]

        if date is not None:
            target_dt = pd.to_datetime(date)
            before = raw_df[raw_df['date'] <= target_dt]
            if before.empty:
                return pd.DataFrame()
            raw_df = before.tail(1)

        raw_df = raw_df.reset_index(drop=True).set_index('date')

        if fields is not None:
            available = [f for f in fields if f in raw_df.columns]
            raw_df = raw_df[available]

        for col in raw_df.columns:
            raw_df[col] = pd.to_numeric(raw_df[col], errors='coerce')

        return raw_df
    except Exception:
        return pd.DataFrame()


# ── 内部辅助函数 ──────────────────────────────────────────

def _get_price_multiple(
    securities: List[str],
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    count: Optional[int] = None,
    fields: Optional[List[str]] = None,
) -> pd.DataFrame:
    """获取多只股票的行情数据，返回聚宽兼容的 DataFrame。

    Returns:
        对于多只股票返回列为 MultiIndex(field, security) 的 DataFrame。
        只有一个字段时返回列为 security 的简单 DataFrame。
    """
    if not fields:
        fields = ['open', 'close', 'high', 'low', 'volume', 'money']

    all_data = {}
    for sec in securities:
        df = get_price(sec, start_date=start_date, end_date=end_date,
                       count=count, fields=fields)
        if not df.empty:
            all_data[sec] = df

    if not all_data:
        return pd.DataFrame()

    if len(fields) == 1:
        # 单字段：返回 columns=securities 的 DataFrame
        field_name = fields[0]
        result = {}
        for sec, df in all_data.items():
            if field_name in df.columns:
                result[sec] = df[field_name]
            elif field_name == 'money' and 'money' in df.columns:
                result[sec] = df['money']
        return pd.DataFrame(result)
    else:
        # 多字段：返回 MultiIndex columns
        panels = {}
        for sec, df in all_data.items():
            for col in df.columns:
                if col not in panels:
                    panels[col] = {}
                panels[col][sec] = df[col]

        result_frames = {}
        for field_name, series_dict in panels.items():
            result_frames[field_name] = pd.DataFrame(series_dict)

        return pd.concat(result_frames, axis=1)


def _load_securities_cache() -> Optional[pd.DataFrame]:
    """从 securities.json 缓存加载股票列表。"""
    cache_file = get_securities_cache_file()
    if not os.path.exists(cache_file):
        return None

    try:
        with open(cache_file, 'r', encoding='utf-8') as f:
            data = json.load(f)
        if not data:
            return None

        df = pd.DataFrame(data)

        # 处理不同格式的缓存文件
        # tushare 格式: ts_code, symbol, name, ...
        # 本地格式: code, display_name, start_date, ...
        if 'ts_code' in df.columns and 'code' not in df.columns:
            df = df.rename(columns={'ts_code': 'code', 'name': 'display_name'})

        if 'code' not in df.columns:
            return None

        # 确保 display_name 列存在
        if 'display_name' not in df.columns:
            df['display_name'] = df.get('name', df['code'])

        if 'type' not in df.columns:
            df['type'] = 'stock'

        if 'start_date' not in df.columns:
            df['start_date'] = ''
        if 'end_date' not in df.columns:
            df['end_date'] = ''

        df = df.set_index('code')
        return df
    except (json.JSONDecodeError, OSError):
        return None


def _scan_history_dir() -> pd.DataFrame:
    """从数据库构建股票列表（当 securities.json 缓存不存在时的回退）。"""
    import marketdb

    history_dir_path = get_history_dir()
    db_path = marketdb.get_db_path(history_dir_path)
    if not os.path.exists(db_path):
        return pd.DataFrame(columns=['display_name', 'start_date', 'end_date', 'type'])

    conn = marketdb.connect(db_path, init=False)
    try:
        rows = marketdb.get_overview_rows(conn)
    finally:
        conn.close()

    records = []
    for r in rows:
        symbol = r['symbol']
        records.append({
            'code': symbol,
            'display_name': symbol,
            'start_date': r.get('start') or '',
            'end_date': r.get('end') or '',
            'type': 'stock',
        })

    if not records:
        return pd.DataFrame(columns=['display_name', 'start_date', 'end_date', 'type'])

    df = pd.DataFrame(records).set_index('code')
    df = df.sort_index()
    return df


def _get_realtime_today_row(security: str) -> Optional[dict]:
    """从 realtime_cache.json 获取当日实时数据行。"""
    from fmdata.config import get_realtime_file
    from datetime import date as date_type

    realtime_file = get_realtime_file()
    if not os.path.exists(realtime_file):
        return None

    try:
        with open(realtime_file, 'r', encoding='utf-8') as f:
            quotes = json.load(f)
        if not isinstance(quotes, list):
            return None

        for quote in quotes:
            if quote.get('symbol') == security:
                today = date_type.today().strftime('%Y-%m-%d')
                return {
                    'date': pd.Timestamp(today),
                    'open': safe_float(quote.get('open', 0)),
                    'high': safe_float(quote.get('high', 0)),
                    'low': safe_float(quote.get('low', 0)),
                    'close': safe_float(quote.get('price', 0)),
                    'volume': safe_float(quote.get('volume', 0)),
                    'amount': safe_float(quote.get('amount', 0)),
                }
        return None
    except (json.JSONDecodeError, OSError):
        return None
