#!/usr/bin/env python3
"""FutureMon 旧版策略模板（兼容保留）

⚠️ 此为旧版策略接口，建议使用 strategy_template_new.py 的聚宽兼容接口。

旧策略必须实现 update() 函数，该函数由调度器每分钟调用。

接口定义:
    def update(realtime_data: dict, account_info: dict) -> dict | None:
        Args:
            realtime_data: {symbol: {price, volume, change, changePercent, ...}}
            account_info: {positions: [...], balance: {...}}
        Returns:
            None 或信号字典 {action, symbol, price, quantity, reason}
"""

from typing import Any


def update(realtime_data: dict, account_info: dict) -> dict | None:
    """策略更新函数 - 旧版接口示例。"""
    watch_symbols = list(realtime_data.keys())

    for symbol in watch_symbols:
        if symbol not in realtime_data:
            continue

        quote = realtime_data[symbol]
        price = quote.get("price", 0)
        change_percent = quote.get("changePercent", 0)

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


if __name__ == "__main__":
    test_realtime = {
        "000001.SZ": {"price": 12.50, "volume": 1000000, "changePercent": 0.0288},
    }
    test_account = {"positions": [], "balance": {"totalAssets": 1000000}}
    result = update(test_realtime, test_account)
    print(f"策略测试结果: {result}")
