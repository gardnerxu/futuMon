import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DataOverview,
  StockOverview,
  Strategy,
  Signal,
  RealtimeQuote,
  Position,
  Balance,
  AppConfig,
  BacktestParams,
  BacktestResult,
  ProgressInfo,
  DataMaintenanceConfig
} from '../types'

/** 获取渲染进程 API（类型安全） */
function getApi(): Window['api'] {
  return window.api
}

/** 通用 IPC invoke Hook */
function useIpcInvoke<TArgs extends unknown[], TResult>(
  channel: string
): (...args: TArgs) => Promise<TResult> {
  return useCallback(
    (...args: TArgs) => getApi()[channel](...args) as Promise<TResult>,
    [channel]
  )
}

/** 数据相关 Hook */
export function useData() {
  const [overview, setOverview] = useState<DataOverview | null>(null)
  const [stocks, setStocks] = useState<StockOverview[]>([])
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<ProgressInfo | null>(null)
  const [maintenanceConfig, setMaintenanceConfig] = useState<DataMaintenanceConfig | null>(null)

  const fetchOverview = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().dataGetOverview()
      setOverview(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchStocks = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().dataGetStocks()
      setStocks(result)
    } finally {
      setLoading(false)
    }
  }, [])

  /** 刷新所有已有数据到今天 */
  const refresh = useCallback(async () => {
    await getApi().dataRefresh()
  }, [])

  const checkIntegrity = useCallback(async () => {
    return getApi().dataCheckIntegrity()
  }, [])

  /** 更新历史数据（补充到今天） */
  const updateHistory = useCallback(async () => {
    return getApi().dataUpdateHistory()
  }, [])

  /** 指定日期范围下载 */
  const downloadRange = useCallback(async (startDate: string, endDate: string) => {
    return getApi().dataDownloadRange(startDate, endDate)
  }, [])

  /** 获取数据维护配置 */
  const getMaintenanceConfig = useCallback(async () => {
    const config = await getApi().dataMaintenanceConfigGet()
    setMaintenanceConfig(config)
    return config
  }, [])

  /** 设置数据维护配置 */
  const setMaintenanceConfigAction = useCallback(async (config: DataMaintenanceConfig) => {
    await getApi().dataMaintenanceConfigSet(config)
    setMaintenanceConfig(config)
  }, [])

  /** 手动触发一次数据维护 */
  const triggerMaintenance = useCallback(async () => {
    await getApi().dataMaintenanceTrigger()
  }, [])

  // 监听刷新进度
  useEffect(() => {
    const cleanup = getApi().onDataRefreshProgress((p) => {
      setProgress(p)
    })
    return cleanup
  }, [])

  // 监听数据维护事件
  useEffect(() => {
    const cleanupStarted = getApi().onDataMaintenanceStarted(() => {
      setLoading(true)
    })
    const cleanupCompleted = getApi().onDataMaintenanceCompleted(() => {
      setLoading(false)
      // 维护完成后刷新数据
      fetchOverview()
      fetchStocks()
    })
    const cleanupError = getApi().onDataMaintenanceError(() => {
      setLoading(false)
    })
    return () => {
      cleanupStarted()
      cleanupCompleted()
      cleanupError()
    }
  }, [fetchOverview, fetchStocks])

  return {
    overview,
    stocks,
    loading,
    progress,
    maintenanceConfig,
    fetchOverview,
    fetchStocks,
    refresh,
    checkIntegrity,
    updateHistory,
    downloadRange,
    getMaintenanceConfig,
    setMaintenanceConfig: setMaintenanceConfigAction,
    triggerMaintenance
  }
}

