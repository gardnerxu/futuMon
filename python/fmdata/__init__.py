"""fmdata — FutureMon 策略框架

聚宽（JoinQuant）兼容的 Python 策略框架。
策略通过 `from fmdata import *` 访问全部 API，实现与聚宽平台代码的无缝迁移。

兼容聚宽的股票代码格式：
    - 聚宽格式: 000001.XSHE / 600000.XSHG
    - 本地格式: 000001.SZ / 600000.SH
    两种格式均可使用，系统内部统一处理。

公共 API（聚宽兼容）:
    # ---- 全局对象 ----
    g                 - 全局状态对象（跨 tick 持久化，等同聚宽 g）
    log               - 日志对象（log.info / log.warn / log.debug / log.error）
    context           - 策略上下文（portfolio, current_dt, previous_date 等）

    # ---- 数据查询 ----
    get_price         - 获取历史行情（兼容聚宽参数签名）
    get_bars          - 获取历史 bar 数据
    get_all_securities- 获取全市场股票列表
    get_extras        - 获取 ST 状态等额外信息
    get_fundamentals  - 获取财务基本面数据
    history           - 批量获取最近 N 期数据
    attribute_history - 获取多字段历史数据
    get_current_data  - 获取当前 tick 数据
    get_trade_days    - 获取交易日列表
    get_security_info - 获取单只证券详细信息
    get_index_stocks  - 获取指数成分股
    get_industry_stocks - 获取行业成分股
    get_industries    - 获取行业列表
    normalize_code    - 股票代码标准化

    # ---- 下单交易 ----
    order             - 按数量下单
    order_value       - 按金额下单
    order_target      - 目标持仓数量下单
    order_target_value- 目标持仓市值下单
    cancel_order      - 撤单
    get_open_orders   - 获取未成交订单
    get_orders        - 获取所有订单

    # ---- 回测配置 ----
    set_benchmark     - 设置基准指数
    set_slippage      - 设置滑点模型
    set_commission    - 设置佣金模型（旧接口）
    set_order_cost    - 设置完整交易成本（推荐）
    set_option        - 设置回测选项
    record            - 记录自定义指标

    # ---- 定时调度 ----
    run_daily         - 注册每日回调
    run_weekly        - 注册每周回调
    run_monthly       - 注册每月回调

    # ---- 辅助类 ----
    OrderCost         - 交易成本配置类
    FixedSlippage     - 固定滑点模型
    PriceRelatedSlippage - 百分比滑点模型
    Context           - 上下文数据类
    Portfolio         - 投资组合数据类
    SubPortfolio      - 子账户组合（兼容）
    Position          - 持仓数据类
    SecurityUnitData  - 证券单元数据
    BacktestEngine    - 回测引擎
    BacktestResult    - 回测结果
"""

from fmdata.config import init as _init
from fmdata.context import (
    Context, Portfolio, SubPortfolio, Position,
    SecurityUnitData, context, build_backtest_context,
)
from fmdata.data import (
    get_price, get_bars, get_all_securities, get_extras, get_fundamentals,
    history, attribute_history, get_current_data, get_trade_days,
    get_security_info, get_index_stocks, get_industry_stocks,
    get_industries, normalize_code,
)
from fmdata.order import (
    order, order_value, order_target, order_target_value,
    cancel_order, get_open_orders, get_orders,
)
from fmdata.global_state import g
from fmdata.logger import log
from fmdata.scheduler import run_daily, run_weekly, run_monthly
from fmdata.backtest import BacktestEngine, BacktestResult
from fmdata.backtest_config import (
    set_benchmark, set_slippage, set_commission, set_order_cost,
    set_option, record,
    OrderCost, FixedSlippage, PriceRelatedSlippage,
)

__all__ = [
    # 全局对象
    'g', 'log', 'context',
    # 数据查询
    'get_price', 'get_bars', 'get_all_securities', 'get_extras',
    'get_fundamentals', 'history', 'attribute_history',
    'get_current_data', 'get_trade_days',
    'get_security_info', 'get_index_stocks', 'get_industry_stocks',
    'get_industries', 'normalize_code',
    # 下单交易
    'order', 'order_value', 'order_target', 'order_target_value',
    'cancel_order', 'get_open_orders', 'get_orders',
    # 回测配置
    'record', 'set_benchmark', 'set_slippage', 'set_commission',
    'set_order_cost', 'set_option',
    # 定时调度
    'run_daily', 'run_weekly', 'run_monthly',
    # 辅助类
    'OrderCost', 'FixedSlippage', 'PriceRelatedSlippage',
    'Context', 'Portfolio', 'SubPortfolio', 'Position',
    'SecurityUnitData',
    'BacktestEngine', 'BacktestResult',
    'build_backtest_context',
]
