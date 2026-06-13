#!/usr/bin/env python3
"""FutureMon 策略模板（调度器版）

使用 JoinQuant 风格的定时回调模式，通过 `from fmdata import *` 访问全部 API。
策略元数据用模块级变量定义，不再需要 config.json。

策略实现：
    initialize(context) - 初始化，注册定时回调
    在 initialize 中调用 run_daily / run_weekly / run_monthly 注册回调函数

API 参考：
    调度注册:
        run_daily(func, time)         - 每日指定时间触发
        run_weekly(func, weekday, time) - 每周指定星期和时间触发
        run_monthly(func, tradingday, time) - 每月指定交易日触发

    数据查询:
        get_price(security, count, start_date, end_date, fields) → DataFrame
        get_all_securities(types, date) → DataFrame
        get_extras(info, securities, start_date, end_date) → DataFrame
        history(count, unit, field, security_list, df) → DataFrame

    下单:
        order_target_value(security, value) → dict

    账户:
        context.portfolio.total_value    # 总资产
        context.portfolio.available_cash # 可用现金
        context.portfolio.positions      # {symbol: Position}
        context.current_dt              # 当前时间

    全局状态:
        g.xxx = value   # 设置状态（跨 tick 持久化）
        g.xxx           # 读取状态

    日志:
        log.info("消息")  # 输出 info 级别日志
        log.warn("警告")  # 输出 warn 级别日志
"""

# ============ 策略元数据 ============
STRATEGY_NAME = "我的策略"
STRATEGY_DESC = "基于 fmdata 调度器框架的策略模板"
STRATEGY_VERSION = "2.0.0"
STRATEGY_PARAMS = {
    "lookback": {
        "default": 20,
        "type": "int",
        "desc": "回看天数",
    },
}

# ============ 导入 fmdata 框架 ============
from fmdata import *


def initialize(context):
    """策略初始化，注册定时回调。

    在此设置初始状态、注册每日/每周/每月回调。
    g 对象的属性会通过 state.json 在 tick 之间持久化。
    注意：g 的初始化应使用 if not hasattr(g, 'xxx') 保护，
    防止首次运行时覆盖已持久化的值。

    Args:
        context: 策略上下文，包含 portfolio、current_dt 等
    """
    if not hasattr(g, 'trade_count'):
        g.trade_count = 0
        g.lookback = STRATEGY_PARAMS["lookback"]["default"]
        log.info(f"策略 [{STRATEGY_NAME}] 初始化完成，回看天数: {g.lookback}")

    # 注册每日回调（每个交易日指定时间触发）
    run_daily(morning_check, time='09:30')

    # 注册每周回调（周五 14:50 触发调仓）
    # weekday: 0=周一, 1=周二, ..., 4=周五
    run_weekly(rebalance, weekday=4, time='14:50')

    # 注册每月回调（每月第一个交易日触发）
    # tradingday: 1=第一个交易日, -1=最后一个交易日
    # run_monthly(monthly_rebalance, tradingday=1, time='09:35')


def morning_check(context):
    """每日开盘检查（示例回调）。"""
    g.trade_count += 1
    log.info(f"第 {g.trade_count} 个交易日，总资产: {context.portfolio.total_value:.2f}")


def rebalance(context):
    """周五调仓（示例回调）。"""
    log.info("周五调仓检查")

    # === 在此编写调仓逻辑 ===
    #
    # 示例：获取最近 20 天收盘价
    # prices = get_price("000001.SZ", count=20, fields=["close"])
    #
    # 示例：获取所有股票
    # all_stocks = get_all_securities(['stock'])
    #
    # 示例：下单
    # order_target_value("000001.SZ", 10000)
    #


# 直接运行此脚本时进行简单测试
if __name__ == "__main__":
    print(f"策略名称: {STRATEGY_NAME}")
    print(f"策略描述: {STRATEGY_DESC}")
    print(f"策略版本: {STRATEGY_VERSION}")
    print(f"策略参数: {STRATEGY_PARAMS}")
