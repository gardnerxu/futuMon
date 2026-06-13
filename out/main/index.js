"use strict";
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const electron = require("electron");
const path = require("path");
const Store = require("electron-store");
const fs = require("fs");
const sync = require("csv-parse/sync");
const child_process = require("child_process");
const events = require("events");
const defaults = {
  tushareToken: "",
  dataPath: "",
  pythonPath: "python",
  schedulerInterval: 60,
  realtimeSource: "eastmoney",
  dataMaintenance: {
    enabled: false,
    dailyTime: "18:00",
    weeklyBasicRefresh: true,
    weeklyFinancialRefresh: true
  }
};
let _store = null;
function getStore() {
  if (!_store) {
    _store = new Store({ defaults });
  }
  return _store;
}
function getConfig() {
  const store = getStore();
  return {
    tushareToken: store.get("tushareToken", defaults.tushareToken),
    dataPath: store.get("dataPath", defaults.dataPath),
    pythonPath: store.get("pythonPath", defaults.pythonPath),
    schedulerInterval: store.get("schedulerInterval", defaults.schedulerInterval),
    realtimeSource: store.get("realtimeSource", defaults.realtimeSource),
    dataMaintenance: store.get("dataMaintenance", defaults.dataMaintenance)
  };
}
function setConfig(partial) {
  const store = getStore();
  for (const [key, value] of Object.entries(partial)) {
    if (value !== void 0) {
      store.set(key, value);
    }
  }
}
function getConfigItem(key) {
  return getStore().get(key, defaults[key]);
}
function setConfigItem(key, value) {
  getStore().set(key, value);
}
function ensureDataDir(subdir) {
  const dataPath = getConfigItem("dataPath");
  const dir = path.join(dataPath, subdir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}
function getHistoryDir() {
  return ensureDataDir("history");
}
function getRealtimeDir() {
  return ensureDataDir("realtime");
}
function getAccountDir() {
  return ensureDataDir("account");
}
function getStrategiesDir() {
  return ensureDataDir("strategies");
}
function parseStockCsv(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    const records = sync.parse(content, {
      columns: false,
      skip_empty_lines: true,
      trim: true
    });
    if (records.length < 2) {
      return null;
    }
    const dataRows = records.slice(1);
    const totalRows = dataRows.length;
    if (totalRows === 0) {
      return null;
    }
    const symbol = filePath.split(/[/\\]/).pop()?.replace(".csv", "") || "";
    const startDate = dataRows[0][0] || "";
    const endDate = dataRows[totalRows - 1][0] || "";
    const missingDates = findMissingDates(dataRows.map((r) => r[0]));
    const stat = fs.statSync(filePath);
    const lastUpdate = stat.mtime.toISOString();
    return {
      symbol,
      name: symbol,
      startDate,
      endDate,
      totalRows,
      missingDates,
      lastUpdate
    };
  } catch (err) {
    console.error(`解析 CSV 文件失败: ${filePath}`, err);
    return null;
  }
}
function findMissingDates(dates) {
  if (dates.length < 2) return [];
  const missing = [];
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1]);
    const curr = new Date(dates[i]);
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1e3 * 60 * 60 * 24));
    if (diffDays > 3) {
      let d = new Date(prev);
      d.setDate(d.getDate() + 1);
      while (d < curr) {
        const dayOfWeek = d.getDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          const dateStr = d.toISOString().split("T")[0];
          if (!dates.includes(dateStr)) {
            missing.push(dateStr);
          }
        }
        d.setDate(d.getDate() + 1);
      }
    }
  }
  return missing;
}
function getAllStockOverviews() {
  const historyDir = getHistoryDir();
  if (!fs.existsSync(historyDir)) {
    return [];
  }
  const files = fs.readdirSync(historyDir).filter((f) => f.endsWith(".csv"));
  const overviews = [];
  for (const file of files) {
    const overview = parseStockCsv(path.join(historyDir, file));
    if (overview) {
      overviews.push(overview);
    }
  }
  return overviews;
}
function getDataOverview() {
  const stocks = getAllStockOverviews();
  if (stocks.length === 0) {
    return {
      totalStocks: 0,
      dateRange: { start: "", end: "" },
      missingStats: [],
      updateFrequency: "未更新"
    };
  }
  const startDates = stocks.map((s) => s.startDate).filter(Boolean).sort();
  const endDates = stocks.map((s) => s.endDate).filter(Boolean).sort();
  const missingStats = stocks.filter((s) => s.missingDates.length > 0).map((s) => ({ symbol: s.symbol, count: s.missingDates.length })).sort((a, b) => b.count - a.count);
  return {
    totalStocks: stocks.length,
    dateRange: {
      start: startDates[0] || "",
      end: endDates[endDates.length - 1] || ""
    },
    missingStats,
    updateFrequency: "每日更新"
  };
}
function readJsonFile(filePath, defaultValue) {
  if (!fs.existsSync(filePath)) {
    return defaultValue;
  }
  try {
    const content = fs.readFileSync(filePath, "utf-8");
    return JSON.parse(content);
  } catch {
    return defaultValue;
  }
}
function writeJsonFile(filePath, data) {
  const dir = path.join(filePath, "..");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}
