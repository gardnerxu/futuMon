#!/usr/bin/env python3
"""实时数据获取脚本

从多个公开 API 获取 A 股实时行情数据。
主数据源：腾讯财经 API（qt.gtimg.cn），备选：东方财富 API。

用法:
    python fetch_realtime.py --output ./data/realtime/realtime_cache.json [--symbols 000001.SZ,600000.SH]
"""

import argparse
import json
import os
import sys
import time
import urllib.request
import urllib.parse

try:
    import requests
    HAS_REQUESTS = True
except ImportError:
    HAS_REQUESTS = False

# 请求头
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
}

# 请求间隔（秒）
REQUEST_INTERVAL = 0.3

# 缓存有效期（秒）
CACHE_TTL = 30


def symbol_to_tencent(symbol: str) -> str:
    """将 Tushare 格式代码转换为腾讯格式。

    例：
        000001.SZ -> sz000001
        600000.SH -> sh600000
    """
    parts = symbol.split(".")
    if len(parts) != 2:
        return symbol.lower()

    code = parts[0]
    market = parts[1].upper()

    if market in ("SZ", "BJ"):
        return f"sz{code}"
    elif market == "SH":
        return f"sh{code}"
    else:
        return f"sz{code}"


def tencent_to_symbol(tencent_code: str) -> str:
    """将腾讯格式代码转回 Tushare 格式。"""
    if tencent_code.startswith("sz") or tencent_code.startswith("sh"):
        market = "SZ" if tencent_code.startswith("sz") else "SH"
        code = tencent_code[2:]
        return f"{code}.{market}"
    return tencent_code


def symbol_to_secid(symbol: str) -> str:
    """将 Tushare 格式代码转换为东方财富 secid。"""
    parts = symbol.split(".")
    if len(parts) != 2:
        return symbol

    code = parts[0]
    market = parts[1].upper()

    if market in ("SZ", "BJ"):
        return f"0.{code}"
    elif market == "SH":
        return f"1.{code}"
    else:
        return f"1.{code}"


def secid_to_symbol(secid: str) -> str:
    """将东方财富 secid 转回 Tushare 格式代码。"""
    parts = secid.split(".")
    if len(parts) != 2:
        return secid

    market_code = parts[0]
    code = parts[1]

    if market_code == "0":
        return f"{code}.SZ"
    elif market_code == "1":
        return f"{code}.SH"
    else:
        return f"{code}.SZ"


def fetch_tencent_batch(symbols: list[str]) -> list[dict]:
    """从腾讯财经 API 批量获取实时行情。

    接口: https://qt.gtimg.cn/q=sz000001,sh600000,...
    返回格式: v_sz000001="51~平安银行~000001~10.86~10.99~..."
    字段索引（以~分隔）:
        1=市场代码, 2=名称, 3=代码, 4=现价, 5=昨收, 6=今开,
        30=涨跌额, 31=涨跌幅(%), 32=成交量和成交额, 33=成交量(手),
        34=成交额(万), 10=最高, 9=最低
    """
    if not symbols:
        return []

    # 腾讯接口支持逗号分隔的批量查询，每批最多 30 只
    BATCH_SIZE = 30
    all_quotes = []

    for batch_start in range(0, len(symbols), BATCH_SIZE):
        batch = symbols[batch_start:batch_start + BATCH_SIZE]
        tencent_codes = [symbol_to_tencent(s) for s in batch]
        codes_str = ",".join(tencent_codes)

        url = f"https://qt.gtimg.cn/q={codes_str}"

        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=10) as resp:
                body = resp.read().decode("gbk")
        except Exception as e:
            print(json.dumps({
                "type": "error",
                "message": f"腾讯接口请求失败: {str(e)}"
            }, ensure_ascii=False), flush=True)
            continue

        # 解析每行
        for line in body.strip().split("\n"):
            line = line.strip()
            if not line or "=" not in line:
                continue

            try:
                # v_sz000001="51~平安银行~..."
                eq_pos = line.index("=")
                value_part = line[eq_pos + 1:].strip('"')
                if not value_part:
                    continue

                fields = value_part.split("~")
                if len(fields) < 35:
                    continue

                name = fields[1]
                code = fields[2]
                price = float(fields[3])
                prev_close = float(fields[4])
                open_price = float(fields[5])
                volume = int(float(fields[6]))  # 成交量(手)
                ext_data = fields[32].split("/") if fields[32] else []
                high = float(fields[33]) if len(fields) > 33 and fields[33] else 0
                low = float(fields[34]) if len(fields) > 34 and fields[34] else 0

                # 涨跌额和涨跌幅
                change = price - prev_close if prev_close > 0 else 0
                change_percent = (change / prev_close * 100) if prev_close > 0 else 0

                # 从 tencent_code 推回 symbol
                var_name = line[:eq_pos]
                tencent_code = var_name.replace("v_", "")
                symbol = tencent_to_symbol(tencent_code)

                # 成交额
                amount = float(fields[37]) * 10000 if len(fields) > 37 and fields[37] else 0

                # 换手率
                turnover_rate = float(fields[38]) / 100 if len(fields) > 38 and fields[38] else 0

                quote = {
                    "symbol": symbol,
                    "name": name,
                    "price": round(price, 2),
                    "change": round(change, 2),
                    "changePercent": round(change_percent / 100, 4),
                    "volume": volume * 100,  # 手转股
                    "amount": round(amount, 2),
                    "high": round(high, 2) if high > 0 else round(price, 2),
                    "low": round(low, 2) if low > 0 else round(price, 2),
                    "open": round(open_price, 2),
                    "prevClose": round(prev_close, 2),
                    "turnoverRate": round(turnover_rate, 4),
                    "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S")
                }

                all_quotes.append(quote)

            except (ValueError, IndexError) as e:
                print(json.dumps({
                    "type": "error",
                    "message": f"解析行情数据失败: {str(e)}"
                }, ensure_ascii=False), flush=True)
                continue

        if batch_start + BATCH_SIZE < len(symbols):
            time.sleep(REQUEST_INTERVAL)

    return all_quotes


