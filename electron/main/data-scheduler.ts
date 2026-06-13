import { EventEmitter } from 'events'
import { pythonBridge } from './python-bridge'
import { getHistoryDir } from './data-manager'
import { getConfig, getConfigItem, setConfigItem } from './store'
import { getMainWindow } from './index'
import type { DataMaintenanceConfig } from '../../src/types'

/**
 * 数据维护调度器
 * - 每分钟检查一次当前时间，当匹配配置的 dailyTime 时自动执行数据更新
 * - 每周一额外执行基础数据和财务数据刷新
 * - 通过 IPC 可启停
 */
export class DataScheduler extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private running: boolean = false
  /** 记录今天是否已执行过，避免同一分钟内重复触发 */
  private lastExecutedDate: string = ''
  private lastExecutedTime: string = ''

  /** 启动数据维护调度器 */
  start(): void {
    if (this.running) return

    this.running = true
    this.emit('started')

    // 每分钟检查一次
    this.timer = setInterval(() => {
      this.checkAndExecute()
    }, 60 * 1000)

    // 启动后立即检查一次
    this.checkAndExecute()
  }

  /** 停止数据维护调度器 */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.running = false
    this.emit('stopped')
  }

  /** 获取调度器状态 */
  getStatus(): { running: boolean; config: DataMaintenanceConfig } {
    const config = getConfigItem('dataMaintenance')
    return {
      running: this.running,
      config
    }
  }

  /** 检查当前时间并执行维护任务 */
  private async checkAndExecute(): Promise<void> {
    const config = getConfigItem('dataMaintenance')
    if (!config.enabled) return

    const now = new Date()
    const currentDate = now.toISOString().split('T')[0]
    const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`

    // 避免同一分钟内重复执行
    if (this.lastExecutedDate === currentDate && this.lastExecutedTime === currentTime) {
      return
    }

    // 检查是否匹配配置的每日维护时间
    if (currentTime === config.dailyTime) {
      this.lastExecutedDate = currentDate
      this.lastExecutedTime = currentTime

      // 通知渲染进程：维护任务开始
      this.sendToRenderer('data:maintenance-started', {
        time: now.toISOString(),
        type: 'daily'
      })

      try {
        // 执行历史数据更新（补充到今天）
        await this.executeDailyUpdate()

        // 判断是否是周一，额外执行基础/财务数据刷新
        const dayOfWeek = now.getDay()
        if (dayOfWeek === 1) {
          // 周一
          if (config.weeklyBasicRefresh) {
            await this.executeBasicRefresh()
          }
          if (config.weeklyFinancialRefresh) {
            await this.executeFinancialRefresh()
          }
        }

        // 通知渲染进程：维护任务完成
        this.sendToRenderer('data:maintenance-completed', {
          time: now.toISOString(),
          type: 'daily'
        })
      } catch (err) {
        console.error('定时数据维护执行失败:', err)
        this.sendToRenderer('data:maintenance-error', {
          time: now.toISOString(),
          error: (err as Error).message
        })
      }
    }
  }

  /** 执行每日历史数据更新（补充到今天） */
  async executeDailyUpdate(): Promise<void> {
    const historyDir = getHistoryDir()
    const token = getConfigItem('tushareToken')
    const args = [
      '--data-dir', historyDir,
      '--token', token
    ]

    const progressInfo = { current: 0, total: 0, message: '开始更新历史数据...' }

    await pythonBridge.execute('update_history.py', args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0
        progressInfo.total = msg.total || 0
        progressInfo.message = msg.message || ''

        // 向渲染进程推送进度
        this.sendToRenderer('data:refresh-progress', {
          current: progressInfo.current,
          total: progressInfo.total,
          message: progressInfo.message
        })
      }
    })
  }

  /** 执行基础数据刷新（股票列表等） */
  async executeBasicRefresh(): Promise<void> {
    const historyDir = getHistoryDir()
    const token = getConfigItem('tushareToken')
    const args = [
      '--data-dir', historyDir,
      '--token', token,
      '--refresh-basic'
    ]

    await pythonBridge.execute('update_history.py', args)
  }

  /** 执行财务数据刷新 */
  async executeFinancialRefresh(): Promise<void> {
    const historyDir = getHistoryDir()
    const token = getConfigItem('tushareToken')
    const args = [
      '--data-dir', historyDir,
      '--token', token,
      '--refresh-financial'
    ]

    await pythonBridge.execute('update_history.py', args)
  }

  /** 指定日期范围下载历史数据 */
  async downloadRange(startDate: string, endDate: string): Promise<void> {
    const historyDir = getHistoryDir()
    const token = getConfigItem('tushareToken')
    const args = [
      '--data-dir', historyDir,
      '--token', token,
      '--start-date', startDate,
      '--end-date', endDate
    ]

    const progressInfo = { current: 0, total: 0, message: '开始下载指定日期范围数据...' }

    await pythonBridge.execute('update_history.py', args, {
      onData: (msg) => {
        progressInfo.current = msg.current || 0
        progressInfo.total = msg.total || 0
        progressInfo.message = msg.message || ''

        // 向渲染进程推送进度
        this.sendToRenderer('data:refresh-progress', {
          current: progressInfo.current,
          total: progressInfo.total,
          message: progressInfo.message
        })
      }
    })
  }

  /** 手动触发一次数据维护 */
  async triggerManualMaintenance(): Promise<void> {
    this.sendToRenderer('data:maintenance-started', {
      time: new Date().toISOString(),
      type: 'manual'
    })

    try {
      await this.executeDailyUpdate()
      this.sendToRenderer('data:maintenance-completed', {
        time: new Date().toISOString(),
        type: 'manual'
      })
    } catch (err) {
      console.error('手动触发数据维护失败:', err)
      this.sendToRenderer('data:maintenance-error', {
        time: new Date().toISOString(),
        error: (err as Error).message
      })
      throw err
    }
  }

  /** 向渲染进程发送消息 */
  private sendToRenderer(channel: string, data: unknown): void {
    const win = getMainWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, data)
    }
  }
}

/** 全局数据维护调度器实例 */
export const dataScheduler = new DataScheduler()
