"""fmdata 回测配置模块

提供完全兼容聚宽的回测配置 API：
    - set_benchmark(security): 设置基准指数
    - set_slippage(FixedSlippage(0.02)): 设置滑点模型
    - set_order_cost(OrderCost(...), type='stock'): 设置交易成本
    - set_option('use_real_price', True): 设置回测选项
    - record(**kwargs): 记录自定义指标

聚宽标准用法：
    def initialize(context):
        set_benchmark('000300.XSHG')
        set_slippage(FixedSlippage(0.02))
        set_order_cost(OrderCost(
            open_tax=0,
            close_tax=0.001,
            open_commission=0.0003,
            close_commission=0.0003,
            close_today_commission=0,
            min_commission=5
        ), type='stock')
        set_option('use_real_price', True)
"""

from dataclasses import dataclass, field
from typing import Dict, List, Optional, Union


# ── 聚宽兼容的配置类 ──────────────────────────────────────────

class OrderCost:
    """交易成本配置类 — 兼容聚宽 OrderCost。

    聚宽用法:
        set_order_cost(OrderCost(
            open_tax=0,
            close_tax=0.001,
            open_commission=0.0003,
            close_commission=0.0003,
            close_today_commission=0,
            min_commission=5
        ), type='stock')

    Args:
        open_tax: 买入时印花税率（A股为0）
        close_tax: 卖出时印花税率（A股 0.001）
        open_commission: 买入佣金率
        close_commission: 卖出佣金率
        close_today_commission: 平今佣金率（A股为0）
        min_commission: 最低佣金（元）
    """

    def __init__(
        self,
        open_tax: float = 0.0,
        close_tax: float = 0.001,
        open_commission: float = 0.0003,
        close_commission: float = 0.0003,
        close_today_commission: float = 0.0,
        min_commission: float = 5.0,
    ):
        self.open_tax = open_tax
        self.close_tax = close_tax
        self.open_commission = open_commission
        self.close_commission = close_commission
        self.close_today_commission = close_today_commission
        self.min_commission = min_commission


class FixedSlippage:
    """固定值滑点模型 — 兼容聚宽 FixedSlippage。

    成交价 = 收盘价 ± 固定值

    聚宽用法:
        set_slippage(FixedSlippage(0.02))  # 每笔交易滑点 0.02 元

    Args:
        value: 固定滑点值（元/股）
    """

    def __init__(self, value: float = 0.02):
        self.value = value
        self.type = 'fixed'


class PriceRelatedSlippage:
    """百分比滑点模型 — 兼容聚宽 PriceRelatedSlippage。

    成交价 = 收盘价 × (1 ± 百分比)

    聚宽用法:
        set_slippage(PriceRelatedSlippage(0.002))  # 0.2% 滑点

    Args:
        value: 滑点百分比（如 0.002 = 0.2%）
    """

    def __init__(self, value: float = 0.002):
        self.value = value
        self.type = 'price_related'


# ── 内部配置状态 ──────────────────────────────────────────────

@dataclass
class SlippageConfig:
    """内部滑点配置。"""
    type: str = 'price_related'  # 'fixed' | 'price_related'
    fixed: float = 0.0
    percent: float = 0.00246


@dataclass
class CommissionConfig:
    """内部佣金配置。"""
    open_tax: float = 0.0
    close_tax: float = 0.001
    open_commission: float = 0.0003
    close_commission: float = 0.0003
    close_today_commission: float = 0.0
    min_commission: float = 5.0

    # 向后兼容旧属性名
    @property
    def open_rate(self) -> float:
        return self.open_commission

    @property
    def close_rate(self) -> float:
        return self.close_commission


# 模块级配置状态
_benchmark: Optional[str] = None
_slippage: SlippageConfig = SlippageConfig()
_commission: CommissionConfig = CommissionConfig()
_options: Dict[str, object] = {}
_records: List[Dict] = []


# ── 公共 API ──────────────────────────────────────────────

def set_benchmark(security: str) -> None:
    """设置基准指数。

    聚宽用法:
        set_benchmark('000300.XSHG')  # 沪深300

    Args:
        security: 基准指数代码
    """
    from fmdata.utils import jq_code_to_local
    global _benchmark
    _benchmark = jq_code_to_local(security)


def get_benchmark() -> Optional[str]:
    """获取当前基准指数代码。"""
    return _benchmark


