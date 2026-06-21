import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, appendFileSync, statSync, readdirSync, unlinkSync } from 'fs'
import { getConfigItem } from './store'

/** 日志级别 */
type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** 日志模块 */
type LogModule = 'main' | 'data' | 'scheduler' | 'backtest' | 'python' | 'notification' | 'config'

/** 日志条目 */
interface LogEntry {
  timestamp: string
  level: LogLevel
  module: LogModule
  message: string
  data?: unknown
}

/** 最大日志文件大小 (10MB) */
const MAX_LOG_SIZE = 10 * 1024 * 1024

/** 最大日志文件数量 */
const MAX_LOG_FILES = 10

/** 日志级别优先级 */
const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
}

/** 当前日志级别（可通过配置修改） */
let currentLevel: LogLevel = 'info'

/** 获取日志目录 */
function getLogDir(): string {
  const configLogDir = getConfigItem('logDir' as keyof import('../../src/types').AppConfig) as string | undefined
  const dir = configLogDir || join(app.getPath('userData'), 'logs')
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
  return dir
}

/** 获取模块对应的日志文件路径 */
function getLogFilePath(module: LogModule): string {
  const logDir = getLogDir()
  const today = new Date().toISOString().split('T')[0]
  return join(logDir, `${module}_${today}.log`)
}

/** 检查并轮转日志文件 */
function rotateIfNeeded(filePath: string): void {
  if (!existsSync(filePath)) return

  try {
    const stat = statSync(filePath)
    if (stat.size >= MAX_LOG_SIZE) {
      // 轮转：添加 .1, .2, ... 后缀
      const basePath = filePath.replace('.log', '')
      for (let i = MAX_LOG_FILES - 1; i >= 1; i--) {
        const oldPath = `${basePath}.${i}.log`
        const newPath = `${basePath}.${i + 1}.log`
        if (existsSync(oldPath)) {
          if (i === MAX_LOG_FILES - 1) {
            unlinkSync(oldPath)
          } else {
            try { renameIfPossible(oldPath, newPath) } catch { /* ignore */ }
          }
        }
      }
      try { renameIfPossible(filePath, `${basePath}.1.log`) } catch { /* ignore */ }
    }
  } catch {
    // 无法获取文件信息，跳过轮转
  }
}

/** 尝试重命名文件 */
function renameIfPossible(oldPath: string, newPath: string): void {
  const { renameSync } = require('fs')
  renameSync(oldPath, newPath)
}

/** 清理过期日志文件（超过 30 天） */
function cleanOldLogs(): void {
  const logDir = getLogDir()
  if (!existsSync(logDir)) return

  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000

  try {
    const files = readdirSync(logDir)
    for (const file of files) {
      if (!file.endsWith('.log')) continue
      const filePath = join(logDir, file)
      try {
        const stat = statSync(filePath)
        if (stat.mtimeMs < thirtyDaysAgo) {
          unlinkSync(filePath)
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

/** 写入日志 */
function writeLog(entry: LogEntry): void {
  // 检查日志级别
  if (LEVEL_PRIORITY[entry.level] < LEVEL_PRIORITY[currentLevel]) return

  const filePath = getLogFilePath(entry.module)
  const line = `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.module}] ${entry.message}${entry.data ? ' ' + JSON.stringify(entry.data) : ''}\n`

  try {
    rotateIfNeeded(filePath)
    appendFileSync(filePath, line, 'utf-8')
  } catch {
    // 日志写入失败时静默处理，避免日志系统自身引发错误
  }

  // 同时输出到控制台（开发调试用）
  const consoleFn = entry.level === 'error' ? console.error : entry.level === 'warn' ? console.warn : console.log
  consoleFn(`[${entry.module}] ${entry.message}`, entry.data || '')
}

/** 获取当前时间戳字符串 */
function getTimestamp(): string {
  return new Date().toISOString()
}

/** 创建模块日志器 */
function createModuleLogger(module: LogModule) {
  return {
    debug: (message: string, data?: unknown) => writeLog({ timestamp: getTimestamp(), level: 'debug', module, message, data }),
    info: (message: string, data?: unknown) => writeLog({ timestamp: getTimestamp(), level: 'info', module, message, data }),
    warn: (message: string, data?: unknown) => writeLog({ timestamp: getTimestamp(), level: 'warn', module, message, data }),
    error: (message: string, data?: unknown) => writeLog({ timestamp: getTimestamp(), level: 'error', module, message, data }),
  }
}

/** 设置日志级别 */
export function setLogLevel(level: LogLevel): void {
  currentLevel = level
}

/** 获取当前日志级别 */
export function getLogLevel(): LogLevel {
  return currentLevel
}

/** 获取日志目录路径 */
export function getLogDirectory(): string {
  return getLogDir()
}

/** 触发清理过期日志 */
export function cleanupLogs(): void {
  cleanOldLogs()
}

/** 各模块日志器实例 */
export const logMain = createModuleLogger('main')
export const logData = createModuleLogger('data')
export const logScheduler = createModuleLogger('scheduler')
export const logBacktest = createModuleLogger('backtest')
export const logPython = createModuleLogger('python')
export const logNotification = createModuleLogger('notification')
export const logConfig = createModuleLogger('config')

/** 默认导出：通用日志器 */
const logger = createModuleLogger('main')
export default logger
