# 测试策略
def update(realtime_data: dict, account_info: dict) -> dict | None:
    """
    简单测试：如果平安银行跌幅超过1%，返回买入信号。
    """
    symbol = "000001.SZ"
    if symbol in realtime_data:
        quote = realtime_data[symbol]
        change_pct = quote.get("changePercent", 0)
        if change_pct < -0.01:
            return {
                "action": "buy",
                "symbol": symbol,
                "price": quote.get("price", 0),
                "quantity": 100,
                "reason": f"跌幅{change_pct*100:.2f}%，触发买入"
            }
    return None