def fetch_eastmoney_single(secid: str) -> dict | None:
    """从东方财富单股票接口获取实时行情（备选方案）。"""
    url = "https://push2.eastmoney.com/api/qt/stock/get"
    params = urllib.parse.urlencode({
        "secid": secid,
        "fields": "f43,f44,f45,f46,f47,f48,f57,f58,f60,f169,f170,f171",
        "_": str(int(time.time() * 1000))
    })
    full_url = f"{url}?{params}"

    try:
        req = urllib.request.Request(full_url, headers={
            **HEADERS,
            "Referer": "https://quote.eastmoney.com/"
        })
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode())
    except Exception as e:
        print(json.dumps({
            "type": "error",
            "message": f"东方财富 {secid} 失败: {str(e)}"
        }, ensure_ascii=False), flush=True)
        return None

    if not data.get("data"):
        return None

    item = data["data"]
    price = float(item.get("f43", 0)) / 100
    prev_close = float(item.get("f60", 0)) / 100
    change = price - prev_close
    change_percent = (change / prev_close * 100) if prev_close > 0 else 0

    return {
        "symbol": secid_to_symbol(secid),
        "name": item.get("f58", ""),
        "price": round(price, 2),
        "change": round(change, 2),
        "changePercent": round(change_percent / 100, 4),
        "volume": int(float(item.get("f47", 0))) * 100,
        "amount": round(float(item.get("f48", 0)), 2),
        "high": round(float(item.get("f44", 0)) / 100, 2),
        "low": round(float(item.get("f45", 0)) / 100, 2),
        "open": round(float(item.get("f46", 0)) / 100, 2),
        "prevClose": round(prev_close, 2),
        "turnoverRate": round(float(item.get("f171", 0)) / 100, 4),
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S")
    }


def fetch_realtime(symbols: list[str], cache_file: str | None = None) -> list[dict]:
    """获取实时行情，主用腾讯，备选东方财富，支持缓存。"""
    # 读取已有缓存
    cached: dict[str, dict] = {}
    if cache_file and os.path.exists(cache_file):
        try:
            cache_age = time.time() - os.path.getmtime(cache_file)
            if cache_age < CACHE_TTL:
                with open(cache_file, "r", encoding="utf-8") as f:
                    cached_list = json.load(f)
                    if isinstance(cached_list, list):
                        cached = {q["symbol"]: q for q in cached_list if "symbol" in q}
        except Exception:
            pass

    # 筛出需要请求的股票
    to_fetch = [s for s in symbols if s not in cached]

    # 使用缓存数据
    quotes = [cached[s] for s in symbols if s in cached]

    if to_fetch:
        # 进度
        progress = {
            "type": "progress",
            "current": len(quotes),
            "total": len(symbols),
            "message": f"从腾讯接口获取 {len(to_fetch)} 只股票行情..."
        }
        print(json.dumps(progress, ensure_ascii=False), flush=True)

        # 主方案：腾讯批量接口
        new_quotes = fetch_tencent_batch(to_fetch)
        fetched_symbols = {q["symbol"] for q in new_quotes}

        # 对腾讯接口未获取到的股票，尝试东方财富
        missing = [s for s in to_fetch if s not in fetched_symbols]
        if missing:
            progress2 = {
                "type": "progress",
                "current": len(quotes) + len(new_quotes),
                "total": len(symbols),
                "message": f"从东方财富接口补充 {len(missing)} 只..."
            }
            print(json.dumps(progress2, ensure_ascii=False), flush=True)

            for s in missing:
                secid = symbol_to_secid(s)
                q = fetch_eastmoney_single(secid)
                if q:
                    new_quotes.append(q)
                time.sleep(REQUEST_INTERVAL)

        quotes.extend(new_quotes)

    # 按 symbols 原始顺序排列
    quote_map = {q["symbol"]: q for q in quotes}
    return [quote_map[s] for s in symbols if s in quote_map]


def main():
    parser = argparse.ArgumentParser(description="获取实时行情数据")
    parser.add_argument(
        "--output", required=True,
        help="输出文件路径 (JSON)"
    )
    parser.add_argument(
        "--symbols", default=None,
        help="股票代码，逗号分隔（Tushare格式），如：000001.SZ,600000.SH"
    )
    args = parser.parse_args()

    # 默认股票列表
    default_symbols = [
        "000001.SZ", "000002.SZ", "000333.SZ", "000651.SZ", "000858.SZ",
        "600000.SH", "600036.SH", "600519.SH", "600887.SH", "601318.SH",
    ]

    symbols = default_symbols
    if args.symbols:
        symbols = [s.strip() for s in args.symbols.split(",") if s.strip()]

    # 获取实时数据
    quotes = fetch_realtime(symbols, cache_file=args.output)

    # 确保输出目录存在
    output_dir = os.path.dirname(args.output)
    if output_dir:
        os.makedirs(output_dir, exist_ok=True)

    # 保存到文件
    with open(args.output, "w", encoding="utf-8") as f:
        json.dump(quotes, f, ensure_ascii=False, indent=2)

    # 输出结果
    result = {
        "type": "result",
        "data": {
            "count": len(quotes),
            "source": "tencent+eastmoney",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S")
        }
    }
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
