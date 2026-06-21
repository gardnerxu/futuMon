"""jqdata 兼容模块

聚宽策略中常用 `import jqdata`，本模块提供兼容实现，
将调用转发到 fmdata 对应的 API。

支持的接口：
    jqdata.get_all_securities
    jqdata.get_trade_days
    jqdata.get_industry_stocks
    jqdata.get_index_stocks
    jqdata.get_extras
    jqdata.get_security_info
    jqdata.get_locked_shares (stub)
"""

from fmdata.data import (
    get_all_securities,
    get_trade_days,
    get_index_stocks,
    get_industry_stocks,
    get_industries,
    get_extras,
    get_security_info,
    get_fundamentals,
    normalize_code,
)


def get_locked_shares(*args, **kwargs):
    """获取限售股解禁数据 — stub，返回空 DataFrame。"""
    import pandas as pd
    return pd.DataFrame()


def get_money_flow(*args, **kwargs):
    """获取资金流向 — stub，返回空 DataFrame。"""
    import pandas as pd
    return pd.DataFrame()


def get_mtss(*args, **kwargs):
    """获取融资融券数据 — stub，返回空 DataFrame。"""
    import pandas as pd
    return pd.DataFrame()


def get_billboards_list(*args, **kwargs):
    """获取龙虎榜 — stub，返回空列表。"""
    return []
