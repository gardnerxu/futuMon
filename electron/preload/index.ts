import { contextBridge, ipcRenderer } from 'electron'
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
} from '../../src/types'

/** 通过 contextBridge 暴露给渲染进程的 API */
const api = {
  // 数据相关
  dataGetOverview: (): Promise<DataOverview> =>
    ipcRenderer.invoke('data:get-overview'),

  dataGetStocks: (): Promise<StockOverview[]> =>
    ipcRenderer.invoke('data:get-stocks'),

  dataRefresh: (): Promise<void> =>
    ipcRenderer.invoke('data:refresh'),

  dataCheckIntegrity: (): Promise<{ missing: Record<string, string[]> }> =>
    ipcRenderer.invoke('data:check-integrity'),

  dataUpdateHistory: (): Promise<ProgressInfo> =>
    ipcRenderer.invoke('data:update-history'),

  /** 指定日期范围下载历史数据 */
  dataDownloadRange: (startDate: string, endDate: string): Promise<ProgressInfo> =>
    ipcRenderer.invoke('data:download-range', startDate, endDate),

  /** 获取数据维护调度配置 */
  dataMaintenanceConfigGet: (): Promise<DataMaintenanceConfig> =>
    ipcRenderer.invoke('data:maintenance-config:get'),

  /** 设置数据维护调度配置 */
  dataMaintenanceConfigSet: (config: DataMaintenanceConfig): Promise<void> =>
    ipcRenderer.invoke('data:maintenance-config:set', config),

  /** 手动触发一次数据维护 */
  dataMaintenanceTrigger: (): Promise<void> =>
    ipcRenderer.invoke('data:maintenance:trigger'),

  // 策略相关
  strategyList: (): Promise<Strategy[]> =>
    ipcRenderer.invoke('strategy:list'),

  strategyGet: (id: string): Promise<Strategy> =>
    ipcRenderer.invoke('strategy:get', id),

  strategyCreate: (name: string, folder: string): Promise<Strategy> =>
    ipcRenderer.invoke('strategy:create', name, folder),

  strategyToggle: (id: string, enabled: boolean): Promise<void> =>
    ipcRenderer.invoke('strategy:toggle', id, enabled),

  strategyGetSignals: (id: string, limit?: number): Promise<Signal[]> =>
    ipcRenderer.invoke('strategy:get-signals', id, limit),

  strategyGetLog: (id: string): Promise<string> =>
    ipcRenderer.invoke('strategy:get-log', id),

  // 调度器
  schedulerStart: (): Promise<void> =>
    ipcRenderer.invoke('scheduler:start'),

  schedulerStop: (): Promise<void> =>
    ipcRenderer.invoke('scheduler:stop'),

  schedulerStatus: (): Promise<{ running: boolean; nextRun: string }> =>
    ipcRenderer.invoke('scheduler:status'),

  // 实时行情
  realtimeGet: (symbols: string[]): Promise<RealtimeQuote[]> =>
    ipcRenderer.invoke('realtime:get', symbols),

  realtimeRefresh: (): Promise<void> =>
    ipcRenderer.invoke('realtime:refresh'),

  // 账户
  accountGetPositions: (): Promise<Position[]> =>
    ipcRenderer.invoke('account:get-positions'),

  accountGetBalance: (): Promise<Balance> =>
    ipcRenderer.invoke('account:get-balance'),

  accountUpdatePosition: (position: Position): Promise<void> =>
    ipcRenderer.invoke('account:update-position', position),

  accountUpdateBalance: (balance: Balance): Promise<void> =>
    ipcRenderer.invoke('account:update-balance', balance),

  // 配置
  configGet: (): Promise<AppConfig> =>
    ipcRenderer.invoke('config:get'),

  configSet: (config: Partial<AppConfig>): Promise<void> =>
    ipcRenderer.invoke('config:set', config),

  // 回测
  backtestRun: (params: BacktestParams): Promise<BacktestResult> =>
    ipcRenderer.invoke('backtest:run', params),

  // 事件监听（主进程 → 渲染进程）
  onDataRefreshProgress: (callback: (progress: ProgressInfo) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ProgressInfo) => callback(data)
    ipcRenderer.on('data:refresh-progress', handler)
    return () => ipcRenderer.removeListener('data:refresh-progress', handler)
  },

  onStrategySignal: (callback: (signal: Signal) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: Signal) => callback(data)
    ipcRenderer.on('strategy:signal', handler)
    return () => ipcRenderer.removeListener('strategy:signal', handler)
  },

  onSchedulerTick: (callback: (timestamp: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: string) => callback(data)
    ipcRenderer.on('scheduler:tick', handler)
    return () => ipcRenderer.removeListener('scheduler:tick', handler)
  },

  onRealtimeUpdate: (callback: (quotes: RealtimeQuote[]) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: RealtimeQuote[]) => callback(data)
    ipcRenderer.on('realtime:update', handler)
    return () => ipcRenderer.removeListener('realtime:update', handler)
  },

  onPythonLog: (callback: (log: { source: string; message: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { source: string; message: string }) => callback(data)
    ipcRenderer.on('python:log', handler)
    return () => ipcRenderer.removeListener('python:log', handler)
  },

  /** 数据维护任务开始事件 */
  onDataMaintenanceStarted: (callback: (data: { time: string; type: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; type: string }) => callback(data)
    ipcRenderer.on('data:maintenance-started', handler)
    return () => ipcRenderer.removeListener('data:maintenance-started', handler)
  },

  /** 数据维护任务完成事件 */
  onDataMaintenanceCompleted: (callback: (data: { time: string; type: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; type: string }) => callback(data)
    ipcRenderer.on('data:maintenance-completed', handler)
    return () => ipcRenderer.removeListener('data:maintenance-completed', handler)
  },

  /** 数据维护任务错误事件 */
  onDataMaintenanceError: (callback: (data: { time: string; error: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, data: { time: string; error: string }) => callback(data)
    ipcRenderer.on('data:maintenance-error', handler)
    return () => ipcRenderer.removeListener('data:maintenance-error', handler)
  }
}

export type ElectronAPI = typeof api

contextBridge.exposeInMainWorld('api', api)