/** 策略相关 Hook */
export function useStrategy() {
  const [strategies, setStrategies] = useState<Strategy[]>([])
  const [currentStrategy, setCurrentStrategy] = useState<Strategy | null>(null)
  const [signals, setSignals] = useState<Signal[]>([])
  const [log, setLog] = useState<string>('')
  const [loading, setLoading] = useState(false)

  const fetchList = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().strategyList()
      setStrategies(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchDetail = useCallback(async (id: string) => {
    setLoading(true)
    try {
      const result = await getApi().strategyGet(id)
      setCurrentStrategy(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const create = useCallback(async (name: string, folder: string) => {
    const result = await getApi().strategyCreate(name, folder)
    return result
  }, [])

  const toggle = useCallback(async (id: string, enabled: boolean) => {
    await getApi().strategyToggle(id, enabled)
  }, [])

  const fetchSignals = useCallback(async (id: string, limit?: number) => {
    const result = await getApi().strategyGetSignals(id, limit)
    setSignals(result)
  }, [])

  const fetchLog = useCallback(async (id: string) => {
    const result = await getApi().strategyGetLog(id)
    setLog(result)
  }, [])

  // 监听策略信号事件
  useEffect(() => {
    const cleanup = getApi().onStrategySignal((signal) => {
      setSignals((prev) => [signal, ...prev])
    })
    return cleanup
  }, [])

  return {
    strategies,
    currentStrategy,
    signals,
    log,
    loading,
    fetchList,
    fetchDetail,
    create,
    toggle,
    fetchSignals,
    fetchLog
  }
}

/** 调度器 Hook */
export function useScheduler() {
  const [status, setStatus] = useState<{ running: boolean; nextRun: string }>({
    running: false,
    nextRun: ''
  })

  const start = useCallback(async () => {
    await getApi().schedulerStart()
    setStatus({ running: true, nextRun: '' })
  }, [])

  const stop = useCallback(async () => {
    await getApi().schedulerStop()
    setStatus({ running: false, nextRun: '' })
  }, [])

  const fetchStatus = useCallback(async () => {
    const result = await getApi().schedulerStatus()
    setStatus(result)
  }, [])

  // 监听调度器 tick
  useEffect(() => {
    const cleanup = getApi().onSchedulerTick(() => {
      fetchStatus()
    })
    return cleanup
  }, [fetchStatus])

  return { status, start, stop, fetchStatus }
}

/** 实时行情 Hook */
export function useRealtime() {
  const [quotes, setQuotes] = useState<RealtimeQuote[]>([])
  const [loading, setLoading] = useState(false)

  const fetchQuotes = useCallback(async (symbols: string[]) => {
    setLoading(true)
    try {
      const result = await getApi().realtimeGet(symbols)
      setQuotes(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const refresh = useCallback(async () => {
    await getApi().realtimeRefresh()
  }, [])

  // 监听实时更新
  useEffect(() => {
    const cleanup = getApi().onRealtimeUpdate((updatedQuotes) => {
      setQuotes(updatedQuotes)
    })
    return cleanup
  }, [])

  return { quotes, loading, fetchQuotes, refresh }
}

/** 账户 Hook */
export function useAccount() {
  const [positions, setPositions] = useState<Position[]>([])
  const [balance, setBalance] = useState<Balance | null>(null)
  const [loading, setLoading] = useState(false)

  const fetchPositions = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().accountGetPositions()
      setPositions(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchBalance = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().accountGetBalance()
      setBalance(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const updatePosition = useCallback(async (position: Position) => {
    await getApi().accountUpdatePosition(position)
  }, [])

  const updateBalance = useCallback(async (bal: Balance) => {
    await getApi().accountUpdateBalance(bal)
  }, [])

  return {
    positions,
    balance,
    loading,
    fetchPositions,
    fetchBalance,
    updatePosition,
    updateBalance
  }
}

/** 配置 Hook */
export function useConfig() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [loading, setLoading] = useState(false)

  const fetchConfig = useCallback(async () => {
    setLoading(true)
    try {
      const result = await getApi().configGet()
      setConfig(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const saveConfig = useCallback(async (partial: Partial<AppConfig>) => {
    await getApi().configSet(partial)
    setConfig((prev) => (prev ? { ...prev, ...partial } : null))
  }, [])

  return { config, loading, fetchConfig, saveConfig }
}

/** 回测 Hook */
export function useBacktest() {
  const [result, setResult] = useState<BacktestResult | null>(null)
  const [running, setRunning] = useState(false)

  const run = useCallback(async (params: BacktestParams) => {
    setRunning(true)
    try {
      const res = await getApi().backtestRun(params)
      setResult(res)
    } finally {
      setRunning(false)
    }
  }, [])

  return { result, running, run }
}

/** Python 日志 Hook */
export function usePythonLog() {
  const [logs, setLogs] = useState<{ source: string; message: string }[]>([])

  useEffect(() => {
    const cleanup = getApi().onPythonLog((log) => {
      setLogs((prev) => [...prev.slice(-199), log])
    })
    return cleanup
  }, [])

  return { logs }
}
