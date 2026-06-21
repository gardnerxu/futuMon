/* ===== FutureMon 类型定义 ===== */

/** 股票数据概况 */
export interface StockOverview {
  symbol: string
  name: string
  startDate: string
  endDate: string
  totalRows: number
  missingDates: string[]
  /** 缺失交易日数量（列表查询使用估算值，避免逐日扫描；详情接口提供精确日期） */
  missingCount?: number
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
  /** 是否每周刷新交易日历（确保日历覆盖到今天 +90 天，含已公告节假日） */
  weeklyCalendarRefresh: boolean
}

/** 周五实时高频采集配置 */
export interface FridayRealtimeConfig {
  /** 是否启用周五实时采集 */
  enabled: boolean
  /** 开始时间，格式 "HH:mm"，如 "14:00" */
  startTime: string
  /** 采集间隔（分钟） */
  interval: number
}

/** 信号通知配置 */
export interface NotificationConfig {
  /** 是否启用信号通知 */
  enabled: boolean
  /** 通知类型：webhook / bark / serverchan */
  type: 'webhook' | 'bark' | 'serverchan'
  /** Webhook URL（所有类型通用） */
  url: string
  /** Bark 设备 Key（bark 类型专用） */
  barkKey: string
  /** Server酱 SendKey（serverchan 类型专用） */
  serverChanKey: string
}

/** 应用配置 */
export interface AppConfig {
  tushareToken: string
  dataPath: string
  pythonPath: string
  schedulerInterval: number
  realtimeSource: string
  /** 日志目录路径 */
  logDir: string
  /** 数据起始日期（格式 YYYY-MM-DD），下载数据时使用 */
  dataStartDate: string
  /** 数据维护调度配置 */
  dataMaintenance: DataMaintenanceConfig
  /** 周五实时高频采集配置 */
  fridayRealtime: FridayRealtimeConfig
  /** 信号通知配置 */
  notification: NotificationConfig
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
  startDate: string
  endDate: string
  initialCash: number
  /** 基准指数，如 "000300.XSHG" */
  benchmark: string
  /** 滑点模型：fixed / price_related */
  slippageType: 'fixed' | 'price_related'
  /** 固定滑点金额（元/股） */
  slippageFixed: number
  /** 百分比滑点 */
  slippagePercent: number
  /** 买入佣金率 */
  openCommission: number
  /** 卖出佣金率 */
  closeCommission: number
  /** 卖出印花税率 */
  closeTax: number
  /** 最低佣金（元） */
  minCommission: number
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
  /** 基准收益率 */
  benchmarkReturn?: number
  /** 超额收益 (alpha) */
  alpha?: number
  /** 基准曲线 */
  benchmarkCurve?: { date: string; equity: number }[]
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
