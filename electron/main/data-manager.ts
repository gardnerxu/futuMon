import { app } from 'electron'
import { join } from 'path'
import { spawn } from 'child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, statSync, unlinkSync } from 'fs'
import { readFile } from 'fs/promises'
import { parse } from 'csv-parse/sync'
import type { StockOverview, DataOverview } from '../../src/types'
import { getConfigItem } from './store'

/** 解析 query_db.py 使用的 Python 解释器路径 */
function getPythonExe(): string {
  const configured = getConfigItem('pythonPath') as string
  if (!configured || configured === 'python') return 'python3'
  return configured
}

/**
 * 调用轻量查询脚本 query_db.py，返回其 result.data。
 * query_db 纯标准库实现，启动快；失败时返回 null。
 */
function runQueryDb<T>(command: string, extraArgs: string[] = []): Promise<T | null> {
  return new Promise((resolve) => {
    const scriptPath = join(process.cwd(), 'python', 'query_db.py')
    const args = [scriptPath, command, '--data-dir', getHistoryDir(), ...extraArgs]
    let proc
    try {
      proc = spawn(getPythonExe(), args, { env: { ...process.env } })
    } catch (e) {
      console.error('[query_db] spawn 失败', e)
      resolve(null)
      return
    }
    let out = ''
    let err = ''
    proc.stdout.on('data', (d: Buffer) => { out += d.toString() })
    proc.stderr.on('data', (d: Buffer) => { err += d.toString() })
    proc.on('close', () => {
      const lines = out.split('\n').filter((l) => l.trim())
      for (let i = lines.length - 1; i >= 0; i--) {
        try {
          const msg = JSON.parse(lines[i])
          if (msg && msg.type === 'result') {
            resolve(msg.data as T)
            return
          }
        } catch { /* 跳过非 JSON 行 */ }
      }
      if (err.trim()) console.error('[query_db]', command, err.trim())
      resolve(null)
    })
    proc.on('error', (e) => {
      console.error('[query_db] 执行错误', e)
      resolve(null)
    })
  })
}

/** 股票基本信息记录（来自 securities.json） */
interface SecurityInfo {
  ts_code: string
  symbol?: string
  name?: string
  area?: string
  industry?: string
  list_date?: string
}

/** 确保数据目录存在 */
function ensureDataDir(subdir: string): string {
  const dataPath = getConfigItem('dataPath')
  const dir = join(dataPath, subdir)
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  return dir
}

/** 获取历史数据目录 */
export function getHistoryDir(): string {
  return ensureDataDir('history')
}

/** 获取实时数据目录 */
export function getRealtimeDir(): string {
  return ensureDataDir('realtime')
}

/** 获取账户数据目录 */
export function getAccountDir(): string {
  return ensureDataDir('account')
}

/** 获取策略根目录 */
export function getStrategiesDir(): string {
  return ensureDataDir('strategies')
}

/** 解析单个 CSV 文件，返回 StockOverview（命中持久化缓存则跳过解析） */
export function parseStockCsv(filePath: string): StockOverview | null {
  if (!existsSync(filePath)) {
    return null
  }

  try {
    const stat = statSync(filePath)
    const symbol = filePath.split(/[/\\]/).pop()?.replace('.csv', '') || ''

    // 命中持久化缓存（按 mtime+size）
    const cache = loadCsvCache()
    const cached = cache[symbol]
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return {
        symbol: cached.symbol,
        name: cached.symbol,
        startDate: cached.startDate,
        endDate: cached.endDate,
        totalRows: cached.totalRows,
        missingDates: cached.missingDates,
        lastUpdate: cached.lastUpdate
      }
    }

    const content = readFileSync(filePath, 'utf-8')
    const lines = content.split('\n').filter((l) => l.trim())
    const totalRows = lines.length - 1 // 减去 header 行

    if (totalRows <= 0) {
      return null
    }

    // 找到 date 列的位置（CSV header）
    const headerLine = lines[0]
    const headers = headerLine.split(',').map((h) => h.trim())
    const dateIdx = headers.indexOf('date')

    const firstDataLine = lines[1]
    const lastDataLine = lines[lines.length - 1]
    const startDate = dateIdx >= 0 ? (firstDataLine?.split(',')[dateIdx]?.trim() || '') : ''
    const endDate = dateIdx >= 0 ? (lastDataLine?.split(',')[dateIdx]?.trim() || '') : ''

    let missingDates: string[] = []
    if (dateIdx >= 0 && totalRows >= 2) {
      const dates: string[] = []
      for (let i = 1; i < lines.length; i++) {
        const cells = lines[i].split(',')
        const d = (cells[dateIdx] || '').trim()
        if (d) dates.push(d)
      }
      missingDates = findMissingDates(dates)
    }

    const lastUpdate = stat.mtime.toISOString()

    // 写入持久化缓存（去抖刷盘）
    cache[symbol] = {
      symbol,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      startDate,
      endDate,
      totalRows,
      missingDates,
      lastUpdate
    }
    scheduleCsvCacheFlush()

    return {
      symbol,
      name: symbol,
      startDate,
      endDate,
      totalRows,
      missingDates,
      lastUpdate
    }
  } catch (err) {
    console.error(`解析 CSV 文件失败: ${filePath}`, err)
    return null
  }
}

