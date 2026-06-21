"""fmdata 回测引擎模块

提供 JoinQuant 风格的定时回调回测引擎：
    - BacktestEngine: 回测引擎，遍历交易日触发回调，维护虚拟账户
    - BacktestResult: 回测结果数据类

回测流程：
    1. 初始化 fmdata 配置
    2. 加载策略模块
    3. 调用 initialize(context) — 策略注册回调
    4. 获取交易日历（从数据中提取）
    5. 遍历每个交易日：
       a. 设置 context.current_dt
       b. 检查 scheduler 中是否有匹配的回调
       c. 触发回调
       d. 处理订单（按当日收盘价成交）
       e. 更新 portfolio
    6. 计算绩效指标
    7. 返回结果
"""

import os
from dataclasses import dataclass, field
from datetime import datetime, date as date_type, timedelta
from typing import Dict, List, Optional

import pandas as pd

from fmdata.config import init as config_init
from fmdata.context import Context, Portfolio, Position, RunParams
from fmdata.data import set_backtest_cutoff, clear_backtest_cutoff, get_price
from fmdata.global_state import g
from fmdata.logger import log
from fmdata.order import (
    set_backtest_mode,
    clear_backtest_mode,
    get_signals,
    clear_signals,
    _backtest_orders,
    clear_backtest_orders,
)
from fmdata.scheduler import clear_schedules, get_schedules
from fmdata.utils import read_csv, safe_float


@dataclass
class BacktestResult:
    """回测结果。

    Attributes:
        start_date: 回测起始日期
        end_date: 回测结束日期
        initial_cash: 初始资金
        final_value: 最终总资产
        total_return: 总收益率
        annual_return: 年化收益率
        max_drawdown: 最大回撤
        sharpe_ratio: 夏普比率
        trade_count: 交易次数
        trades: 交易记录列表
        daily_values: 每日净值列表 [{date, value, cash, market_value}]
        benchmark_return: 基准收益率
        alpha: 超额收益
        benchmark_values: 基准每日净值
    """
    start_date: str = ''
    end_date: str = ''
    initial_cash: float = 0.0
    final_value: float = 0.0
    total_return: float = 0.0
    annual_return: float = 0.0
    max_drawdown: float = 0.0
    sharpe_ratio: float = 0.0
    trade_count: int = 0
    trades: list = field(default_factory=list)
    daily_values: list = field(default_factory=list)
    benchmark_return: float = 0.0
    alpha: float = 0.0
    benchmark_values: list = field(default_factory=list)


