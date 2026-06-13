"""fmdata — FutureMon 策略框架

聚宽兼容的 Python 策略框架，策略通过 `from fmdata import *` 访问全部 API。

公共 API:
    g                 - 全局状态对象（跨 tick 持久化）
    log               - 日志对象（log.info / log.warn）
    context           - 策略上下文（portfolio, current_dt 等）
    get_price         - 获取单只股票历史行情
    get_all_securities- 获取全市场股票列表
    get_extras        - 获取 ST 状态等额外信息
    history           - 批量获取最近 N 期数据
    order_target_value- 按目标市值下单（模拟）
    run_daily         - 注册每日回调
    run_weekly        - 注册每周回调
    run_monthly       - 注册每月回调
    Context           - 上下文数据类
    Portfolio         - 投资组合数据类
    Position          - 持仓数据类
    BacktestEngine    - 回测引擎
    BacktestResult    - 回测结果
"""

from fmdata.config import init as _init
from fmdata.context import Context, Portfolio, Position, context, build_backtest_context
from fmdata.data import get_price, get_all_securities, get_extras, history
from fmdata.order import order_target_value
from fmdata.global_state import g
from fmdata.logger import log
from fmdata.scheduler import run_daily, run_weekly, run_monthly
from fmdata.backtest import BacktestEngine, BacktestResult

__all__ = [
    'g', 'log', 'context',
    'get_price', 'get_all_securities', 'get_extras', 'history',
    'order_target_value',
    'run_daily', 'run_weekly', 'run_monthly',
    'Context', 'Portfolio', 'Position',
    'BacktestEngine', 'BacktestResult',
    'build_backtest_context',
]