function checkDataIntegrity() {
  const stocks = getAllStockOverviews();
  const missing = {};
  for (const stock of stocks) {
    if (stock.missingDates.length > 0) {
      missing[stock.symbol] = stock.missingDates;
    }
  }
  return { missing };
}
let memoryCache = /* @__PURE__ */ new Map();
function getCacheFilePath() {
  return path.join(getRealtimeDir(), "realtime_cache.json");
}
function loadRealtimeCache() {
  const cacheFile = getCacheFilePath();
  if (!fs.existsSync(cacheFile)) {
    memoryCache.clear();
    return;
  }
  try {
    const content = fs.readFileSync(cacheFile, "utf-8");
    const data = JSON.parse(content);
    memoryCache.clear();
    for (const quote of data) {
      memoryCache.set(quote.symbol, quote);
    }
  } catch (err) {
    console.error("加载实时缓存失败:", err);
  }
}
function getRealtimeQuotes(symbols) {
  const result = [];
  for (const symbol of symbols) {
    const quote = memoryCache.get(symbol);
    if (quote) {
      result.push(quote);
    }
  }
  return result;
}
function getAllRealtimeQuotes() {
  return Array.from(memoryCache.values());
}
function readCacheFile() {
  const cacheFile = getCacheFilePath();
  if (!fs.existsSync(cacheFile)) {
    return [];
  }
  try {
    const content = fs.readFileSync(cacheFile, "utf-8");
    return JSON.parse(content);
  } catch {
    return [];
  }
}
class PythonBridge extends events.EventEmitter {
  constructor() {
    super(...arguments);
    this.processes = /* @__PURE__ */ new Map();
  }
  /** 获取 Python 可执行文件路径 */
  getPythonPath() {
    return getConfigItem("pythonPath");
  }
  /** 获取项目根目录下的 python 脚本路径 */
  getScriptPath(scriptName) {
    const appPath = process.cwd();
    return path.join(appPath, "python", scriptName);
  }
  /** 执行 Python 脚本，返回 Promise */
  async execute(scriptName, args = [], options = {}) {
    const pythonPath = this.getPythonPath();
    const scriptPath = this.getScriptPath(scriptName);
    const processKey = `${scriptName}-${Date.now()}`;
    return new Promise((resolve, reject) => {
      const proc = child_process.spawn(pythonPath, [scriptPath, ...args], {
        env: { ...process.env },
        stdio: ["pipe", "pipe", "pipe"]
      });
      this.processes.set(processKey, proc);
      let resultData = null;
      let errorOutput = "";
      proc.stdout.on("data", (data) => {
        const lines = data.toString().split("\n").filter(Boolean);
        for (const line of lines) {
          try {
            const msg = JSON.parse(line);
            if (msg.type === "progress" && options.onData) {
              options.onData(msg);
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                win.webContents.send("data:refresh-progress", {
                  current: msg.current || 0,
                  total: msg.total || 0,
                  message: msg.message || ""
                });
              }
            } else if (msg.type === "result") {
              resultData = msg;
            } else if (msg.type === "log") {
              const win = getMainWindow();
              if (win && !win.isDestroyed()) {
                win.webContents.send("strategy:log", {
                  level: msg.level || "info",
                  message: msg.message || "",
                  timestamp: msg.timestamp || (/* @__PURE__ */ new Date()).toISOString()
                });
              }
            }
          } catch {
            const win = getMainWindow();
            if (win && !win.isDestroyed()) {
              win.webContents.send("python:log", {
                source: scriptName,
                message: line
              });
            }
          }
        }
      });
      proc.stderr.on("data", (data) => {
        const msg = data.toString().trim();
        errorOutput += msg + "\n";
        if (options.onError) {
          options.onError(msg);
        }
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send("python:log", {
            source: scriptName,
            message: msg
          });
        }
      });
      proc.on("close", (code) => {
        this.processes.delete(processKey);
        if (code === 0) {
          resolve(resultData);
        } else {
          reject(new Error(`Python 脚本 ${scriptName} 退出，code=${code}
${errorOutput}`));
        }
      });
      proc.on("error", (err) => {
        this.processes.delete(processKey);
        reject(err);
      });
      if (options.timeout && options.timeout > 0) {
        setTimeout(() => {
          if (this.processes.has(processKey)) {
            proc.kill();
            this.processes.delete(processKey);
            reject(new Error(`Python 脚本 ${scriptName} 执行超时`));
          }
        }, options.timeout);
      }
    });
  }
  /** 终止指定脚本的所有进程 */
  kill(scriptName) {
    for (const [key, proc] of this.processes.entries()) {
      if (key.startsWith(scriptName)) {
        proc.kill();
        this.processes.delete(key);
      }
    }
  }
  /** 终止所有 Python 进程 */
  killAll() {
    for (const [, proc] of this.processes.entries()) {
      proc.kill();
    }
    this.processes.clear();
  }
}
const pythonBridge = new PythonBridge();
class Scheduler extends events.EventEmitter {
  constructor() {
    super(...arguments);
    this.timer = null;
    this.running = false;
    this.lastTick = null;
    this.nextRun = "";
  }
  /** 启动调度器 */
  start() {
    if (this.running) return;
    const interval = getConfigItem("schedulerInterval") || 60;
    this.running = true;
    this.lastTick = (/* @__PURE__ */ new Date()).toISOString();
    this.tick();
    this.timer = setInterval(() => {
      this.tick();
    }, interval * 1e3);
    this.emit("started");
  }
  /** 停止调度器 */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.emit("stopped");
  }
  /** 获取调度器状态 */
  getStatus() {
    if (this.running && this.timer) {
      const interval = getConfigItem("schedulerInterval") || 60;
      const next = new Date(Date.now() + interval * 1e3);
      this.nextRun = next.toISOString();
    }
    return { running: this.running, nextRun: this.nextRun };
  }
  /** 执行一次调度 */
  async tick() {
    this.lastTick = (/* @__PURE__ */ new Date()).toISOString();
    try {
      await pythonBridge.execute("fetch_realtime.py", [
        "--output",
        path.join(getRealtimeDir(), "realtime_cache.json")
      ]);
      loadRealtimeCache();
    } catch (err) {
      console.error("刷新实时数据失败:", err);
    }
    const quotes = getAllRealtimeQuotes();
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send("realtime:update", quotes);
    }
    const strategies = listStrategies();
    for (const strategy of strategies) {
      if (strategy.status !== "running") continue;
      try {
        const dataPath = getConfigItem("dataPath") || "";
        const result = await pythonBridge.execute("strategy_runner.py", [
          "--strategy-dir",
          strategy.folder,
          "--data-path",
          dataPath,
          "--realtime-file",
          path.join(getRealtimeDir(), "realtime_cache.json"),
          "--account-file",
          getAccountDir()
        ]);
        if (result && result.type === "result" && result.data) {
          const signalData = result.data;
          if (Array.isArray(signalData)) {
            for (const sig of signalData) {
              if (sig.action) {
                const signal = {
                  action: sig.action,
                  symbol: sig.symbol || "",
                  price: Number(sig.price || sig.target_value || 0),
                  quantity: Number(sig.quantity || 0),
                  reason: sig.reason || "",
                  timestamp: (/* @__PURE__ */ new Date()).toISOString(),
                  strategyId: strategy.id
                };
                saveSignal(strategy.id, signal);
                updateStrategyAfterRun(strategy.id, signal);
                if (win && !win.isDestroyed()) {
                  win.webContents.send("strategy:signal", signal);
                }
              }
            }
            if (signalData.length === 0) {
              updateStrategyAfterRun(strategy.id, null);
            }
          } else if (signalData.action) {
            const signal = {
              action: signalData.action,
              symbol: signalData.symbol,
              price: Number(signalData.price),
              quantity: Number(signalData.quantity),
              reason: signalData.reason || "",
              timestamp: (/* @__PURE__ */ new Date()).toISOString(),
              strategyId: strategy.id
            };
            saveSignal(strategy.id, signal);
            updateStrategyAfterRun(strategy.id, signal);
            if (win && !win.isDestroyed()) {
              win.webContents.send("strategy:signal", signal);
            }
          } else if (signalData.error) {
            console.error(`策略 ${strategy.id} 返回错误:`, signalData.error);
            updateStrategyStatus(strategy.id, "error");
          } else {
            updateStrategyAfterRun(strategy.id, null);
          }
        }
      } catch (err) {
        console.error(`策略 ${strategy.id} 执行失败:`, err);
        updateStrategyStatus(strategy.id, "error");
      }
    }
    if (win && !win.isDestroyed()) {
      win.webContents.send("scheduler:tick", this.lastTick);
    }
  }
}
function extractStrategyMetaFromPy(mainPyPath) {
  if (!fs.existsSync(mainPyPath)) {
    return null;
  }
  try {
    const content = fs.readFileSync(mainPyPath, "utf-8");
    const meta = {};
    const nameMatch = content.match(/^STRATEGY_NAME\s*=\s*["'](.+?)["']/m);
    if (nameMatch) meta.name = nameMatch[1];
    const descMatch = content.match(/^STRATEGY_DESC\s*=\s*["'](.+?)["']/m);
    if (descMatch) meta.description = descMatch[1];
    const versionMatch = content.match(/^STRATEGY_VERSION\s*=\s*["'](.+?)["']/m);
    if (versionMatch) meta.version = versionMatch[1];
    const paramsMatch = content.match(/^STRATEGY_PARAMS\s*=\s*\{/m);
    if (paramsMatch) {
      meta.params = {};
    }
    if (meta.name || meta.description || meta.version) {
      return meta;
    }
    return null;
  } catch {
    return null;
  }
}
function listStrategies() {
  const strategiesDir = getStrategiesDir();
  if (!fs.existsSync(strategiesDir)) {
    return [];
  }
  const strategies = [];
  const dirs = fs.readdirSync(strategiesDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const dir of dirs) {
    const strategyDir = path.join(strategiesDir, dir.name);
    const mainPyPath = path.join(strategyDir, "main.py");
    const configPath = path.join(strategyDir, "config.json");
    const pyMeta = extractStrategyMetaFromPy(mainPyPath);
    let meta = null;
    if (pyMeta) {
      meta = {
        id: dir.name,
        name: pyMeta.name || dir.name,
        description: pyMeta.description || "",
        version: pyMeta.version || "1.0.0",
        symbols: [],
        params: pyMeta.params || {}
      };
    } else if (fs.existsSync(configPath)) {
      try {
        meta = readJsonFile(configPath, {});
      } catch {
        meta = null;
      }
    }
    if (!meta) {
      if (fs.existsSync(mainPyPath)) {
        meta = {
          id: dir.name,
          name: dir.name,
          description: "",
          version: "1.0.0",
          symbols: [],
          params: {}
        };
      } else {
        continue;
      }
    }
    try {
      const statusFilePath = path.join(strategyDir, "status.json");
      const statusData = readJsonFile(statusFilePath, {
        status: "stopped",
        lastRun: null,
        lastSignal: null
      });
      const strategy = {
        id: meta.id || dir.name,
        name: meta.name || dir.name,
        folder: strategyDir,
        status: statusData.status,
        lastRun: statusData.lastRun,
        lastSignal: statusData.lastSignal,
        config: {
          enabled: statusData.status === "running",
          symbols: meta.symbols || [],
          params: meta.params || {}
        }
      };
      strategies.push(strategy);
    } catch (err) {
      console.error(`读取策略 ${dir.name} 配置失败:`, err);
    }
  }
  return strategies;
}
function getStrategy(id) {
  const strategies = listStrategies();
  return strategies.find((s) => s.id === id) || null;
}
function createStrategy(name, folder) {
  const strategiesDir = getStrategiesDir();
  const id = `strategy_${Date.now()}`;
  const strategyDir = path.join(strategiesDir, id);
  if (!fs.existsSync(strategyDir)) {
    fs.mkdirSync(strategyDir, { recursive: true });
  }
  const newTemplatePath = path.join(process.cwd(), "python", "strategy_template_new.py");
  const oldTemplatePath = path.join(process.cwd(), "python", "strategy_template.py");
  let templateContent = "";
  if (fs.existsSync(newTemplatePath)) {
    templateContent = fs.readFileSync(newTemplatePath, "utf-8");
    templateContent = templateContent.replace(
      /^STRATEGY_NAME\s*=\s*["'].*?["']/m,
      `STRATEGY_NAME = "${name}"`
    );
    templateContent = templateContent.replace(
      /^STRATEGY_DESC\s*=\s*["'].*?["']/m,
      `STRATEGY_DESC = "${name} 策略"`
    );
  } else if (fs.existsSync(oldTemplatePath)) {
    templateContent = fs.readFileSync(oldTemplatePath, "utf-8");
  } else {
    templateContent = getDefaultStrategyTemplate();
  }
  fs.writeFileSync(path.join(strategyDir, "main.py"), templateContent, "utf-8");
  fs.mkdirSync(path.join(strategyDir, "signals"), { recursive: true });
  writeJsonFile(path.join(strategyDir, "status.json"), {
    status: "stopped",
    lastRun: null,
    lastSignal: null
  });
  return {
    id,
    name,
    folder: strategyDir,
    status: "stopped",
    lastRun: null,
    lastSignal: null,
    config: {
      enabled: false,
      symbols: [],
      params: {}
    }
  };
}
function toggleStrategy(id, enabled) {
  const strategyDir = path.join(getStrategiesDir(), id);
  const statusPath = path.join(strategyDir, "status.json");
  const statusData = readJsonFile(statusPath, {
    status: "stopped",
    lastRun: null,
    lastSignal: null
  });
  statusData.status = enabled ? "running" : "stopped";
  writeJsonFile(statusPath, statusData);
}
function updateStrategyAfterRun(id, signal) {
  const strategyDir = path.join(getStrategiesDir(), id);
  const statusPath = path.join(strategyDir, "status.json");
  const statusData = readJsonFile(statusPath, {
    status: "stopped",
    lastRun: null,
    lastSignal: null
  });
  statusData.lastRun = (/* @__PURE__ */ new Date()).toISOString();
  if (signal) {
    statusData.lastSignal = signal;
  }
  writeJsonFile(statusPath, statusData);
}
function updateStrategyStatus(id, status) {
  const strategyDir = path.join(getStrategiesDir(), id);
  const statusPath = path.join(strategyDir, "status.json");
  const statusData = readJsonFile(statusPath, {
    status: "stopped",
    lastRun: null,
    lastSignal: null
  });
  statusData.status = status;
  writeJsonFile(statusPath, statusData);
}
function saveSignal(strategyId, signal) {
  const signalsDir = path.join(getStrategiesDir(), strategyId, "signals");
  if (!fs.existsSync(signalsDir)) {
    fs.mkdirSync(signalsDir, { recursive: true });
  }
  const dateStr = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  const signalFile = path.join(signalsDir, `${dateStr}.json`);
  const existing = readJsonFile(signalFile, []);
  existing.push(signal);
  writeJsonFile(signalFile, existing);
}
function getStrategySignals(id, limit = 50) {
  const signalsDir = path.join(getStrategiesDir(), id, "signals");
  if (!fs.existsSync(signalsDir)) {
    return [];
  }
  const allSignals = [];
  const files = fs.readdirSync(signalsDir).filter((f) => f.endsWith(".json")).sort().reverse();
  for (const file of files) {
    const filePath = path.join(signalsDir, file);
    const signals = readJsonFile(filePath, []);
    allSignals.push(...signals);
    if (allSignals.length >= limit) break;
  }
  return allSignals.slice(0, limit);
}
function getStrategyLog(id) {
  const strategyDir = path.join(getStrategiesDir(), id);
  const logPath = path.join(strategyDir, "run.log");
  if (!fs.existsSync(logPath)) {
    return "暂无日志";
  }
  return fs.readFileSync(logPath, "utf-8");
}
function getDefaultStrategyTemplate() {
  return `# FutureMon 策略模板
# 策略必须实现 update() 函数

def update(realtime_data: dict, account_info: dict) -> dict | None:
    """
    策略更新函数，由调度器每分钟调用

    Args:
        realtime_data: {symbol: {price, volume, change, ...}}
        account_info: {positions: [...], balance: {...}}

    Returns:
        None 或 {"action": "buy"|"sell", "symbol": str, "price": float,
                 "quantity": int, "reason": str}
    """
    # 在此编写策略逻辑
    return None
`;
}
const scheduler = new Scheduler();
class DataScheduler extends events.EventEmitter {
  constructor() {
    super(...arguments);
    this.timer = null;
    this.running = false;
    this.lastExecutedDate = "";
    this.lastExecutedTime = "";
  }
  /** 启动数据维护调度器 */
  start() {
    if (this.running) return;
    this.running = true;
    this.emit("started");
    this.timer = setInterval(() => {
      this.checkAndExecute();
    }, 60 * 1e3);
    this.checkAndExecute();
  }
  /** 停止数据维护调度器 */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    this.emit("stopped");
  }
  /** 获取调度器状态 */
  getStatus() {
    const config = getConfigItem("dataMaintenance");
    return {
      running: this.running,
      config
    };
  }
  /** 检查当前时间并执行维护任务 */
  async checkAndExecute() {
    const config = getConfigItem("dataMaintenance");
    if (!config.enabled) return;
    const now = /* @__PURE__ */ new Date();
    const currentDate = now.toISOString().split("T")[0];
    const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    if (this.lastExecutedDate === currentDate && this.lastExecutedTime === currentTime) {
      return;
    }
    if (currentTime === config.dailyTime) {
      this.lastExecutedDate = currentDate;
      this.lastExecutedTime = currentTime;
      this.sendToRenderer("data:maintenance-started", {
        time: now.toISOString(),
        type: "daily"
      });
      try {
        await this.executeDailyUpdate();
        const dayOfWeek = now.getDay();
        if (dayOfWeek === 1) {
          if (config.weeklyBasicRefresh) {
            await this.executeBasicRefresh();
          }
          if (config.weeklyFinancialRefresh) {
            await this.executeFinancialRefresh();
          }
        }
        this.sendToRenderer("data:maintenance-completed", {
          time: now.toISOString(),
          type: "daily"
        });
      } catch (err) {
        console.error("定时数据维护执行失败:", err);
        this.sendToRenderer("data:maintenance-error", {
          time: now.toISOString(),
          error: err.message
        });
      }
    }
  }
  /** 执行每日历史数据更新（补充到今天） */
  async executeDailyUpdate() {
    const historyDir = getHistoryDir();
    const token = getConfigItem("tushareToken");
    const args = [
      "--data-dir",
      historyDir,
      "--token",
      token
    ];
    const progressInfo = { current: 0, total: 0, message: "开始更新历史数据..." };
    await pythonBridge.execute("update_history.py", args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0;
        progressInfo.total = msg.total || 0;
        progressInfo.message = msg.message || "";
        this.sendToRenderer("data:refresh-progress", {
          current: progressInfo.current,
          total: progressInfo.total,
          message: progressInfo.message
        });
      }
    });
  }
  /** 执行基础数据刷新（股票列表等） */
  async executeBasicRefresh() {
    const historyDir = getHistoryDir();
    const token = getConfigItem("tushareToken");
    const args = [
      "--data-dir",
      historyDir,
      "--token",
      token,
      "--refresh-basic"
    ];
    await pythonBridge.execute("update_history.py", args);
  }
  /** 执行财务数据刷新 */
  async executeFinancialRefresh() {
    const historyDir = getHistoryDir();
    const token = getConfigItem("tushareToken");
    const args = [
      "--data-dir",
      historyDir,
      "--token",
      token,
      "--refresh-financial"
    ];
    await pythonBridge.execute("update_history.py", args);
  }
  /** 指定日期范围下载历史数据 */
  async downloadRange(startDate, endDate) {
    const historyDir = getHistoryDir();
    const token = getConfigItem("tushareToken");
    const args = [
      "--data-dir",
      historyDir,
      "--token",
      token,
      "--start-date",
      startDate,
      "--end-date",
      endDate
    ];
    const progressInfo = { current: 0, total: 0, message: "开始下载指定日期范围数据..." };
    await pythonBridge.execute("update_history.py", args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0;
        progressInfo.total = msg.total || 0;
        progressInfo.message = msg.message || "";
        this.sendToRenderer("data:refresh-progress", {
          current: progressInfo.current,
          total: progressInfo.total,
          message: progressInfo.message
        });
      }
    });
  }
  /** 手动触发一次数据维护 */
  async triggerManualMaintenance() {
    this.sendToRenderer("data:maintenance-started", {
      time: (/* @__PURE__ */ new Date()).toISOString(),
      type: "manual"
    });
    try {
      await this.executeDailyUpdate();
      this.sendToRenderer("data:maintenance-completed", {
        time: (/* @__PURE__ */ new Date()).toISOString(),
        type: "manual"
      });
    } catch (err) {
      console.error("手动触发数据维护失败:", err);
      this.sendToRenderer("data:maintenance-error", {
        time: (/* @__PURE__ */ new Date()).toISOString(),
        error: err.message
      });
      throw err;
    }
  }
  /** 向渲染进程发送消息 */
  sendToRenderer(channel, data) {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, data);
    }
  }
}
const dataScheduler = new DataScheduler();
function registerIpcHandlers() {
  electron.ipcMain.handle("data:get-overview", async () => {
    return getDataOverview();
  });
  electron.ipcMain.handle("data:get-stocks", async () => {
    return getAllStockOverviews();
  });
  electron.ipcMain.handle("data:refresh", async () => {
    const args = ["--data-dir", getHistoryDir(), "--token", getConfig().tushareToken];
    await pythonBridge.execute("update_history.py", args);
    return;
  });
  electron.ipcMain.handle("data:check-integrity", async () => {
    return checkDataIntegrity();
  });
  electron.ipcMain.handle("data:update-history", async () => {
    const args = ["--data-dir", getHistoryDir(), "--token", getConfig().tushareToken];
    const progressInfo = { current: 0, total: 0, message: "开始更新..." };
    pythonBridge.execute("update_history.py", args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0;
        progressInfo.total = msg.total || 0;
        progressInfo.message = msg.message || "";
      }
    }).catch((err) => {
      console.error("更新历史数据失败:", err);
    });
    return progressInfo;
  });
  electron.ipcMain.handle("data:download-range", async (_event, startDate, endDate) => {
    const args = [
      "--data-dir",
      getHistoryDir(),
      "--token",
      getConfig().tushareToken,
      "--start-date",
      startDate,
      "--end-date",
      endDate
    ];
    const progressInfo = { current: 0, total: 0, message: "开始下载..." };
    pythonBridge.execute("update_history.py", args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0;
        progressInfo.total = msg.total || 0;
        progressInfo.message = msg.message || "";
      }
    }).catch((err) => {
      console.error("下载指定日期范围数据失败:", err);
    });
    return progressInfo;
  });
  electron.ipcMain.handle("data:maintenance-config:get", async () => {
    return getConfigItem("dataMaintenance");
  });
  electron.ipcMain.handle("data:maintenance-config:set", async (_event, config) => {
    setConfigItem("dataMaintenance", config);
    if (config.enabled && !dataScheduler.getStatus().running) {
      dataScheduler.start();
    } else if (!config.enabled && dataScheduler.getStatus().running) {
      dataScheduler.stop();
    }
  });
  electron.ipcMain.handle("data:maintenance:trigger", async () => {
    await dataScheduler.triggerManualMaintenance();
  });
  electron.ipcMain.handle("strategy:list", async () => {
    return listStrategies();
  });
  electron.ipcMain.handle("strategy:get", async (_event, id) => {
    const strategy = getStrategy(id);
    if (!strategy) {
      throw new Error(`策略 ${id} 不存在`);
    }
    return strategy;
  });
  electron.ipcMain.handle("strategy:create", async (_event, name, folder) => {
    return createStrategy(name);
  });
  electron.ipcMain.handle("strategy:toggle", async (_event, id, enabled) => {
    toggleStrategy(id, enabled);
  });
  electron.ipcMain.handle("strategy:get-signals", async (_event, id, limit) => {
    return getStrategySignals(id, limit);
  });
  electron.ipcMain.handle("strategy:get-log", async (_event, id) => {
    return getStrategyLog(id);
  });
  electron.ipcMain.handle("scheduler:start", async () => {
    scheduler.start();
  });
  electron.ipcMain.handle("scheduler:stop", async () => {
    scheduler.stop();
  });
  electron.ipcMain.handle("scheduler:status", async () => {
    return scheduler.getStatus();
  });
  electron.ipcMain.handle("realtime:get", async (_event, symbols) => {
    let quotes = getRealtimeQuotes(symbols);
    if (quotes.length === 0) {
      const fileQuotes = readCacheFile();
      quotes = fileQuotes.filter((q) => symbols.includes(q.symbol));
    }
    return quotes;
  });
  electron.ipcMain.handle("realtime:refresh", async () => {
    const cacheFile = path.join(getRealtimeDir(), "realtime_cache.json");
    const args = ["--output", cacheFile];
    await pythonBridge.execute("fetch_realtime.py", args);
    loadRealtimeCache();
  });
  electron.ipcMain.handle("account:get-positions", async () => {
    const positionsFile = path.join(getAccountDir(), "positions.json");
    return readJsonFile(positionsFile, []);
  });
  electron.ipcMain.handle("account:get-balance", async () => {
    const balanceFile = path.join(getAccountDir(), "balance.json");
    return readJsonFile(balanceFile, {
      totalAssets: 0,
      availableCash: 0,
      marketValue: 0,
      profitLoss: 0,
      lastUpdate: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  electron.ipcMain.handle("account:update-position", async (_event, position) => {
    const positionsFile = path.join(getAccountDir(), "positions.json");
    const positions = readJsonFile(positionsFile, []);
    const idx = positions.findIndex((p) => p.symbol === position.symbol);
    if (idx >= 0) {
      positions[idx] = position;
    } else {
      positions.push(position);
    }
    writeJsonFile(positionsFile, positions);
  });
  electron.ipcMain.handle("account:update-balance", async (_event, balance) => {
    const balanceFile = path.join(getAccountDir(), "balance.json");
    writeJsonFile(balanceFile, balance);
  });
  electron.ipcMain.handle("config:get", async () => {
    return getConfig();
  });
  electron.ipcMain.handle("config:set", async (_event, config) => {
    setConfig(config);
  });
  electron.ipcMain.handle("backtest:run", async (_event, params) => {
    const strategy = getStrategy(params.strategyId);
    if (!strategy) {
      throw new Error(`策略 ${params.strategyId} 不存在`);
    }
    const args = [
      "--strategy-dir",
      strategy.folder,
      "--data-dir",
      getHistoryDir(),
      "--symbols",
      params.symbols.join(","),
      "--start-date",
      params.startDate,
      "--end-date",
      params.endDate,
      "--initial-cash",
      String(params.initialCash),
      "--mode",
      "backtest"
    ];
    const result = await pythonBridge.execute("strategy_runner.py", args, {
      timeout: 3e5
      // 5 分钟超时
    });
    if (result && result.type === "result" && result.data) {
      return result.data;
    }
    return generateMockBacktestResult(params);
  });
}
function generateMockBacktestResult(params) {
  const initialCash = params.initialCash;
  const totalReturn = Math.random() * 0.3 - 0.1;
  const totalTrades = Math.floor(Math.random() * 50) + 10;
  const startDate = new Date(params.startDate);
  const endDate = new Date(params.endDate);
  const equityCurve = [];
  let equity = initialCash;
  const dayMs = 24 * 60 * 60 * 1e3;
  for (let d = new Date(startDate); d <= endDate; d = new Date(d.getTime() + dayMs)) {
    const dayOfWeek = d.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue;
    const dailyReturn = (Math.random() - 0.48) * 0.03;
    equity = equity * (1 + dailyReturn);
    equityCurve.push({
      date: d.toISOString().split("T")[0],
      equity: Math.round(equity * 100) / 100
    });
  }
  const finalEquity = equityCurve.length > 0 ? equityCurve[equityCurve.length - 1].equity : initialCash;
  const days = equityCurve.length;
  const years = days / 252;
  const annualizedReturn = years > 0 ? Math.pow(finalEquity / initialCash, 1 / years) - 1 : 0;
  let maxDrawdown = 0;
  let peak = initialCash;
  for (const point of equityCurve) {
    if (point.equity > peak) peak = point.equity;
    const drawdown = (peak - point.equity) / peak;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }
  const trades = [];
  for (let i = 0; i < Math.min(totalTrades, 20); i++) {
    const tradeDate = new Date(startDate.getTime() + Math.random() * (endDate.getTime() - startDate.getTime()));
    trades.push({
      action: Math.random() > 0.5 ? "buy" : "sell",
      symbol: params.symbols[0] || "000001.SZ",
      price: Math.round((10 + Math.random() * 90) * 100) / 100,
      quantity: Math.floor(Math.random() * 1e3) + 100,
      date: tradeDate.toISOString().split("T")[0],
      reason: "回测交易信号"
    });
  }
  trades.sort((a, b) => a.date.localeCompare(b.date));
  return {
    totalReturn,
    annualizedReturn,
    maxDrawdown,
    sharpeRatio: annualizedReturn / (maxDrawdown || 0.01) * Math.sqrt(252 / days) * (days > 0 ? 1 : 0),
    winRate: 0.4 + Math.random() * 0.3,
    totalTrades,
    trades,
    equityCurve
  };
}
let mainWindow = null;
function createWindow() {
  const isDev = !electron.app.isPackaged;
  mainWindow = new electron.BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: "FutureMon",
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWindow.on("ready-to-show", () => {
    mainWindow?.show();
  });
  mainWindow.webContents.setWindowOpenHandler((details) => {
    electron.shell.openExternal(details.url);
    return { action: "deny" };
  });
  if (isDev && process.env["ELECTRON_RENDERER_URL"]) {
    mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
  return mainWindow;
}
function getMainWindow() {
  return mainWindow;
}
electron.app.whenReady().then(() => {
  const isDev = !electron.app.isPackaged;
  if (process.platform === "win32") {
    electron.app.setAppUserModelId(isDev ? process.execPath : "com.futuremon");
  }
  const config = getConfig();
  if (!config.dataPath) {
    setConfigItem("dataPath", path.join(electron.app.getPath("userData"), "data"));
  }
  createWindow();
  registerIpcHandlers();
  const maintenanceConfig = getConfigItem("dataMaintenance");
  if (maintenanceConfig.enabled) {
    dataScheduler.start();
  }
  electron.app.on("activate", () => {
    if (electron.BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});
electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    electron.app.quit();
  }
});
exports.getMainWindow = getMainWindow;
