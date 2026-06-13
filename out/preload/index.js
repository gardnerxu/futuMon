"use strict";
const electron = require("electron");
const api = {
  // 数据相关
  dataGetOverview: () => electron.ipcRenderer.invoke("data:get-overview"),
  dataGetStocks: () => electron.ipcRenderer.invoke("data:get-stocks"),
  dataRefresh: () => electron.ipcRenderer.invoke("data:refresh"),
  dataCheckIntegrity: () => electron.ipcRenderer.invoke("data:check-integrity"),
  dataUpdateHistory: () => electron.ipcRenderer.invoke("data:update-history"),
  /** 指定日期范围下载历史数据 */
  dataDownloadRange: (startDate, endDate) => electron.ipcRenderer.invoke("data:download-range", startDate, endDate),
  /** 获取数据维护调度配置 */
  dataMaintenanceConfigGet: () => electron.ipcRenderer.invoke("data:maintenance-config:get"),
  /** 设置数据维护调度配置 */
  dataMaintenanceConfigSet: (config) => electron.ipcRenderer.invoke("data:maintenance-config:set", config),
  /** 手动触发一次数据维护 */
  dataMaintenanceTrigger: () => electron.ipcRenderer.invoke("data:maintenance:trigger"),
  // 策略相关
  strategyList: () => electron.ipcRenderer.invoke("strategy:list"),
  strategyGet: (id) => electron.ipcRenderer.invoke("strategy:get", id),
  strategyCreate: (name, folder) => electron.ipcRenderer.invoke("strategy:create", name, folder),
  strategyToggle: (id, enabled) => electron.ipcRenderer.invoke("strategy:toggle", id, enabled),
  strategyGetSignals: (id, limit) => electron.ipcRenderer.invoke("strategy:get-signals", id, limit),
  strategyGetLog: (id) => electron.ipcRenderer.invoke("strategy:get-log", id),
  // 调度器
  schedulerStart: () => electron.ipcRenderer.invoke("scheduler:start"),
  schedulerStop: () => electron.ipcRenderer.invoke("scheduler:stop"),
  schedulerStatus: () => electron.ipcRenderer.invoke("scheduler:status"),
  // 实时行情
  realtimeGet: (symbols) => electron.ipcRenderer.invoke("realtime:get", symbols),
  realtimeRefresh: () => electron.ipcRenderer.invoke("realtime:refresh"),
  // 账户
  accountGetPositions: () => electron.ipcRenderer.invoke("account:get-positions"),
  accountGetBalance: () => electron.ipcRenderer.invoke("account:get-balance"),
  accountUpdatePosition: (position) => electron.ipcRenderer.invoke("account:update-position", position),
  accountUpdateBalance: (balance) => electron.ipcRenderer.invoke("account:update-balance", balance),
  // 配置
  configGet: () => electron.ipcRenderer.invoke("config:get"),
  configSet: (config) => electron.ipcRenderer.invoke("config:set", config),
  // 回测
  backtestRun: (params) => electron.ipcRenderer.invoke("backtest:run", params),
  // 事件监听（主进程 → 渲染进程）
  onDataRefreshProgress: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("data:refresh-progress", handler);
    return () => electron.ipcRenderer.removeListener("data:refresh-progress", handler);
  },
  onStrategySignal: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("strategy:signal", handler);
    return () => electron.ipcRenderer.removeListener("strategy:signal", handler);
  },
  onSchedulerTick: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("scheduler:tick", handler);
    return () => electron.ipcRenderer.removeListener("scheduler:tick", handler);
  },
  onRealtimeUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("realtime:update", handler);
    return () => electron.ipcRenderer.removeListener("realtime:update", handler);
  },
  onPythonLog: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("python:log", handler);
    return () => electron.ipcRenderer.removeListener("python:log", handler);
  },
  /** 数据维护任务开始事件 */
  onDataMaintenanceStarted: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("data:maintenance-started", handler);
    return () => electron.ipcRenderer.removeListener("data:maintenance-started", handler);
  },
  /** 数据维护任务完成事件 */
  onDataMaintenanceCompleted: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("data:maintenance-completed", handler);
    return () => electron.ipcRenderer.removeListener("data:maintenance-completed", handler);
  },
  /** 数据维护任务错误事件 */
  onDataMaintenanceError: (callback) => {
    const handler = (_event, data) => callback(data);
    electron.ipcRenderer.on("data:maintenance-error", handler);
    return () => electron.ipcRenderer.removeListener("data:maintenance-error", handler);
  }
};
electron.contextBridge.exposeInMainWorld("api", api);