/** 查找缺失的交易日日期（使用 Set 优化为 O(n)） */
function findMissingDates(dates: string[]): string[] {
  if (dates.length < 2) return []

  const dateSet = new Set(dates)
  const missing: string[] = []
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1])
    const curr = new Date(dates[i])
    const diffDays = Math.round((curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24))

    // 如果间隔超过 3 天（考虑周末），检查中间是否有缺失
    if (diffDays > 3) {
      let d = new Date(prev)
      d.setDate(d.getDate() + 1)
      while (d < curr) {
        const dayOfWeek = d.getDay()
        // 跳过周末
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          const dateStr = d.toISOString().split('T')[0]
          if (!dateSet.has(dateStr)) {
            missing.push(dateStr)
          }
        }
        d.setDate(d.getDate() + 1)
      }
    }
  }

  return missing
}

/** 读取 securities.json 缓存，返回全部 A 股基本信息 */
function loadSecuritiesCache(): SecurityInfo[] {
  const historyDir = getHistoryDir()
  const cachePath = join(historyDir, 'cache', 'securities.json')
  if (!existsSync(cachePath)) {
    return []
  }
  try {
    const content = readFileSync(cachePath, 'utf-8')
    return JSON.parse(content) as SecurityInfo[]
  } catch {
    return []
  }
}

/** 概况缓存（避免短时间内重复扫描整张 daily 表 + 重复 spawn Python） */
let overviewsCache: StockOverview[] | null = null
let dataOverviewCache: DataOverview | null = null
let overviewsCacheTime = 0
const CACHE_TTL = 5 * 60 * 1000 // 5 分钟内存缓存

/** 单文件持久化 manifest 缓存：以 mtime+size 为 key 跳过未变更文件的重复解析 */
interface CsvCacheEntry {
  symbol: string
  mtimeMs: number
  size: number
  startDate: string
  endDate: string
  totalRows: number
  missingDates: string[]
  lastUpdate: string
}
type CsvCacheMap = Record<string, CsvCacheEntry>

let csvCacheMap: CsvCacheMap | null = null
let csvCacheDirty = false
let csvCacheFlushTimer: NodeJS.Timeout | null = null

function getCsvCachePath(): string {
  return join(getHistoryDir(), 'cache', 'csv-overview.json')
}

function loadCsvCache(): CsvCacheMap {
  if (csvCacheMap) return csvCacheMap
  const fp = getCsvCachePath()
  if (!existsSync(fp)) {
    csvCacheMap = {}
    return csvCacheMap
  }
  try {
    const content = readFileSync(fp, 'utf-8')
    csvCacheMap = JSON.parse(content) as CsvCacheMap
  } catch {
    csvCacheMap = {}
  }
  return csvCacheMap
}

function flushCsvCache(): void {
  if (!csvCacheDirty || !csvCacheMap) return
  try {
    const fp = getCsvCachePath()
    const dir = join(fp, '..')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(fp, JSON.stringify(csvCacheMap), 'utf-8')
    csvCacheDirty = false
  } catch (err) {
    console.error('[data-manager] 持久化 csv 概况缓存失败', err)
  }
}

function scheduleCsvCacheFlush(): void {
  csvCacheDirty = true
  if (csvCacheFlushTimer) clearTimeout(csvCacheFlushTimer)
  csvCacheFlushTimer = setTimeout(() => {
    csvCacheFlushTimer = null
    flushCsvCache()
  }, 1000)
}

/** 失效概况缓存（用于刷新/下载完成后强制重新扫描） */
export function invalidateOverviewCache(): void {
  overviewsCache = null
  dataOverviewCache = null
  overviewsCacheTime = 0
}

/** 失效持久化的单文件概况缓存（清空 csv-overview.json） */
export function invalidateCsvCache(): void {
  csvCacheMap = {}
  csvCacheDirty = true
  flushCsvCache()
}

