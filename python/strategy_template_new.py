#!/usr/bin/env python3
"""FutureMon 策略模板（聚宽兼容版）

本模板展示如何编写一个与聚宽（JoinQuant）完全兼容的策略。
在聚宽平台和本平台上均可无缝运行。

聚宽标准策略结构：
    1. initialize(context): 初始化，设置参数和定时任务
    2. handle_data(context, data): 每个 bar 调用一次（可选）
    3. 各种 run_daily/run_weekly 注册的回调函数

API 参考（聚宽兼容）：
    配置:
        set_benchmark('000300.XSHG')         - 设置基准
        set_order_cost(OrderCost(...))        - 设置费用
        set_slippage(FixedSlippage(0.02))     - 设置滑点
        set_option('use_real_price', True)    - 回测选项

    调度:
        run_daily(func, time)                 - 每日定时
        run_weekly(func, weekday, time)       - 每周定时
        run_monthly(func, tradingday, time)   - 每月定时

    数据:
        get_price(security, count, end_date, fields)     - 历史行情
        get_all_securities(['stock'])                     - 全市场股票
        get_index_stocks('000300.XSHG')                  - 指数成分
        get_current_data()                               - 当前行情
        history(count, '1d', field, security_list)       - 批量行情
        attribute_history(security, count, fields)       - 多字段行情

    下单:
        order(security, amount)               - 按数量
        order_value(security, value)          - 按金额
        order_target(security, amount)        - 目标数量
        order_target_value(security, value)   - 目标市值

    账户:
        context.portfolio.total_value         - 总资产
        context.portfolio.available_cash      - 可用现金
        context.portfolio.positions           - {security: Position}
        context.portfolio.returns             - 收益率
        context.current_dt                    - 当前时间
        context.previous_date                 - 前一交易日

    全局状态:
        g.xxx = value                         - 设置（跨 tick 保持）
        g.xxx                                 - 读取

    日志:
        log.info('信息')
        log.warn('警告')
        log.debug('调试')
        log.error('错误')
"""

from fmdata import *


def initialize(context):
    """策略初始化 — 聚宽标准入口。

    在此设置：
    - 基准指数
    - 交易费用
    - 滑点模型
    - 定时任务
    - 全局变量
    """
    # 设置基准指数
    set_benchmark('000300.XSHG')

    # 设置交易成本（聚宽标准写法）
    set_order_cost(OrderCost(
        open_tax=0,
        close_tax=0.001,
        open_commission=0.0003,
        close_commission=0.0003,
        close_today_commission=0,
        min_commission=5,
    ), type='stock')

    # 设置滑点
    set_slippage(FixedSlippage(0.02))

    # 设置回测选项
    set_option('use_real_price', True)

    # 全局变量初始化
    g.security = '000001.XSHE'  # 关注的股票
    g.ma_short = 5              # 短期均线周期
    g.ma_long = 20              # 长期均线周期

    # 注册定时任务
    run_daily(market_open, time='09:30')
    run_daily(market_close, time='14:50')

    log.info('策略初始化完成')


def market_open(context):
    """每日开盘检查。"""
    security = g.security

    # 获取当前数据
    current_data = get_current_data()

    # 跳过停牌
    if security in current_data and current_data[security].paused:
        return

    # 获取历史收盘价
    close_data = attribute_history(security, g.ma_long + 1, '1d', ['close'])
    if close_data.empty or len(close_data) < g.ma_long:
        return

    # 计算均线
    ma_short = close_data['close'][-g.ma_short:].mean()
    ma_long = close_data['close'][-g.ma_long:].mean()

    # 记录指标
    record(ma_short=ma_short, ma_long=ma_long)

    # 交易逻辑：金叉买入
    if ma_short > ma_long:
        # 如果没有持仓，买入
        if security not in context.portfolio.positions:
            # 用50%资金买入
            cash = context.portfolio.available_cash
            order_value(security, cash * 0.5)
            log.info(f'金叉买入 {security}，均线 {ma_short:.2f} > {ma_long:.2f}')

    # 交易逻辑：死叉卖出
    elif ma_short < ma_long:
        # 如果有持仓，卖出
        if security in context.portfolio.positions:
            order_target(security, 0)
            log.info(f'死叉卖出 {security}，均线 {ma_short:.2f} < {ma_long:.2f}')


def market_close(context):
    """每日收盘前检查。"""
    # 打印当日账户信息
    log.info(f'总资产: {context.portfolio.total_value:.2f}, '
             f'可用现金: {context.portfolio.available_cash:.2f}, '
             f'收益率: {context.portfolio.returns:.4f}')


# ============================================================
# 以下为可选：handle_data 每个交易日都会调用
# 如果策略已通过 run_daily 注册了回调，handle_data 可以不实现
# ============================================================

# def handle_data(context, data):
#     """每日盘中调用（可选）。"""
#     pass
