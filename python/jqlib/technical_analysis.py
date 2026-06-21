"""jqlib.technical_analysis 兼容模块

聚宽策略常用 `from jqlib.technical_analysis import *`
提供常见技术指标函数的 stub 实现。
"""

import numpy as np
import pandas as pd


def MA(security_list, check_date, timeperiod=5, unit='1d'):
    """移动平均线 — stub，返回空 dict。"""
    return {}


def EMA(security_list, check_date, timeperiod=5, unit='1d'):
    """指数移动平均线 — stub。"""
    return {}


def MACD(security_list, check_date, SHORT=12, LONG=26, MID=9, unit='1d'):
    """MACD — stub。"""
    return {}


def KDJ(security_list, check_date, N=9, M1=3, M2=3, unit='1d'):
    """KDJ — stub。"""
    return {}


def RSI(security_list, check_date, N1=6, unit='1d'):
    """RSI — stub。"""
    return {}


def BOLL(security_list, check_date, timeperiod=20, nbdevup=2, nbdevdn=2, unit='1d'):
    """布林带 — stub。"""
    return {}


def ATR(security_list, check_date, timeperiod=14, unit='1d'):
    """ATR — stub。"""
    return {}


def CCI(security_list, check_date, timeperiod=14, unit='1d'):
    """CCI — stub。"""
    return {}


def WILLR(security_list, check_date, timeperiod=14, unit='1d'):
    """威廉指标 — stub。"""
    return {}


def OBV(security_list, check_date, timeperiod=14, unit='1d'):
    """OBV — stub。"""
    return {}