/** 列出本地已有日线 CSV 对应的股票代码（不含 _financial.csv） */
export function getLocalSymbols(): string[] {
  const historyDir = getHistoryDir()
  if (!existsSync(historyDir)) return []
  return readdirSync(historyDir)
    .filter((f) => f.endsWith('.csv') && !f.includes('_financial'))
    .map((f) => f.replace(/\.csv$/, ''))
    .sort()
}

/** 删除本地所有股票 CSV 文件（保留 cache/ 目录中的 securities.json） */
export function clearLocalStockCsvs(): { removed: number } {
  const historyDir = getHistoryDir()
  if (!existsSync(historyDir)) return { removed: 0 }
  let removed = 0
  for (const fname of readdirSync(historyDir)) {
    if (!fname.endsWith('.csv')) continue
    try {
      const fp = join(historyDir, fname)
      unlinkSync(fp)
      removed++
    } catch (err) {
      console.error(`删除 CSV 失败: ${fname}`, err)
    }
  }
  invalidateOverviewCache()
  invalidateCsvCache()
  return { removed }
}

/** 获取所有股票的概况信息（从 SQLite market.db 查询，带内存缓存） */
export async function getAllStockOverviews(): Promise<StockOverview[]> {
  // 命中有效缓存：直接返回，避免重复 spawn Python + 全表 GROUP BY
  if (overviewsCache && Date.now() - overviewsCacheTime < CACHE_TTL) {
    return overviewsCache
  }
  const result = await runQueryDb<StockOverview[]>('stocks')
  const data = result || []
  overviewsCache = data
  overviewsCacheTime = Date.now()
  return data
}

/** 获取数据概况汇总（从 SQLite market.db 查询，带内存缓存） */
export async function getDataOverview(): Promise<DataOverview> {
  if (dataOverviewCache && Date.now() - overviewsCacheTime < CACHE_TTL) {
    return dataOverviewCache
  }
  const result = await runQueryDb<DataOverview>('overview')
  const data = result || {
    totalStocks: 0,
    dateRange: { start: '', end: '' },
    missingStats: [],
    updateFrequency: '未更新'
  }
  dataOverviewCache = data
  overviewsCacheTime = Date.now()
  return data
}

/** 读取 JSON 文件 */
export function readJsonFile<T>(filePath: string, defaultValue: T): T {
  if (!existsSync(filePath)) {
    return defaultValue
  }
  try {
    const content = readFileSync(filePath, 'utf-8')
    return JSON.parse(content) as T
  } catch {
    return defaultValue
  }
}

/** 写入 JSON 文件 */
export function writeJsonFile<T>(filePath: string, data: T): void {
  const dir = join(filePath, '..')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8')
}

/** 检查数据完整性 */
export async function checkDataIntegrity(): Promise<{ missing: Record<string, string[]> }> {
  const stocks = await getAllStockOverviews()
  const missing: Record<string, string[]> = {}
  for (const stock of stocks) {
    const count = (stock as StockOverview & { missingCount?: number }).missingCount ?? stock.missingDates.length
    if (count > 0) {
      // 列表查询只返回数量，精确日期在详情接口提供
      missing[stock.symbol] = stock.missingDates
    }
  }
  return { missing }
}

/** 获取单只股票的详细数据（日线摘要+财务预览），从 market.db 查询 */
export async function getStockDetail(symbol: string): Promise<Record<string, unknown>> {
  const result = await runQueryDb<Record<string, unknown>>('detail', ['--symbol', symbol])
  if (result) return result
  return {
    symbol,
    name: symbol,
    dailyComplete: false,
    dailyRows: 0,
    dailyStartDate: '',
    dailyEndDate: '',
    financialRows: 0,
    financialStartDate: '',
    financialEndDate: '',
    missingDates: [],
    financialPreview: [],
    error: '查询数据库失败'
  }
}

/** 按需加载日线K线数据（从 market.db 查询，按日期升序返回） */
export async function getStockDailyData(
  symbol: string,
  options?: { offset?: number; limit?: number; startDate?: string; endDate?: string }
): Promise<Record<string, unknown>> {
  const extraArgs = ['--symbol', symbol]
  if (options?.startDate) extraArgs.push('--start', options.startDate)
  if (options?.endDate) extraArgs.push('--end', options.endDate)
  if (options?.limit !== undefined) extraArgs.push('--limit', String(options.limit))
  if (options?.offset !== undefined) extraArgs.push('--offset', String(options.offset))
  const result = await runQueryDb<Record<string, unknown>>('daily', extraArgs)
  return result || { symbol, rows: [], total: 0 }
}
