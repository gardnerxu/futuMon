/* ===== FutureMon 类型定义 ===== */

/** 股票数据概况 */
export interface StockOverview {
  symbol: string
  name: string
  startDate: string
  endDate: string
  totalRows: number
  missingDates: string[]
  lastUpdate: string
}

/** 数据概况汇总 */
export interface DataOverview {
  totalStocks: number
  dateRange: { start: string; end: string }
  missingStats: { symbol: string; count: number }[]
  updateFrequency: string
}

/** 策略信息 */
export interface Strategy {
  id: string
  name: string
  folder: string
  status: 'running' | 'paused' | 'stopped' | 'error'
  lastRun: string | null
  lastSignal: Signal | null
  config: StrategyConfig
}

/** 策略配置 */
export interface StrategyConfig {
  enabled: boolean
  symbols: string[]
  params: Record<string, unknown>
}

/** 买卖信号 */
export interface Signal {
  action: 'buy' | 'sell'
  symbol: string
  price: number
  quantity: number
  reason: string
  timestamp: string
  strategyId: string
}

/** 账户持仓 */
export interface Position {
  symbol: string
  name: string
  quantity: number
  avgCost: number
  currentPrice: number
  marketValue: number
  profitLoss: number
}

/** 账户余额 */
export interface Balance {
  totalAssets: number
  availableCash: number
  marketValue: number
  profitLoss: number
  lastUpdate: string
}

/** 实时行情 */
export interface RealtimeQuote {
  symbol: string
  name: string
  price: number
  change: number
  changePercent: number
  volume: number
  amount: number
  high: number
  low: number
  open: number
  prevClose: number
  timestamp: string
}

/** 数据维护调度配置 */
export interface DataMaintenanceConfig {
  /** 是否启用定时维护 */
  enabled: boolean
  /** 每日维护时间，格式 "HH:mm"，如 "18:00" */
  dailyTime: string
  /** 是否每周刷新基础数据 */
  weeklyBasicRefresh: boolean
  /** 是否每周刷新财务数据 */
  weeklyFinancialRefresh: boolean
}

/** 应用配置 */
export interface AppConfig {
  tushareToken: string
  dataPath: string
  pythonPath: string
  schedulerInterval: number
  realtimeSource: string
  /** 数据维护调度配置 */
  dataMaintenance: DataMaintenanceConfig
}

/** 进度信息 */
export interface ProgressInfo {
  current: number
  total: number
  message: string
}

/** 回测参数 */
export interface BacktestParams {
  strategyId: string
  symbols: string[]
  startDate: string
  endDate: string
  initialCash: number
  params: Record<string, unknown>
}

/** 回测结果 */
export interface BacktestResult {
  totalReturn: number
  annualizedReturn: number
  maxDrawdown: number
  sharpeRatio: number
  winRate: number
  totalTrades: number
  trades: BacktestTrade[]
  equityCurve: { date: string; equity: number }[]
}

/** 回测交易记录 */
export interface BacktestTrade {
  action: 'buy' | 'sell'
  symbol: string
  price: number
  quantity: number
  date: string
  reason: string
}

/** Python 子进程输出消息 */
export interface PythonMessage {
  type: 'progress' | 'result' | 'error' | 'log'
  level?: string
  current?: number
  total?: number
  message?: string
  timestamp?: string
  data?: unknown
}

/** 策略文件夹中的 config.json 结构 */
export interface StrategyMeta {
  id: string
  name: string
  description: string
  version: string
  symbols: string[]
  params: Record<string, { type: string; default: unknown; description: string }>
}

/** 全局 window 类型扩展 */
declare global {
  interface Window {
    api: import('../../electron/preload/index').ElectronAPI
  }
}

export {}
