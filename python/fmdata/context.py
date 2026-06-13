"""fmdata 上下文模块

定义策略运行时的上下文对象：Context, Portfolio, Position。
提供 build() 函数从账户数据和实时行情构建 Context。
提供 build_backtest_context() 函数创建回测用 Context。
"""

import json
import os
from dataclasses import dataclass, field
from datetime import datetime
from typing import Dict, Optional

from fmdata.config import get_account_dir
from fmdata.utils import safe_float


@dataclass
class Position:
    """持仓信息。

    Attributes:
        security: 股票代码，如 "000001.SZ"
        quantity: 持仓数量（股）
        avg_cost: 持仓成本价
        price: 当前价格（从实时行情获取）
    """
    security: str = ''
    quantity: int = 0
    avg_cost: float = 0.0
    price: float = 0.0

    @property
    def value(self) -> float:
        """持仓市值 = 数量 × 当前价格。"""
        return self.quantity * self.price


@dataclass
class Portfolio:
    """投资组合信息。

    Attributes:
        total_value: 总资产
        available_cash: 可用现金
        market_value: 持仓市值
        positions: 持仓字典 {symbol: Position}
    """
    total_value: float = 0.0
    available_cash: float = 0.0
    market_value: float = 0.0
    positions: Dict[str, Position] = field(default_factory=dict)

    @property
    def positions_value(self) -> float:
        """持仓总市值（等同于 market_value）。"""
        return self.market_value

    def update_position(self, security: str, quantity: int, avg_cost: float, price: float) -> None:
        """更新持仓信息。

        若该股票已有持仓，则更新；否则新增。

        Args:
            security: 股票代码
            quantity: 持仓数量
            avg_cost: 持仓成本价
            price: 当前价格
        """
        self.positions[security] = Position(
            security=security,
            quantity=quantity,
            avg_cost=avg_cost,
            price=price,
        )
        self._recalc()

    def remove_position(self, security: str) -> bool:
        """移除持仓。

        Args:
            security: 股票代码

        Returns:
            是否成功移除（持仓不存在时返回 False）
        """
        if security in self.positions:
            del self.positions[security]
            self._recalc()
            return True
        return False

    def set_cash(self, cash: float) -> None:
        """设置可用现金。

        Args:
            cash: 可用现金金额
        """
        self.available_cash = cash
        self.total_value = self.available_cash + self.market_value

    def _recalc(self) -> None:
        """重新计算市值和总资产。"""
        self.market_value = sum(pos.value for pos in self.positions.values())
        self.total_value = self.available_cash + self.market_value


@dataclass
class Context:
    """策略运行时上下文。

    Attributes:
        portfolio: 投资组合
        current_dt: 当前运行时间
        universe: 当前关注的股票池（暂为空列表，P2 阶段实现）
    """
    portfolio: Portfolio = field(default_factory=Portfolio)
    current_dt: datetime = field(default_factory=datetime.now)
    universe: list = field(default_factory=list)


# 模块级 context 单例
context = Context()


def build(account_dir: Optional[str] = None, realtime_data: Optional[dict] = None) -> Context:
    """从账户数据和实时行情构建 Context 对象。

    Args:
        account_dir: 账户数据目录路径（包含 balance.json 和 positions.json）。
                     若为 None，则从 config.get_account_dir() 获取。
        realtime_data: 实时行情数据，格式为 {symbol: {price, ...}}。
                       用于填充 Position 的当前价格。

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

        # 从实时行情获取当前价格，回退到持仓记录中的价格
        current_price = _get_current_price(symbol, pos_data, realtime_data)

        position = Position(
            security=symbol,
            quantity=int(pos_data.get('quantity', 0)),
            avg_cost=safe_float(pos_data.get('avgCost', 0)),
            price=current_price,
        )
        positions[symbol] = position
        total_market_value += position.value

    # 构建 Portfolio
    portfolio = Portfolio(
        total_value=safe_float(balance.get('totalAssets', 0)),
        available_cash=safe_float(balance.get('availableCash', 0)),
        market_value=total_market_value if total_market_value > 0 else safe_float(balance.get('marketValue', 0)),
        positions=positions,
    )

    # 构建 Context
    ctx = Context(
        portfolio=portfolio,
        current_dt=datetime.now(),
        universe=[],
    )

    # 更新模块级单例
    import fmdata.context as _ctx_module
    _ctx_module.context = ctx

    return ctx


def build_backtest_context(initial_cash: float = 1000000.0) -> Context:
    """创建回测用 Context。

    初始只有现金，无持仓。

    Args:
        initial_cash: 初始资金

    Returns:
        回测用 Context 对象
    """
    portfolio = Portfolio(
        total_value=initial_cash,
        available_cash=initial_cash,
        market_value=0.0,
        positions={},
    )
    ctx = Context(
        portfolio=portfolio,
        current_dt=datetime.now(),
        universe=[],
    )

    # 更新模块级单例
    import fmdata.context as _ctx_module
    _ctx_module.context = ctx

    return ctx


def _load_balance(account_dir: str) -> dict:
    """从 balance.json 加载账户余额。

    Args:
        account_dir: 账户数据目录

    Returns:
        余额字典，包含 totalAssets, availableCash, marketValue, profitLoss
    """
    balance_file = os.path.join(account_dir, 'balance.json')
    if not os.path.exists(balance_file):
        return {
            'totalAssets': 0,
            'availableCash': 0,
            'marketValue': 0,
            'profitLoss': 0,
        }

    try:
        with open(balance_file, 'r', encoding='utf-8') as f:
            return json.load(f)
    except (json.JSONDecodeError, OSError):
        return {
            'totalAssets': 0,
            'availableCash': 0,
            'marketValue': 0,
            'profitLoss': 0,
        }


def _load_positions(account_dir: str) -> list:
    """从 positions.json 加载持仓列表。

    Args:
        account_dir: 账户数据目录

    Returns:
        持仓列表，每个元素为 {symbol, name, quantity, avgCost, currentPrice, marketValue, profitLoss}
    """
    positions_file = os.path.join(account_dir, 'positions.json')
    if not os.path.exists(positions_file):
        return []

    try:
        with open(positions_file, 'r', encoding='utf-8') as f:
            data = json.load(f)
        if isinstance(data, list):
            return data
        return []
    except (json.JSONDecodeError, OSError):
        return []


def _get_current_price(symbol: str, pos_data: dict, realtime_data: dict) -> float:
    """获取股票当前价格。

    优先从实时行情获取，回退到持仓记录中的 currentPrice，最后默认 0。

    Args:
        symbol: 股票代码
        pos_data: 持仓数据字典
        realtime_data: 实时行情数据 {symbol: {price, ...}}

    Returns:
        当前价格
    """
    # 优先从实时行情获取
    if symbol in realtime_data:
        quote = realtime_data[symbol]
        if isinstance(quote, dict):
            price = quote.get('price', 0)
            if price and float(price) > 0:
                return safe_float(price)

    # 回退到持仓记录中的价格
    current_price = pos_data.get('currentPrice', 0)
    if current_price and float(current_price) > 0:
        return safe_float(current_price)

    return 0.0
