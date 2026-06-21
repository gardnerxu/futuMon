"""fmdata 上下文模块

定义策略运行时的上下文对象，完全兼容聚宽 API：
    - Context: 策略运行时上下文 (context)
    - Portfolio: 投资组合
    - SubPortfolio: 子账户（兼容聚宽 subportfolios）
    - Position: 持仓信息
    - SecurityUnitData: 证券单元数据（get_current_data 返回值）

聚宽 Context 属性：
    context.current_dt       当前时间 (datetime)
    context.previous_date    前一交易日 (date)
    context.portfolio        当前投资组合
    context.subportfolios    子账户列表
    context.run_params       运行参数
    context.universe         股票池

聚宽 Portfolio 属性：
    portfolio.starting_cash     初始资金
    portfolio.available_cash    可用资金
    portfolio.transferable_cash 可取资金
    portfolio.locked_cash       冻结资金
    portfolio.total_value       总资产
    portfolio.returns           收益率
    portfolio.positions         {security: Position}
    portfolio.positions_value   持仓总市值
    portfolio.long_positions    多头持仓(同 positions)
    portfolio.short_positions   空头持仓(空)

聚宽 Position 属性：
    position.security       证券代码
    position.price          最新价格
    position.avg_cost       开仓均价
    position.acc_avg_cost   累计均价（同 avg_cost）
    position.hold_cost      持仓成本价
    position.init_time      建仓时间
    position.transact_time  最后交易时间
    position.total_amount   总数量
    position.closeable_amount 可卖数量
    position.today_amount   今仓
    position.value          持仓市值
    position.side           多空方向
"""

import json
import os
from dataclasses import dataclass, field
from datetime import datetime, date
from typing import Dict, Optional

from fmdata.config import get_account_dir
from fmdata.utils import safe_float


@dataclass
class Position:
    """持仓信息 — 兼容聚宽 Position 对象。

    Attributes:
        security: 股票代码
        price: 当前价格
        avg_cost: 开仓均价
        acc_avg_cost: 累计均价（同 avg_cost）
        hold_cost: 持仓成本价（同 avg_cost）
        init_time: 建仓时间
        transact_time: 最后交易时间
        total_amount: 总数量（股）
        closeable_amount: 可卖数量
        today_amount: 今日买入数量（T+1 不可卖）
        side: 多空方向 'long' / 'short'
    """
    security: str = ''
    price: float = 0.0
    avg_cost: float = 0.0
    acc_avg_cost: float = 0.0
    hold_cost: float = 0.0
    init_time: Optional[datetime] = None
    transact_time: Optional[datetime] = None
    total_amount: int = 0
    closeable_amount: int = 0
    today_amount: int = 0
    side: str = 'long'

    def __post_init__(self):
        """自动填充派生默认值。"""
        if self.acc_avg_cost == 0.0 and self.avg_cost != 0.0:
            self.acc_avg_cost = self.avg_cost
        if self.hold_cost == 0.0 and self.avg_cost != 0.0:
            self.hold_cost = self.avg_cost
        if self.closeable_amount == 0 and self.total_amount > 0:
            self.closeable_amount = self.total_amount

    # 向后兼容旧代码中的 quantity 属性
    @property
    def quantity(self) -> int:
        """兼容旧 API: 等同于 total_amount。"""
        return self.total_amount

    @quantity.setter
    def quantity(self, val: int):
        self.total_amount = val
        self.closeable_amount = val

    @property
    def value(self) -> float:
        """持仓市值 = 数量 × 当前价格。"""
        return self.total_amount * self.price


@dataclass
class Portfolio:
    """投资组合 — 兼容聚宽 Portfolio 对象。

    Attributes:
        starting_cash: 初始资金
        available_cash: 可用资金
        transferable_cash: 可取资金（等同 available_cash）
        locked_cash: 冻结资金
        total_value: 总资产（现金 + 持仓市值）
        returns: 收益率
        positions: 持仓字典 {security: Position}
        long_positions: 多头持仓（同 positions）
        short_positions: 空头持仓（A股暂为空）
    """
    starting_cash: float = 0.0
    available_cash: float = 0.0
    transferable_cash: float = 0.0
    locked_cash: float = 0.0
    total_value: float = 0.0
    returns: float = 0.0
    positions: Dict[str, Position] = field(default_factory=dict)
    short_positions: Dict[str, Position] = field(default_factory=dict)

    # 内部使用的字段
    market_value: float = 0.0

    @property
    def long_positions(self) -> Dict[str, Position]:
        """多头持仓（A 股普通持仓）。"""
        return self.positions

    @property
    def positions_value(self) -> float:
        """持仓总市值。"""
        return sum(pos.value for pos in self.positions.values())

    def update_position(self, security: str, total_amount: int,
                        avg_cost: float, price: float) -> None:
        """更新持仓。"""
        self.positions[security] = Position(
            security=security,
            total_amount=total_amount,
            closeable_amount=total_amount,
            avg_cost=avg_cost,
            acc_avg_cost=avg_cost,
            hold_cost=avg_cost,
            price=price,
            side='long',
        )
        self._recalc()

    def remove_position(self, security: str) -> bool:
        """移除持仓。"""
        if security in self.positions:
            del self.positions[security]
            self._recalc()
            return True
        return False

    def set_cash(self, cash: float) -> None:
        """设置可用现金。"""
        self.available_cash = cash
        self.transferable_cash = cash
        self._recalc()

    def _recalc(self) -> None:
        """重新计算市值和总资产。"""
        self.market_value = sum(pos.value for pos in self.positions.values())
        self.total_value = self.available_cash + self.market_value
        if self.starting_cash > 0:
            self.returns = (self.total_value - self.starting_cash) / self.starting_cash