def set_slippage(slippage_model: Union[FixedSlippage, PriceRelatedSlippage] = None,
                 slippage_type: str = 'price_related',
                 fixed: float = 0.0,
                 percent: float = 0.00246) -> None:
    """设置滑点模型。

    支持两种调用方式：
    1. 聚宽风格: set_slippage(FixedSlippage(0.02))
    2. 参数风格: set_slippage(slippage_type='fixed', fixed=0.02)

    Args:
        slippage_model: 滑点模型对象（聚宽风格）
        slippage_type: 滑点类型（参数风格）
        fixed: 固定滑点值
        percent: 百分比滑点值
    """
    global _slippage

    if slippage_model is not None:
        if isinstance(slippage_model, FixedSlippage):
            _slippage = SlippageConfig(type='fixed', fixed=slippage_model.value, percent=0.0)
        elif isinstance(slippage_model, PriceRelatedSlippage):
            _slippage = SlippageConfig(type='price_related', fixed=0.0, percent=slippage_model.value)
        else:
            _slippage = SlippageConfig(type=slippage_type, fixed=fixed, percent=percent)
    else:
        _slippage = SlippageConfig(type=slippage_type, fixed=fixed, percent=percent)


def get_slippage() -> SlippageConfig:
    """获取当前滑点配置。"""
    return _slippage


def set_commission(commission_model: Optional[OrderCost] = None,
                   open_rate: float = 0.0003,
                   close_rate: float = 0.0003,
                   close_tax: float = 0.001,
                   min_commission: float = 5.0) -> None:
    """设置佣金模型（旧接口，建议用 set_order_cost）。

    支持两种调用方式：
    1. 对象风格: set_commission(OrderCost(...))
    2. 参数风格: set_commission(open_rate=0.0003, close_rate=0.0003)
    """
    global _commission

    if commission_model is not None and isinstance(commission_model, OrderCost):
        _commission = CommissionConfig(
            open_tax=commission_model.open_tax,
            close_tax=commission_model.close_tax,
            open_commission=commission_model.open_commission,
            close_commission=commission_model.close_commission,
            close_today_commission=commission_model.close_today_commission,
            min_commission=commission_model.min_commission,
        )
    else:
        _commission = CommissionConfig(
            open_tax=0.0,
            close_tax=close_tax,
            open_commission=open_rate,
            close_commission=close_rate,
            close_today_commission=0.0,
            min_commission=min_commission,
        )


def get_commission() -> CommissionConfig:
    """获取当前佣金配置。"""
    return _commission


def set_order_cost(cost: OrderCost, type: str = 'stock') -> None:
    """设置完整交易成本（聚宽标准接口）。

    聚宽用法:
        set_order_cost(OrderCost(
            open_tax=0,
            close_tax=0.001,
            open_commission=0.0003,
            close_commission=0.0003,
            close_today_commission=0,
            min_commission=5
        ), type='stock')

    Args:
        cost: OrderCost 对象
        type: 证券类型 'stock' / 'fund' / 'index'（暂仅支持 stock）
    """
    global _commission

    if isinstance(cost, OrderCost):
        _commission = CommissionConfig(
            open_tax=cost.open_tax,
            close_tax=cost.close_tax,
            open_commission=cost.open_commission,
            close_commission=cost.close_commission,
            close_today_commission=cost.close_today_commission,
            min_commission=cost.min_commission,
        )
    elif isinstance(cost, dict):
        # 兼容旧的 dict 风格
        _commission = CommissionConfig(
            open_tax=cost.get('open_tax', 0.0),
            close_tax=cost.get('close_tax', 0.001),
            open_commission=cost.get('open_commission', 0.0003),
            close_commission=cost.get('close_commission', 0.0003),
            close_today_commission=cost.get('close_today_commission', 0.0),
            min_commission=cost.get('min_commission', 5.0),
        )


def set_option(key: str, value) -> None:
    """设置回测选项。

    聚宽用法:
        set_option('use_real_price', True)
        set_option('avoid_future_data', True)

    支持的选项：
        - 'use_real_price': bool  是否使用真实价格
        - 'avoid_future_data': bool 是否避免未来数据
        - 'order_volume_ratio': float 最大成交量比例

    Args:
        key: 选项名
        value: 选项值
    """
    global _options
    _options[key] = value


def get_option(key: str, default=None):
    """获取回测选项。"""
    return _options.get(key, default)


# ── 记录 API ──────────────────────────────────────────────

def record(**kwargs) -> None:
    """记录自定义指标。

    聚宽用法:
        record(market_cap=1000000, pe_ratio=15.2)

    在回测结果中可以查看记录的数据。
    """
    global _records
    from fmdata.context import context as _ctx
    dt = _ctx.current_dt if _ctx else None
    date_str = dt.strftime('%Y-%m-%d') if dt else ''
    entry = {'date': date_str, **kwargs}
    _records.append(entry)


def get_records() -> List[Dict]:
    """获取所有记录的数据。"""
    return list(_records)


def clear_records() -> None:
    """清空记录。"""
    global _records
    _records = []


# ── 配置重置 ──────────────────────────────────────────────

def reset_config() -> None:
    """重置所有回测配置到默认值。"""
    global _benchmark, _slippage, _commission, _options, _records
    _benchmark = None
    _slippage = SlippageConfig()
    _commission = CommissionConfig()
    _options = {}
    _records = []
