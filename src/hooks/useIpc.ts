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

/** 模块级缓存：避免页面重复挂载时反复全量扫描 5000+ 股票 */
const dataCache: {
  overview: DataOverview | null
  stocks: StockOverview[] | null
  ts: number
} = { overview: null, stocks: null, ts: 0 }
const DATA_CACHE_TTL_MS = 5 * 60 * 1000 // 5 分钟内复用缓存

function isDataCacheFresh(): boolean {
  return Date.now() - dataCache.ts < DATA_CACHE_TTL_MS
}

function invalidateDataCache(): void {
  dataCache.overview = null
  dataCache.stocks = null
  dataCache.ts = 0
}

/** 数据相关 Hook */
export function useData() {
  // 初始化时若有缓存则直接展示，避免空白闪烁
  const [overview, setOverview] = useState<DataOverview | null>(
    dataCache.overview && isDataCacheFresh() ? dataCache.overview : null
  )
  const [stocks, setStocks] = useState<StockOverview[]>(
    dataCache.stocks && isDataCacheFresh() ? dataCache.stocks : []
  )
  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState<ProgressInfo | null>(null)
  const [maintenanceConfig, setMaintenanceConfig] = useState<DataMaintenanceConfig | null>(null)
  /** 手动下载任务正在进行中（Python 链尚未完成） */
  const [downloadActive, setDownloadActive] = useState(false)

  const fetchOverview = useCallback(async (force = false) => {
    if (!force && dataCache.overview && isDataCacheFresh()) {
      setOverview(dataCache.overview)
      return
    }
    // 已有缓存数据就保持显示，仅静默刷新；首次加载才显示 loading
    if (!dataCache.overview) setLoading(true)
    try {
      const result = await getApi().dataGetOverview()
      dataCache.overview = result
      dataCache.ts = Date.now()
      setOverview(result)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchStocks = useCallback(async (force = false) => {
    if (!force && dataCache.stocks && isDataCacheFresh()) {
      setStocks(dataCache.stocks)
      return
    }
    if (!dataCache.stocks) setLoading(true)
    try {
      const result = await getApi().dataGetStocks()
      dataCache.stocks = result
      dataCache.ts = Date.now()
      setStocks(result)
    } finally {
      setLoading(false)
    }
  }, [])

  /** 刷新所有已有数据到今天 */
  const refresh = useCallback(async () => {
    await getApi().dataRefresh()
    invalidateDataCache()
  }, [])

  /** 仅刷新股票列表（securities.json），不下载行情数据 */
  const refreshSecurities = useCallback(async () => {
    invalidateDataCache()
    return getApi().dataRefreshSecurities()
  }, [])

  const checkIntegrity = useCallback(async () => {
    return getApi().dataCheckIntegrity()
  }, [])

  const getStockDetail = useCallback(async (symbol: string) => {
    return getApi().dataGetStockDetail(symbol)
  }, [])

  /** 按需加载日线K线数据 */
  const getDailyData = useCallback(async (symbol: string, options?: { offset?: number; limit?: number; startDate?: string; endDate?: string }) => {
    return getApi().dataGetDailyData(symbol, options)
  }, [])

  /** 更新历史数据（增量补齐 / 重新下载） */
  const updateHistory = useCallback(async (options?: { forceRedownload?: boolean }) => {
    invalidateDataCache()
    setDownloadActive(true)
    return getApi().dataUpdateHistory(options)
  }, [])

  /** 指定日期范围下载 */
  const downloadRange = useCallback(async (startDate: string, endDate: string) => {
    invalidateDataCache()
    setDownloadActive(true)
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
    invalidateDataCache()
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
      // 维护完成后失效缓存并刷新数据
      invalidateDataCache()
      fetchOverview(true)
      fetchStocks(true)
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

  // 监听手动下载完成事件（success 或 error 均结束 downloadActive）
  useEffect(() => {
    const api = getApi() as unknown as {
      onDataDownloadCompleted: (cb: (d: { success: boolean; error?: string }) => void) => () => void
    }
    if (!api.onDataDownloadCompleted) return
    const cleanup = api.onDataDownloadCompleted((result) => {
      setDownloadActive(false)
      setProgress(null)
      if (result.success) {
        // 下载完成后自动刷新概况和股票列表
        invalidateDataCache()
        fetchOverview(true)
        fetchStocks(true)
      }
    })
    return cleanup
  }, [fetchOverview, fetchStocks])

  return {
    overview,
    stocks,
    loading,
    progress,
    downloadActive,
    maintenanceConfig,
    fetchOverview,
    fetchStocks,
    refresh,
    refreshSecurities,
    checkIntegrity,
    getStockDetail,
    getDailyData,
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

  const remove = useCallback(async (id: string) => {
    return getApi().strategyDelete(id)
  }, [])

  const openFolder = useCallback(async (id: string) => {
    return getApi().strategyOpenFolder(id)
  }, [])

  const getSourcePath = useCallback(async (id: string) => {
    return getApi().strategyGetSourcePath(id)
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
    remove,
    openFolder,
    getSourcePath,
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

/** 回测历史记录项 */
export interface BacktestHistoryItem {
  id: string
  strategyId: string
  strategyName: string
  params: { startDate: string; endDate: string; initialCash: number; benchmark: string }
  summary: { totalReturn: number; annualizedReturn: number; maxDrawdown: number; sharpeRatio: number; totalTrades: number; alpha: number }
  timestamp: string
}

/** 模块级状态：保证回测在页面切换时不丢失 */
const _bt: {
  running: boolean
  progress: { current: number; total: number; message: string } | null
  result: BacktestResult | null
  logs: string[]
} = { running: false, progress: null, result: null, logs: [] }

/** 回测 Hook */
export function useBacktest() {
  const [result, setResult] = useState<BacktestResult | null>(_bt.result)
  const [running, setRunning] = useState(_bt.running)
  const [history, setHistory] = useState<BacktestHistoryItem[]>([])
  const [progress, setProgress] = useState<{ current: number; total: number; message: string } | null>(_bt.progress)
  const [logs, setLogs] = useState<string[]>(_bt.logs)

  // 同步本地 state 到模块级缓存，供下次挂载时恢复
  useEffect(() => { _bt.running = running }, [running])
  useEffect(() => { _bt.progress = progress }, [progress])
  useEffect(() => { _bt.result = result }, [result])
  useEffect(() => { _bt.logs = logs }, [logs])

  // 监听回测进度
  useEffect(() => {
    const api = getApi() as unknown as {
      onBacktestProgress: (cb: (p: { current: number; total: number; message: string }) => void) => () => void
      onBacktestLog: (cb: (line: string) => void) => () => void
    }
    const cleanups: Array<() => void> = []
    if (api.onBacktestProgress) {
      cleanups.push(api.onBacktestProgress((p) => {
        _bt.progress = p
        setProgress(p)
      }))
    }
    if (api.onBacktestLog) {
      cleanups.push(api.onBacktestLog((line) => setLogs(prev => {
        const next = [...prev.slice(-499), line]
        _bt.logs = next
        return next
      })))
    }
    return () => cleanups.forEach(c => c())
  }, [])

  const run = useCallback(async (params: BacktestParams) => {
    _bt.running = true
    _bt.progress = null
    _bt.result = null
    _bt.logs = []
    setRunning(true)
    setProgress(null)
    setResult(null)
    setLogs([])
    try {
      const res = await getApi().backtestRun(params)
      _bt.result = res
      setResult(res)
      const list = await (getApi() as unknown as { backtestHistoryList: () => Promise<BacktestHistoryItem[]> }).backtestHistoryList()
      setHistory(list)
    } finally {
      _bt.running = false
      _bt.progress = null
      setRunning(false)
      setProgress(null)
    }
  }, [])

  const fetchHistory = useCallback(async () => {
    const list = await (getApi() as unknown as { backtestHistoryList: () => Promise<BacktestHistoryItem[]> }).backtestHistoryList()
    setHistory(list)
  }, [])

  const loadHistoryResult = useCallback(async (historyId: string) => {
    const res = await (getApi() as unknown as { backtestHistoryGet: (id: string) => Promise<BacktestResult & { logs?: string[] } | null> }).backtestHistoryGet(historyId)
    if (res) {
      // 恢复日志
      if (res.logs && Array.isArray(res.logs)) {
        setLogs(res.logs)
      }
      setResult(res)
    }
  }, [])

  const deleteHistory = useCallback(async (historyId: string) => {
    await (getApi() as unknown as { backtestHistoryDelete: (id: string) => Promise<boolean> }).backtestHistoryDelete(historyId)
    setHistory(prev => prev.filter(h => h.id !== historyId))
  }, [])

  return { result, running, progress, logs, history, run, fetchHistory, loadHistoryResult, deleteHistory }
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