class BacktestEngine:
    """回测引擎。

    遍历交易日，在指定时间点触发回调，维护虚拟账户。
    支持动态滑点/佣金配置、基准对比、record 记录、停牌过滤。
    """

    LOT_SIZE = 100  # 买入最小单位：100股

    def __init__(
        self,
        data_path: str,
        strategy_dir: str,
        start_date: str,
        end_date: str,
        initial_cash: float = 1000000.0,
        slippage_type: str = 'price_related',
        slippage_fixed: float = 0.0,
        slippage_percent: float = 0.00246,
        open_commission: float = 0.0003,
        close_commission: float = 0.0003,
        close_tax: float = 0.001,
        min_commission: float = 5.0,
        benchmark: str = '',
    ) -> None:
        """初始化回测引擎。

        Args:
            data_path: 数据根目录（含 history/）
            strategy_dir: 策略文件夹路径
            start_date: 回测起始日期 'YYYY-MM-DD'
            end_date: 回测结束日期 'YYYY-MM-DD'
            initial_cash: 初始资金（默认100万）
        """
        self.data_path = data_path
        self.strategy_dir = strategy_dir
        self.start_date = start_date
        self.end_date = end_date
        self.initial_cash = initial_cash
        self.benchmark = benchmark

        # 动态费用配置
        self._slippage_type = slippage_type
        self._slippage_fixed = slippage_fixed
        self._slippage_percent = slippage_percent
        self._open_commission = open_commission
        self._close_commission = close_commission
        self._close_tax = close_tax
        self._min_commission = min_commission

        # 回测状态
        self._context: Optional[Context] = None
        self._trading_days: List[str] = []
        self._trades: List[dict] = []
        self._daily_values: List[dict] = []
        self._price_cache: Dict[str, pd.DataFrame] = {}
        self._records: List[dict] = []  # record() 收集的数据
        self._benchmark_values: List[dict] = []  # 基准每日净值

    def run(self) -> BacktestResult:
        """执行回测。

        Returns:
            BacktestResult 回测结果对象
        """
        # 1. 初始化 fmdata 配置
        config_init(data_path=self.data_path, strategy_dir=self.strategy_dir)

        # 1.5 初始化回测配置
        from fmdata.backtest_config import reset_config, set_slippage, set_commission, set_benchmark
        reset_config()
        set_slippage(
            slippage_type=self._slippage_type,
            fixed=self._slippage_fixed,
            percent=self._slippage_percent,
        )
        set_commission(
            open_rate=self._open_commission,
            close_rate=self._close_commission,
            close_tax=self._close_tax,
            min_commission=self._min_commission,
        )
        if self.benchmark:
            set_benchmark(self.benchmark)

        # 2. 加载策略模块
        strategy_module = self._load_strategy()

        # 3. 初始化回测上下文
        self._context = self._build_backtest_context()
        self._update_module_context()

        # 4. 设置回测模式
        set_backtest_mode(self)
        set_backtest_cutoff(None)  # 初始不截断

        # 5. 清空调度，让策略重新注册
        clear_schedules()

        # 5.5 重置 g 对象状态
        g.reset()

        # 6. 调用 initialize(context) — 策略注册回调
        if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
            strategy_module.initialize(self._context)

        # 6.5 从 backtest_config 读取策略中可能设置的费用配置
        from fmdata.backtest_config import get_slippage, get_commission, get_benchmark
        slippage_cfg = get_slippage()
        commission_cfg = get_commission()
        self._slippage_type = slippage_cfg.type
        self._slippage_fixed = slippage_cfg.fixed
        self._slippage_percent = slippage_cfg.percent
        self._open_commission = commission_cfg.open_commission
        self._close_commission = commission_cfg.close_commission
        self._close_tax = commission_cfg.close_tax
        self._min_commission = commission_cfg.min_commission
        # 如果策略中设置了 benchmark
        bench = get_benchmark()
        if bench:
            self.benchmark = bench

        # 7. 获取交易日历
        self._trading_days = self._get_trading_days()
        if not self._trading_days:
            log.warn("未找到交易日历数据，回测终止")
            return self._build_result()

        # 过滤到回测区间
        start_dt = pd.to_datetime(self.start_date)
        end_dt = pd.to_datetime(self.end_date)
        self._trading_days = [
            d for d in self._trading_days
            if start_dt <= pd.to_datetime(d) <= end_dt
        ]

        if not self._trading_days:
            log.warn(f"回测区间 {self.start_date} ~ {self.end_date} 内无交易日")
            return self._build_result()

        log.info(f"回测区间: {self._trading_days[0]} ~ {self._trading_days[-1]}, 共 {len(self._trading_days)} 个交易日")

        # 检查预热数据是否充足（在回测起始日之前应有足够的历史数据供 lookback 计算）
        self._check_warmup_data()

        # 预建索引：O(1) 查当前交易日序号，避免每天 O(n) list.index()
        self._trading_day_index: dict = {d: i for i, d in enumerate(self._trading_days)}
        # 预转 Timestamp 列表，供 _should_trigger 快速做周期判断
        self._trading_days_ts = pd.to_datetime(self._trading_days)

        # 8. 初始化 g 状态
        g.set_initialized(True)

        # 9. 遍历每个交易日
        total_days = len(self._trading_days)
        progress_interval = max(1, total_days // 50)  # 最多报告50次进度
        for i, trading_day in enumerate(self._trading_days):
            self._on_trading_day(trading_day, strategy_module)
            # 定期输出进度
            if i % progress_interval == 0 or i == total_days - 1:
                import json as _json
                progress_msg = _json.dumps({
                    "type": "progress",
                    "current": i + 1,
                    "total": total_days,
                    "message": f"回测进度: {trading_day} ({i+1}/{total_days})"
                }, ensure_ascii=False)
                print(progress_msg, flush=True)

        # 10. 清理回测模式
        clear_backtest_mode()
        clear_backtest_cutoff()

        # 清理回测数据缓存（释放内存）
        from fmdata.data import clear_data_cache
        clear_data_cache()

        # 11. 构建结果
        return self._build_result()

    def _on_trading_day(self, trading_day: str, strategy_module) -> None:
        """处理单个交易日。

        Args:
            trading_day: 交易日字符串 'YYYY-MM-DD'
            strategy_module: 策略模块
        """
        dt = pd.to_datetime(trading_day)

        # 设置 context.current_dt
        self._context.current_dt = dt.to_pydatetime()

        # 设置 context.previous_date（前一交易日）
        day_idx = self._trading_day_index[trading_day]
        if day_idx > 0:
            prev_day = self._trading_days[day_idx - 1]
            self._context.previous_date = pd.to_datetime(prev_day).date()
        else:
            self._context.previous_date = None

        # 设置数据截断到当前日期（防止未来数据泄漏）
        set_backtest_cutoff(trading_day)

        # 更新持仓价格（用当日收盘价）
        self._update_portfolio(trading_day)

        # 检查调度项并触发回调；每个调度触发后，立即按该调度的时间撮合其订单
        # 聚宽语义：
        #   time='open'(09:30)        → 按当日开盘价成交
        #   盘中(09:30, 15:00]         → 按收盘价成交
        #   time='after_close'(>15:00) → 收盘后下单，当日无法成交，日终撤单（0 股）
        schedules = get_schedules()
        for schedule in schedules:
            if self._should_trigger(schedule, dt):
                try:
                    schedule.func(self._context)
                except Exception as e:
                    log.warn(f"回调 {schedule.func.__name__} 执行错误: {e}")
                fill_mode = self._fill_mode_for_time(schedule.time)
                if fill_mode == 'none':
                    # 收盘后下单：聚宽当日不成交、日终撤单
                    pending = list(_backtest_orders)
                    if pending:
                        for od in pending:
                            log.info(f"{od.get('symbol','')} 于 {schedule.time} 收盘后下单，当日不成交（0股）")
                    clear_backtest_orders()
                else:
                    self._process_orders(trading_day, fill_mode)

        # 调用 handle_data（如果策略实现了）
        if hasattr(strategy_module, 'handle_data') and callable(strategy_module.handle_data):
            try:
                import fmdata.data as _data_module
                strategy_module.handle_data(self._context, _data_module)
            except Exception as e:
                log.warn(f"handle_data 执行错误: {e}")

        # 处理 handle_data 产生的订单（按收盘价）
        self._process_orders(trading_day, 'close')

        # 记录每日净值
        self._record_daily_value(trading_day)

        # 记录基准净值
        self._record_benchmark_value(trading_day)

        # 收集策略通过 record() 记录的数据
        from fmdata.backtest_config import get_records, clear_records
        records = get_records()
        if records:
            self._records.extend(records)
            clear_records()

    def _should_trigger(self, schedule, dt: pd.Timestamp) -> bool:
        """判断某个调度项是否应在当前交易日触发。

        Args:
            schedule: ScheduleItem 调度项
            dt: 当前交易日 Timestamp

        Returns:
            是否触发
        """
        if schedule.freq == 'daily':
            return True

        if schedule.freq == 'weekly':
            if schedule.weekday is not None:
                # 找到当前日期所在周的交易日列表（用预转的 Timestamp 列表，避免重复转换）
                week_start = dt - pd.Timedelta(days=dt.weekday())
                week_end = week_start + pd.Timedelta(days=6)
                week_trading_days = [
                    self._trading_days[i]
                    for i, ts in enumerate(self._trading_days_ts)
                    if week_start <= ts <= week_end
                ]
                if not week_trading_days:
                    return False
                trading_day_str = dt.strftime('%Y-%m-%d')
                if trading_day_str not in week_trading_days:
                    return False
                # 当前是本周第几个交易日（从1开始）
                idx = week_trading_days.index(trading_day_str) + 1
                return idx == schedule.weekday
            return False

        if schedule.freq == 'monthly':
            if schedule.tradingday is not None:
                # 获取当月交易日列表
                month_str = dt.strftime('%Y-%m')
                month_days = [d for d in self._trading_days if d.startswith(month_str)]
                if not month_days:
                    return False
                idx = schedule.tradingday
                if idx > 0:
                    # 正数：第 N 个交易日
                    if idx <= len(month_days) and dt == pd.to_datetime(month_days[idx - 1]):
                        return True
                elif idx < 0:
                    # 负数：倒数第 N 个交易日
                    abs_idx = -idx
                    if abs_idx <= len(month_days) and dt == pd.to_datetime(month_days[-abs_idx]):
                        return True
            return False

        return False

    def _get_trading_days(self) -> List[str]:
        """从历史数据中提取交易日历。

        扫描 history/ 目录下所有 CSV 文件的日期列，取并集并排序。

        Returns:
            排序后的交易日列表 ['YYYY-MM-DD', ...]
        """
        history_dir = os.path.join(self.data_path, 'history')
        if not os.path.exists(history_dir):
            return []

        import marketdb
        db_path = marketdb.get_db_path(history_dir)
        if not os.path.exists(db_path):
            return []
        conn = marketdb.connect(db_path, init=False)
        try:
            return marketdb.get_all_trade_days(conn)
        finally:
            conn.close()

    def _process_orders(self, dt: str, price_mode: str = 'close') -> None:
        """处理订单：按指定基准价（开盘/收盘）+滑点模拟成交，更新 portfolio。

        Args:
            dt: 交易日 'YYYY-MM-DD'
            price_mode: 'open' 用开盘价撮合，'close' 用收盘价撮合
        """
        orders = list(_backtest_orders)
        if not orders:
            return

        clear_backtest_orders()

        for order in orders:
            security = order['symbol']
            action = order['action']
            target_value = order.get('target_value')
            target_qty = order.get('quantity')
            is_target = order.get('is_target', False)

            if price_mode == 'open':
                base_price = self._get_open_price(security, dt)
            else:
                base_price = self._get_close_price(security, dt)
            if base_price <= 0:
                log.warn(f"无法获取 {security} 在 {dt} 的{price_mode}价，跳过订单")
                continue

            # 涨跌停限制（聚宽语义：涨停无法买入、跌停无法卖出，成交 0 股）
            if action == 'buy' and self._is_limit_up(security, dt, base_price):
                log.info(f"{security} 在 {dt} 涨停，无法买入，成交0股")
                continue
            if action == 'sell' and self._is_limit_down(security, dt, base_price):
                log.info(f"{security} 在 {dt} 跌停，无法卖出，成交0股")
                continue

            price = self._apply_slippage(base_price, action)

            portfolio = self._context.portfolio
            current_pos = portfolio.positions.get(security)
            current_qty = current_pos.total_amount if current_pos else 0

            # ── order_target 模式（目标数量）──
            if is_target and target_qty is not None:
                delta_qty = target_qty - current_qty
                if delta_qty == 0:
                    continue
                if delta_qty > 0:
                    self._execute_buy(security, dt, delta_qty, price, order.get('reason', ''))
                else:
                    sell_qty = min(abs(delta_qty), current_qty)
                    if sell_qty > 0:
                        self._execute_sell(security, dt, sell_qty, price, order.get('reason', ''))
                continue

            # ── order 模式（直接数量）──
            if target_qty is not None and target_value is None and not is_target:
                if action == 'buy':
                    self._execute_buy(security, dt, target_qty, price, order.get('reason', ''))
                else:
                    sell_qty = min(target_qty, current_qty)
                    if sell_qty > 0:
                        self._execute_sell(security, dt, sell_qty, price, order.get('reason', ''))
                continue

            # ── order_target_value / order_value 模式（目标市值/金额）──
            if action == 'sell' and (target_value is None or target_value <= 0):
                if current_pos and current_pos.total_amount > 0:
                    self._execute_sell(security, dt, current_pos.total_amount, price,
                                      order.get('reason', ''))
                continue

            if target_value is not None:
                current_value = current_qty * price
                delta_value = target_value - current_value

                if delta_value > 0:
                    self._execute_buy_by_value(security, dt, delta_value, price,
                                              order.get('reason', ''))
                elif delta_value < 0 and current_qty > 0:
                    sell_value = abs(delta_value)
                    sell_qty = min(int(sell_value / price), current_qty)
                    sell_qty = (sell_qty // self.LOT_SIZE) * self.LOT_SIZE
                    if sell_qty <= 0 and current_qty > 0:
                        sell_qty = current_qty
                    if sell_qty > 0:
                        self._execute_sell(security, dt, sell_qty, price,
                                          order.get('reason', ''))

        self._recalc_portfolio_value()

    def _apply_slippage(self, price: float, action: str) -> float:
        """应用滑点到成交价（聚宽语义：价差对半分摊到买卖两侧）。

        聚宽 FixedSlippage(value): 买价 = 基准价 + value/2, 卖价 = 基准价 - value/2
        聚宽 PriceRelatedSlippage(value): 买价 = 基准价 ×(1 + value/2), 卖价 = ×(1 - value/2)

        Args:
            price: 基准价（开盘价或收盘价）
            action: 'buy' 或 'sell'

        Returns:
            应用滑点后的成交价
        """
        if self._slippage_type == 'fixed':
            half = self._slippage_fixed / 2.0
            return price + half if action == 'buy' else price - half
        else:  # price_related
            half = self._slippage_percent / 2.0
            return price * (1 + half) if action == 'buy' else price * (1 - half)

    def _execute_buy(self, security: str, dt: str, quantity: int, price: float, reason: str) -> None:
        """执行买入（按数量）。"""
        portfolio = self._context.portfolio
        cash_available = portfolio.available_cash

        # 100股整数倍
        quantity = (quantity // self.LOT_SIZE) * self.LOT_SIZE
        if quantity <= 0:
            return

        buy_amount = quantity * price
        commission = max(buy_amount * self._open_commission, self._min_commission)
        total_cost = buy_amount + commission

        if total_cost > cash_available:
            max_qty = int((cash_available - self._min_commission) / price / self.LOT_SIZE) * self.LOT_SIZE
            if max_qty <= 0:
                log.warn(f"资金不足，无法买入 {security}（需 {total_cost:.0f}，可用 {cash_available:.0f}）")
                return
            quantity = max_qty
            buy_amount = quantity * price
            commission = max(buy_amount * self._open_commission, self._min_commission)
            total_cost = buy_amount + commission

        portfolio.available_cash -= total_cost

        # 更新持仓
        if security in portfolio.positions:
            pos = portfolio.positions[security]
            old_total = pos.avg_cost * pos.total_amount
            new_total = price * quantity
            pos.total_amount += quantity
            pos.closeable_amount = pos.total_amount
            pos.avg_cost = (old_total + new_total) / pos.total_amount if pos.total_amount > 0 else 0.0
            pos.acc_avg_cost = pos.avg_cost
            pos.hold_cost = pos.avg_cost
            pos.price = price
        else:
            portfolio.positions[security] = Position(
                security=security, total_amount=quantity, closeable_amount=quantity,
                avg_cost=price, acc_avg_cost=price, hold_cost=price, price=price,
                side='long',
            )

        self._trades.append({
            'date': dt, 'symbol': security, 'action': 'buy',
            'price': round(price, 3), 'quantity': quantity,
            'amount': round(buy_amount, 2), 'commission': round(commission, 2),
            'reason': reason,
        })

    def _execute_buy_by_value(self, security: str, dt: str, value: float, price: float, reason: str) -> None:
        """执行买入（按金额）。"""
        portfolio = self._context.portfolio
        cash_available = portfolio.available_cash

        estimated_commission = max(value * self._open_commission, self._min_commission)
        max_amount = min(value, cash_available - estimated_commission)

        quantity = int(max_amount / price / self.LOT_SIZE) * self.LOT_SIZE
        if quantity <= 0:
            return

        buy_amount = quantity * price
        commission = max(buy_amount * self._open_commission, self._min_commission)
        total_cost = buy_amount + commission

        portfolio.available_cash -= total_cost

        if security in portfolio.positions:
            pos = portfolio.positions[security]
            old_total = pos.avg_cost * pos.total_amount
            new_total = price * quantity
            pos.total_amount += quantity
            pos.closeable_amount = pos.total_amount
            pos.avg_cost = (old_total + new_total) / pos.total_amount if pos.total_amount > 0 else 0.0
            pos.acc_avg_cost = pos.avg_cost
            pos.hold_cost = pos.avg_cost
            pos.price = price
        else:
            portfolio.positions[security] = Position(
                security=security, total_amount=quantity, closeable_amount=quantity,
                avg_cost=price, acc_avg_cost=price, hold_cost=price, price=price,
                side='long',
            )

        self._trades.append({
            'date': dt, 'symbol': security, 'action': 'buy',
            'price': round(price, 3), 'quantity': quantity,
            'amount': round(buy_amount, 2), 'commission': round(commission, 2),
            'reason': reason,
        })

    def _execute_sell(self, security: str, dt: str, quantity: int, price: float, reason: str) -> None:
        """执行卖出。"""
        portfolio = self._context.portfolio
        pos = portfolio.positions.get(security)
        if not pos or pos.total_amount <= 0:
            return

        sell_quantity = min(quantity, pos.total_amount)
        sell_amount = sell_quantity * price

        stamp_tax = sell_amount * self._close_tax
        commission = max(sell_amount * self._close_commission, self._min_commission)
        net_cash = sell_amount - stamp_tax - commission

        portfolio.available_cash += net_cash
        pos.total_amount -= sell_quantity
        pos.closeable_amount = pos.total_amount

        if pos.total_amount <= 0:
            del portfolio.positions[security]

        self._trades.append({
            'date': dt, 'symbol': security, 'action': 'sell',
            'price': round(price, 3), 'quantity': sell_quantity,
            'amount': round(sell_amount, 2),
            'commission': round(commission + stamp_tax, 2),
            'reason': reason,
        })

    def _update_portfolio(self, dt: str) -> None:
        """更新持仓市值（用当日收盘价重估）。"""
        portfolio = self._context.portfolio
        if not portfolio.positions:
            portfolio.market_value = 0.0
            portfolio.total_value = portfolio.available_cash
            if portfolio.starting_cash > 0:
                portfolio.returns = (portfolio.total_value - portfolio.starting_cash) / portfolio.starting_cash
            return

        total_market_value = 0.0
        for symbol, pos in portfolio.positions.items():
            price = self._get_close_price(symbol, dt)
            if price > 0:
                pos.price = price
            total_market_value += pos.value

        portfolio.market_value = total_market_value
        portfolio.total_value = portfolio.available_cash + portfolio.market_value
        if portfolio.starting_cash > 0:
            portfolio.returns = (portfolio.total_value - portfolio.starting_cash) / portfolio.starting_cash

    def _recalc_portfolio_value(self) -> None:
        """重新计算 portfolio 的市值和总资产。"""
        portfolio = self._context.portfolio
        total_market_value = sum(pos.value for pos in portfolio.positions.values())
        portfolio.market_value = total_market_value
        portfolio.total_value = portfolio.available_cash + portfolio.market_value
        if portfolio.starting_cash > 0:
            portfolio.returns = (portfolio.total_value - portfolio.starting_cash) / portfolio.starting_cash

    def _get_bar_price(self, security: str, dt: str, field: str = 'close') -> float:
        """获取指定股票在指定日期某一字段的价格（open/close/high/low）。

        使用 DatetimeIndex 缓存，点查 O(1)，避免每次全表扫描。
        """
        if security not in self._price_cache:
            df = read_csv(security)
            if df.empty:
                return 0.0
            # 以 date 为索引存储，后续用 .loc 点查
            self._price_cache[security] = df.set_index('date').sort_index()

        df = self._price_cache[security]
        if field not in df.columns:
            return 0.0
        dt_ts = pd.to_datetime(dt)
        if dt_ts not in df.index:
            return 0.0
        val = df.at[dt_ts, field]
        return float(val) if not pd.isna(val) else 0.0

    def _get_close_price(self, security: str, dt: str) -> float:
        """获取指定股票在指定日期的收盘价。"""
        return self._get_bar_price(security, dt, 'close')

    def _get_open_price(self, security: str, dt: str) -> float:
        """获取指定股票在指定日期的开盘价。"""
        return self._get_bar_price(security, dt, 'open')

    def _get_prev_close(self, security: str, dt: str) -> float:
        """获取指定股票在 dt 之前最近一个交易日的收盘价。"""
        if security not in self._price_cache:
            df = read_csv(security)
            if df.empty:
                return 0.0
            self._price_cache[security] = df.set_index('date').sort_index()
        df = self._price_cache[security]
        if 'close' not in df.columns or df.empty:
            return 0.0
        dt_ts = pd.to_datetime(dt)
        # searchsorted 找到 dt_ts 左侧最近一行，O(log n)
        pos = df.index.searchsorted(dt_ts)
        if pos == 0:
            return 0.0
        val = df['close'].iloc[pos - 1]
        return float(val) if not pd.isna(val) else 0.0
        prev = df[df['date'] < dt_ts]
    @staticmethod
    def _limit_ratio(security: str) -> float:
        """涨跌停幅度比例（主板 10%，创业板/科创板 20%）。

        注：ST 股为 5%，但回测数据中无法稳定判断 ST 状态，暂按板块默认值处理。
        """
        code = security.split('.')[0]
        if code.startswith(('300', '688')):
            return 0.20
        return 0.10

    def _is_limit_up(self, security: str, dt: str, base_price: float) -> bool:
        """判断当前撮合基准价是否处于涨停（无法买入）。"""
        prev_close = self._get_prev_close(security, dt)
        if prev_close <= 0:
            return False
        high_limit = round(prev_close * (1 + self._limit_ratio(security)), 2)
        return base_price >= high_limit - 0.001

    def _is_limit_down(self, security: str, dt: str, base_price: float) -> bool:
        """判断当前撮合基准价是否处于跌停（无法卖出）。"""
        prev_close = self._get_prev_close(security, dt)
        if prev_close <= 0:
            return False
        low_limit = round(prev_close * (1 - self._limit_ratio(security)), 2)
        return base_price <= low_limit + 0.001

    @staticmethod
    def _fill_mode_for_time(time_str: str) -> str:
        """根据调度时间返回成交模式（聚宽语义）。

        - 'open'  : time<=09:30（含 run_*(time='open')），按当日开盘价成交
        - 'close' : 09:30 < time <= 15:00（盘中 / close→14:55），按当日收盘价成交
        - 'none'  : time>15:00（after_close→15:05），收盘后下单当日无法成交，日终撤单

        Args:
            time_str: 'HH:MM'

        Returns:
            'open' | 'close' | 'none'
        """
        try:
            parts = str(time_str).split(':')
            minutes = int(parts[0]) * 60 + int(parts[1])
        except (ValueError, IndexError):
            return 'close'
        if minutes <= 9 * 60 + 30:
            return 'open'
        if minutes <= 15 * 60:  # 收盘 15:00
            return 'close'
        return 'none'

    def _record_daily_value(self, dt: str) -> None:
        """记录每日净值。

        Args:
            dt: 交易日字符串 'YYYY-MM-DD'
        """
        portfolio = self._context.portfolio
        self._daily_values.append({
            'date': dt,
            'value': round(portfolio.total_value, 2),
            'cash': round(portfolio.available_cash, 2),
            'market_value': round(portfolio.market_value, 2),
        })

    def _record_benchmark_value(self, dt: str) -> None:
        """记录基准指数每日净值。"""
        if not self.benchmark:
            return
        price = self._get_close_price(self.benchmark, dt)
        if price <= 0:
            return
        if not self._benchmark_values:
            # 第一天，设为初始资金
            self._benchmark_values.append({
                'date': dt,
                'price': price,
                'value': self.initial_cash,
            })
        else:
            # 按价格比例计算
            first_price = self._benchmark_values[0]['price']
            ratio = price / first_price if first_price > 0 else 1.0
            self._benchmark_values.append({
                'date': dt,
                'price': price,
                'value': round(self.initial_cash * ratio, 2),
            })

    def _build_backtest_context(self) -> Context:
        """创建回测用 Context。

        Returns:
            初始化的 Context 对象
        """
        portfolio = Portfolio(
            starting_cash=self.initial_cash,
            available_cash=self.initial_cash,
            transferable_cash=self.initial_cash,
            total_value=self.initial_cash,
            market_value=0.0,
            positions={},
        )
        run_params = RunParams(
            start_date=pd.to_datetime(self.start_date).date() if self.start_date else None,
            end_date=pd.to_datetime(self.end_date).date() if self.end_date else None,
            type='backtest',
            frequency='day',
        )
        return Context(
            portfolio=portfolio,
            subportfolios=[portfolio],
            current_dt=datetime.now(),
            previous_date=None,
            run_params=run_params,
            universe=[],
        )

    def _check_warmup_data(self) -> None:
        """检查回测起始日前是否有足够的历史数据（预热数据）。

        策略的 lookback 因子（均线、动量、波动率等）需要在回测起始日前就有
        足够的历史数据，否则前期无法产生有效信号，导致首笔交易推迟。

        规则：回测起始日前至少应有 60 个交易日的数据。
        """
        import marketdb as _mdb
        history_dir = os.path.join(self.data_path, 'history')
        db_path = _mdb.get_db_path(history_dir)
        if not os.path.exists(db_path):
            return

        conn = _mdb.connect(db_path, init=False)
        try:
            # 查询起始日之前数据库里最早的日期
            row = conn.execute(
                "SELECT MIN(date) as min_date FROM daily WHERE date < ?",
                (self.start_date,)
            ).fetchone()
            min_date = row['min_date'] if row else None

            if min_date is None:
                log.warn(
                    f"⚠️  预热数据缺失: 数据库中没有早于回测起始日 {self.start_date} 的历史数据。"
                    f" 策略 lookback 因子（均线/动量/波动率等）在回测初期将无法计算，"
                    f" 导致首笔交易显著推迟。"
                    f" 建议: 将数据起始日期设置到 {self.start_date[:4]}-01-01 之前（至少前推 3 个月）"
                    f" 并重新下载历史数据。"
                )
                return

            # 统计预热交易日数
            row2 = conn.execute(
                "SELECT COUNT(DISTINCT date) as cnt FROM daily WHERE date >= ? AND date < ?",
                (min_date, self.start_date)
            ).fetchone()
            warmup_days = row2['cnt'] if row2 else 0

            WARN_THRESHOLD = 60   # 低于此值发出警告
            if warmup_days < WARN_THRESHOLD:
                shortfall = WARN_THRESHOLD - warmup_days
                log.warn(
                    f"⚠️  预热数据不足: 回测起始日 {self.start_date} 前仅有 {warmup_days} 个交易日"
                    f"（最早: {min_date}），建议 ≥{WARN_THRESHOLD} 个。"
                    f" 策略 lookback 因子在前 ~{shortfall} 个调仓日可能无效，首笔交易将推迟。"
                    f" 建议: 在设置中将"数据起始日期"前移至"
                    f" {self.start_date[:4]}-01-01 之前并重新下载。"
                )
            else:
                log.info(
                    f"预热数据检查通过: 起始日 {self.start_date} 前有 {warmup_days} 个交易日"
                    f"（最早: {min_date}）"
                )
        except Exception as e:
            log.warn(f"预热数据检查失败（非致命）: {e}")
        finally:
            conn.close()

    def _update_module_context(self) -> None:
        """更新 fmdata.context 模块级单例。"""
        import fmdata.context as _ctx_module
        _ctx_module.context = self._context

    def _load_strategy(self):
        """动态加载策略模块。

        Returns:
            加载后的策略模块对象
        """
        import importlib.util
        import sys

        main_py = os.path.join(self.strategy_dir, 'main.py')
        if not os.path.exists(main_py):
            raise FileNotFoundError(f"策略文件不存在: {main_py}")

        spec = importlib.util.spec_from_file_location("strategy", main_py)
        if spec is None or spec.loader is None:
            raise ImportError(f"无法加载策略模块: {main_py}")

        module = importlib.util.module_from_spec(spec)

        # 将 fmdata 包路径加入 sys.path
        python_dir = os.path.dirname(os.path.abspath(os.path.join(os.path.dirname(__file__))))
        if python_dir not in sys.path:
            sys.path.insert(0, python_dir)

        # 注入全部 API 到策略全局命名空间（聚宽行为）
        import fmdata
        for name in fmdata.__all__:
            module.__dict__[name] = getattr(fmdata, name)

        # 注入聚宽平台自动提供的标准库
        from datetime import datetime as _dt, timedelta as _td, date as _d, time as _t
        import numpy as _np
        import pandas as _pd
        import math as _math
        module.__dict__['datetime'] = _dt
        module.__dict__['timedelta'] = _td
        module.__dict__['date'] = _d
        module.__dict__['time'] = _t
        module.__dict__['np'] = _np
        module.__dict__['numpy'] = _np
        module.__dict__['pd'] = _pd
        module.__dict__['pandas'] = _pd
        module.__dict__['math'] = _math

        try:
            import jqdata
            module.__dict__['jqdata'] = jqdata
        except ImportError:
            pass
        try:
            import jqlib
            module.__dict__['jqlib'] = jqlib
        except ImportError:
            pass

        spec.loader.exec_module(module)
        return module

    def _build_result(self) -> BacktestResult:
        """构建回测结果。

        计算总收益率、年化收益率、最大回撤、夏普比率等绩效指标。

        Returns:
            BacktestResult 对象
        """
        if not self._daily_values:
            return BacktestResult(
                start_date=self.start_date,
                end_date=self.end_date,
                initial_cash=self.initial_cash,
                final_value=self.initial_cash,
            )

        first_date = self._daily_values[0]['date']
        last_date = self._daily_values[-1]['date']
        final_value = self._daily_values[-1]['value']
        initial_cash = self.initial_cash

        # 总收益率
        total_return = (final_value - initial_cash) / initial_cash if initial_cash > 0 else 0.0

        # 年化收益率
        days = (pd.to_datetime(last_date) - pd.to_datetime(first_date)).days
        years = days / 365.0 if days > 0 else 1.0
        annual_return = (1.0 + total_return) ** (1.0 / years) - 1.0 if years > 0 and total_return > -1.0 else 0.0

        # 最大回撤
        max_drawdown = self._calc_max_drawdown()

        # 夏普比率（假设无风险利率 3%）
        sharpe_ratio = self._calc_sharpe_ratio(risk_free_rate=0.03)

        # 基准对比
        benchmark_return = 0.0
        alpha = 0.0
        if self._benchmark_values and len(self._benchmark_values) > 1:
            bench_final = self._benchmark_values[-1]['value']
            benchmark_return = (bench_final - initial_cash) / initial_cash if initial_cash > 0 else 0.0
            alpha = total_return - benchmark_return

        # 合并 record 数据到 daily_values
        if self._records:
            # 按日期聚合 record
            record_by_date = {}
            for r in self._records:
                d = r.get('date', '')
                if d not in record_by_date:
                    record_by_date[d] = {}
                for k, v in r.items():
                    if k != 'date':
                        record_by_date[d][k] = v
            for dv in self._daily_values:
                dv['records'] = record_by_date.get(dv['date'], {})

        return BacktestResult(
            start_date=first_date,
            end_date=last_date,
            initial_cash=initial_cash,
            final_value=round(final_value, 2),
            total_return=round(total_return, 4),
            annual_return=round(annual_return, 4),
            max_drawdown=round(max_drawdown, 4),
            sharpe_ratio=round(sharpe_ratio, 2),
            trade_count=len(self._trades),
            trades=self._trades,
            daily_values=self._daily_values,
            benchmark_return=round(benchmark_return, 4),
            alpha=round(alpha, 4),
            benchmark_values=self._benchmark_values,
        )

    def _calc_max_drawdown(self) -> float:
        """计算最大回撤。

        Returns:
            最大回撤（正数，如 0.15 表示 15% 回撤）
        """
        if len(self._daily_values) < 2:
            return 0.0

        values = [v['value'] for v in self._daily_values]
        peak = values[0]
        max_dd = 0.0

        for v in values:
            if v > peak:
                peak = v
            dd = (peak - v) / peak if peak > 0 else 0.0
            if dd > max_dd:
                max_dd = dd

        return max_dd

    def _calc_sharpe_ratio(self, risk_free_rate: float = 0.03) -> float:
        """计算夏普比率。

        Args:
            risk_free_rate: 无风险年利率

        Returns:
            夏普比率
        """
        if len(self._daily_values) < 2:
            return 0.0

        values = [v['value'] for v in self._daily_values]
        daily_returns = []
        for i in range(1, len(values)):
            if values[i - 1] > 0:
                daily_returns.append(values[i] / values[i - 1] - 1.0)

        if not daily_returns:
            return 0.0

        import numpy as np
        mean_return = np.mean(daily_returns)
        std_return = np.std(daily_returns, ddof=1)

        if std_return <= 0:
            return 0.0

        # 年化
        daily_rf = risk_free_rate / 252.0
        sharpe = (mean_return - daily_rf) / std_return * (252.0 ** 0.5)

        return float(sharpe)