# SubPortfolio 是 Portfolio 的别名（兼容聚宽 subportfolios 接口）
SubPortfolio = Portfolio


@dataclass
class RunParams:
    """运行参数 — 兼容聚宽 context.run_params。"""
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    type: str = 'backtest'  # 'backtest' | 'sim_trade'
    frequency: str = 'day'  # 'day' | 'minute' | 'tick'


@dataclass
class Context:
    """策略运行时上下文 — 兼容聚宽 context 对象。

    Attributes:
        portfolio: 当前投资组合
        subportfolios: 子账户列表
        current_dt: 当前时间（datetime）
        previous_date: 前一交易日（date）
        run_params: 运行参数
        universe: 当前股票池
    """
    portfolio: Portfolio = field(default_factory=Portfolio)
    subportfolios: list = field(default_factory=list)
    current_dt: datetime = field(default_factory=datetime.now)
    previous_date: Optional[date] = None
    run_params: RunParams = field(default_factory=RunParams)
    universe: list = field(default_factory=list)


@dataclass
class SecurityUnitData:
    """证券单元数据 — get_current_data() 返回值中的单只股票数据。

    兼容聚宽:
        data = get_current_data()
        data['000001.XSHE'].day_open
        data['000001.XSHE'].last_price
        data['000001.XSHE'].paused
        data['000001.XSHE'].is_st
        data['000001.XSHE'].high_limit
        data['000001.XSHE'].low_limit
    """
    day_open: float = 0.0
    last_price: float = 0.0
    high_limit: float = 0.0
    low_limit: float = 0.0
    paused: bool = False
    is_st: bool = False
    name: str = ''


# 模块级 context 单例
context = Context()


def build(account_dir: Optional[str] = None, realtime_data: Optional[dict] = None) -> Context:
    """从账户数据和实时行情构建 Context 对象。

    Args:
        account_dir: 账户数据目录路径
        realtime_data: 实时行情数据 {symbol: {price, ...}}

    Returns:
        构建好的 Context 对象
    """
    if account_dir is None:
        account_dir = get_account_dir()

    if realtime_data is None:
        realtime_data = {}

    # 读取 balance.json
    balance = _load_balance(account_dir)

    # 读取 positions.json
    positions_list = _load_positions(account_dir)

    # 构建 Position 字典
    positions: Dict[str, Position] = {}
    total_market_value = 0.0

    for pos_data in positions_list:
        symbol = pos_data.get('symbol', '')
        if not symbol:
            continue

        current_price = _get_current_price(symbol, pos_data, realtime_data)
        quantity = int(pos_data.get('quantity', 0))
        avg_cost = safe_float(pos_data.get('avgCost', 0))

        position = Position(
            security=symbol,
            total_amount=quantity,
            closeable_amount=quantity,
            avg_cost=avg_cost,
            acc_avg_cost=avg_cost,
            hold_cost=avg_cost,
            price=current_price,
            side='long',
        )
        positions[symbol] = position
        total_market_value += position.value

    starting_cash = safe_float(balance.get('totalAssets', 0))
    available_cash = safe_float(balance.get('availableCash', 0))

    portfolio = Portfolio(
        starting_cash=starting_cash,
        available_cash=available_cash,
        transferable_cash=available_cash,
        locked_cash=0.0,
        total_value=safe_float(balance.get('totalAssets', 0)),
        market_value=total_market_value if total_market_value > 0 else safe_float(balance.get('marketValue', 0)),
        positions=positions,
    )

    ctx = Context(
        portfolio=portfolio,
        subportfolios=[portfolio],
        current_dt=datetime.now(),
        previous_date=None,
        universe=[],
    )

    # 更新模块级单例
    import fmdata.context as _ctx_module
    _ctx_module.context = ctx

    return ctx


def build_backtest_context(initial_cash: float = 1000000.0) -> Context:
    """创建回测用 Context。

    Args:
        initial_cash: 初始资金

    Returns:
        回测用 Context 对象
    """
    portfolio = Portfolio(
        starting_cash=initial_cash,
        available_cash=initial_cash,
        transferable_cash=initial_cash,
        locked_cash=0.0,
        total_value=initial_cash,
        market_value=0.0,
        positions={},
    )
    ctx = Context(
        portfolio=portfolio,
        subportfolios=[portfolio],
        current_dt=datetime.now(),
        previous_date=None,
        universe=[],
    )

    import fmdata.context as _ctx_module
    _ctx_module.context = ctx

    return ctx


def _load_balance(account_dir: str) -> dict:
    """从 balance.json 加载账户余额。"""
    balance_file = os.path.join(account_dir, 'balance.json')
    if not os.path.exists(balance_file):
        return {'totalAssets': 0, 'availableCash': 0, 'marketValue': 0, 'profitLoss': 0}
    try:
        with open(balance_file, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return {'totalAssets': 0, 'availableCash': 0, 'marketValue': 0, 'profitLoss': 0}


def _load_positions(account_dir: str) -> list:
    """从 positions.json 加载持仓列表。"""
    positions_file = os.path.join(account_dir, 'positions.json')
    if not os.path.exists(positions_file):
        return []
    try:
        with open(positions_file, 'r', encoding='utf-8') as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def _get_current_price(symbol: str, pos_data: dict, realtime_data: dict) -> float:
    """获取股票当前价格。"""
    if symbol in realtime_data:
        quote = realtime_data[symbol]
        if isinstance(quote, dict):
            price = quote.get('price', 0)
            if price and float(price) > 0:
                return safe_float(price)
    current_price = pos_data.get('currentPrice', 0)
    if current_price and float(current_price) > 0:
        return safe_float(current_price)
    return 0.0
