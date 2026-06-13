#!/usr/bin/env python3
"""FutureMon 策略模板

策略必须实现 update() 函数。该函数由调度器每分钟调用。

接口定义:
    def update(realtime_data: dict, account_info: dict) -> dict | None:
        Args:
            realtime_data: {symbol: {price, volume, change, changePercent, high, low, open, prevClose}}
            account_info: {positions: [...], balance: {totalAssets, availableCash, marketValue, profitLoss}}

        Returns:
            None - 无信号
            或 dict:
            {
                "action": "buy" | "sell",
                "symbol": "000001.SZ",
                "price": 12.34,
                "quantity": 100,
                "reason": "均线金叉买入信号"
            }
"""

from typing import Any


def update(realtime_data: dict, account_info: dict) -> dict | None:
    """策略更新函数 - 在此编写你的交易逻辑。

    Args:
        realtime_data: 实时行情数据，格式为 {symbol: {price, volume, ...}}
        account_info: 账户信息，包含 positions 和 balance

    Returns:
        信号字典或 None
    """
    # === 示例：简单的价格突破策略 ===
    #
    # 本示例仅作演示用途，不构成任何投资建议。
    # 请根据你的交易理念编写策略逻辑。

    # 获取关注的股票列表
    watch_symbols = list(realtime_data.keys())

    for symbol in watch_symbols:
        if symbol not in realtime_data:
            continue

        quote = realtime_data[symbol]
        price = quote.get("price", 0)
        change_percent = quote.get("changePercent", 0)

        # 示例逻辑：涨跌幅超过 3% 时发出信号
        # （这只是演示，实际策略应该更复杂）
        if abs(change_percent) > 0.03:
            action = "buy" if change_percent > 0 else "sell"
            return {
                "action": action,
                "symbol": symbol,
                "price": price,
                "quantity": 100,
                "reason": f"涨跌幅 {change_percent * 100:.2f}% 触发信号"
            }

    return None


# 如果直接运行此脚本，进行简单测试
if __name__ == "__main__":
    # 模拟测试数据
    test_realtime = {
        "000001.SZ": {
            "price": 12.50,
            "volume": 1000000,
            "change": 0.35,
            "changePercent": 0.0288,
            "high": 12.80,
            "low": 12.10,
            "open": 12.15,
            "prevClose": 12.15,
        },
        "600000.SH": {
            "price": 8.90,
            "volume": 2000000,
            "change": -0.30,
            "changePercent": -0.0326,
            "high": 9.20,
            "low": 8.85,
            "open": 9.20,
            "prevClose": 9.20,
        },
    }

    test_account = {
        "positions": [],
        "balance": {
            "totalAssets": 1000000,
            "availableCash": 1000000,
            "marketValue": 0,
            "profitLoss": 0,
        },
    }

    result = update(test_realtime, test_account)
    print(f"策略测试结果: {result}")
