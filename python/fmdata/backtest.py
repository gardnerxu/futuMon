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
from datetime import datetime, timedelta
from typing import Dict, List, Optional

import pandas as pd

from fmdata.config import init as config_init
from fmdata.context import Context, Portfolio, Position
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


class BacktestEngine:
    """回测引擎。

    遍历交易日，在指定时间点触发回调，维护虚拟账户。
    模拟成交规则：
        - 买入：按收盘价计算可买股数（100股整数倍），扣除现金
        - 卖出：按收盘价卖出，回收现金
        - 佣金：万三（0.0003），最低5元
        - 印花税：卖出时千分之一（0.001）
    """

    # A股交易费用常量
    COMMISSION_RATE = 0.0003       # 佣金费率：万三
    COMMISSION_MIN = 5.0           # 佣金最低：5元
    STAMP_TAX_RATE = 0.001         # 印花税率：千一（仅卖出）
    LOT_SIZE = 100                 # 买入最小单位：100股

    def __init__(
        self,
        data_path: str,
        strategy_dir: str,
        start_date: str,
        end_date: str,
        initial_cash: float = 1000000.0,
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

        # 回测状态
        self._context: Optional[Context] = None
        self._trading_days: List[str] = []
        self._trades: List[dict] = []
        self._daily_values: List[dict] = []
        self._price_cache: Dict[str, pd.DataFrame] = {}

    def run(self) -> BacktestResult:
        """执行回测。

        Returns:
            BacktestResult 回测结果对象
        """
        # 1. 初始化 fmdata 配置
        config_init(data_path=self.data_path, strategy_dir=self.strategy_dir)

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

        # 6. 调用 initialize(context) — 策略注册回调
        if hasattr(strategy_module, 'initialize') and callable(strategy_module.initialize):
            strategy_module.initialize(self._context)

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

        # 8. 初始化 g 状态
        g.set_initialized(True)

        # 9. 遍历每个交易日
        for trading_day in self._trading_days:
            self._on_trading_day(trading_day, strategy_module)

        # 10. 清理回测模式
        clear_backtest_mode()
        clear_backtest_cutoff()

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

        # 设置数据截断到当前日期（防止未来数据泄漏）
        set_backtest_cutoff(trading_day)

        # 更新持仓价格（用当日收盘价）
        self._update_portfolio(trading_day)

        # 检查调度项并触发回调
        schedules = get_schedules()
        for schedule in schedules:
            if self._should_trigger(schedule, dt):
                try:
                    schedule.func(self._context)
                except Exception as e:
                    log.warn(f"回调 {schedule.func.__name__} 执行错误: {e}")

        # 处理当日产生的订单
        self._process_orders(trading_day)

        # 记录每日净值
        self._record_daily_value(trading_day)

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
            if schedule.weekday is not None and dt.weekday() == schedule.weekday:
                return True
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

        all_dates = set()
        for filename in os.listdir(history_dir):
            if not filename.endswith('.csv'):
                continue
            csv_path = os.path.join(history_dir, filename)
            try:
                # 仅读取 date 列以提高性能
                df = pd.read_csv(csv_path, usecols=['date'], encoding='utf-8')
                for date_val in df['date'].dropna().unique():
                    all_dates.add(str(date_val).split(' ')[0])  # 取日期部分
            except Exception:
                continue

        return sorted(all_dates)

    def _process_orders(self, dt: str) -> None:
        """处理当日订单：按收盘价模拟成交，更新 portfolio。

        Args:
            dt: 交易日字符串 'YYYY-MM-DD'
        """
        orders = list(_backtest_orders)
        if not orders:
            return

        clear_backtest_orders()

        for order in orders:
            security = order['symbol']
            action = order['action']
            target_value = order['target_value']

            # 获取当日收盘价
            price = self._get_close_price(security, dt)
            if price <= 0:
                log.warn(f"无法获取 {security} 在 {dt} 的收盘价，跳过订单")
                continue

            portfolio = self._context.portfolio

            if action == 'sell' and target_value <= 0:
                # 全部卖出
                pos = portfolio.positions.get(security)
                if pos and pos.quantity > 0:
                    sell_quantity = pos.quantity
                    sell_amount = sell_quantity * price
                    # 印花税
                    stamp_tax = sell_amount * self.STAMP_TAX_RATE
                    # 佣金
                    commission = max(sell_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)
                    net_cash = sell_amount - stamp_tax - commission

                    portfolio.available_cash += net_cash
                    del portfolio.positions[security]

                    trade_record = {
                        'date': dt,
                        'symbol': security,
                        'action': 'sell',
                        'price': price,
                        'quantity': sell_quantity,
                        'amount': sell_amount,
                        'commission': commission + stamp_tax,
                        'reason': order.get('reason', ''),
                    }
                    self._trades.append(trade_record)

            elif action == 'buy':
                current_pos = portfolio.positions.get(security)
                current_value = current_pos.quantity * price if current_pos else 0.0
                delta_value = target_value - current_value

                if delta_value <= 0:
                    # 目标值 <= 当前值，不需要买入，可能需要部分卖出
                    if delta_value < 0 and current_pos and current_pos.quantity > 0:
                        # 部分卖出
                        sell_value = abs(delta_value)
                        sell_quantity = int(sell_value / price / self.LOT_SIZE) * self.LOT_SIZE
                        if sell_quantity > 0 and sell_quantity < current_pos.quantity:
                            sell_amount = sell_quantity * price
                            stamp_tax = sell_amount * self.STAMP_TAX_RATE
                            commission = max(sell_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)
                            net_cash = sell_amount - stamp_tax - commission

                            portfolio.available_cash += net_cash
                            current_pos.quantity -= sell_quantity

                            trade_record = {
                                'date': dt,
                                'symbol': security,
                                'action': 'sell',
                                'price': price,
                                'quantity': sell_quantity,
                                'amount': sell_amount,
                                'commission': commission + stamp_tax,
                                'reason': order.get('reason', ''),
                            }
                            self._trades.append(trade_record)
                        elif sell_quantity >= current_pos.quantity:
                            # 全部卖出
                            sell_quantity = current_pos.quantity
                            sell_amount = sell_quantity * price
                            stamp_tax = sell_amount * self.STAMP_TAX_RATE
                            commission = max(sell_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)
                            net_cash = sell_amount - stamp_tax - commission

                            portfolio.available_cash += net_cash
                            del portfolio.positions[security]

                            trade_record = {
                                'date': dt,
                                'symbol': security,
                                'action': 'sell',
                                'price': price,
                                'quantity': sell_quantity,
                                'amount': sell_amount,
                                'commission': commission + stamp_tax,
                                'reason': order.get('reason', ''),
                            }
                            self._trades.append(trade_record)
                    continue

                # 买入
                cash_available = portfolio.available_cash
                # 预计佣金
                estimated_amount = delta_value
                estimated_commission = max(estimated_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)
                max_buy_amount = cash_available - estimated_commission

                if max_buy_amount <= 0:
                    log.warn(f"资金不足，无法买入 {security}（需 {delta_value:.0f}，可用 {cash_available:.0f}）")
                    continue

                # 计算可买股数（100股整数倍）
                buy_quantity = int(max_buy_amount / price / self.LOT_SIZE) * self.LOT_SIZE
                if buy_quantity <= 0:
                    continue

                buy_amount = buy_quantity * price
                # 实际佣金
                commission = max(buy_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)

                total_cost = buy_amount + commission
                if total_cost > cash_available:
                    # 减少买入数量
                    buy_quantity -= self.LOT_SIZE
                    if buy_quantity <= 0:
                        continue
                    buy_amount = buy_quantity * price
                    commission = max(buy_amount * self.COMMISSION_RATE, self.COMMISSION_MIN)
                    total_cost = buy_amount + commission

                portfolio.available_cash -= total_cost

                # 更新持仓
                if security in portfolio.positions:
                    pos = portfolio.positions[security]
                    # 加权平均成本
                    old_total = pos.avg_cost * pos.quantity
                    new_total = price * buy_quantity
                    pos.quantity += buy_quantity
                    pos.avg_cost = (old_total + new_total) / pos.quantity if pos.quantity > 0 else 0.0
                    pos.price = price
                else:
                    portfolio.positions[security] = Position(
                        security=security,
                        quantity=buy_quantity,
                        avg_cost=price,
                        price=price,
                    )

                trade_record = {
                    'date': dt,
                    'symbol': security,
                    'action': 'buy',
                    'price': price,
                    'quantity': buy_quantity,
                    'amount': buy_amount,
                    'commission': commission,
                    'reason': order.get('reason', ''),
                }
                self._trades.append(trade_record)

            # 更新市值
            self._recalc_portfolio_value()

    def _update_portfolio(self, dt: str) -> None:
        """更新持仓市值（用当日收盘价重估）。

        Args:
            dt: 交易日字符串 'YYYY-MM-DD'
        """
        portfolio = self._context.portfolio
        if not portfolio.positions:
            portfolio.market_value = 0.0
            portfolio.total_value = portfolio.available_cash
            return

        total_market_value = 0.0
        for symbol, pos in portfolio.positions.items():
            price = self._get_close_price(symbol, dt)
            if price > 0:
                pos.price = price
            total_market_value += pos.value

        portfolio.market_value = total_market_value
        portfolio.total_value = portfolio.available_cash + portfolio.market_value

    def _recalc_portfolio_value(self) -> None:
        """重新计算 portfolio 的市值和总资产。"""
        portfolio = self._context.portfolio
        total_market_value = sum(pos.value for pos in portfolio.positions.values())
        portfolio.market_value = total_market_value
        portfolio.total_value = portfolio.available_cash + portfolio.market_value

    def _get_close_price(self, security: str, dt: str) -> float:
        """获取指定股票在指定日期的收盘价。

        使用缓存避免重复读取 CSV 文件。

        Args:
            security: 股票代码
            dt: 日期字符串 'YYYY-MM-DD'

        Returns:
            收盘价，获取失败返回 0.0
        """
        # 检查缓存
        if security not in self._price_cache:
            df = read_csv(security)
            if df.empty:
                return 0.0
            self._price_cache[security] = df

        df = self._price_cache[security]
        dt_ts = pd.to_datetime(dt)
        matched = df[df['date'] == dt_ts]

        if matched.empty:
            return 0.0

        close_val = matched['close'].iloc[0]
        return float(close_val) if not pd.isna(close_val) else 0.0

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

    def _build_backtest_context(self) -> Context:
        """创建回测用 Context。

        Returns:
            初始化的 Context 对象
        """
        portfolio = Portfolio(
            total_value=self.initial_cash,
            available_cash=self.initial_cash,
            market_value=0.0,
            positions={},
        )
        return Context(
            portfolio=portfolio,
            current_dt=datetime.now(),
            universe=[],
        )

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
