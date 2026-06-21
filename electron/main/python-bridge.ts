import { spawn, ChildProcess } from 'child_process'
import { join } from 'path'
import { EventEmitter } from 'events'
import { getConfigItem } from './store'
import type { PythonMessage } from '../../src/types'
import { getMainWindow } from './index'

/** Python 子进程管理器 */
export class PythonBridge extends EventEmitter {
  private processes: Map<string, ChildProcess> = new Map()

  /** 获取 Python 可执行文件路径 */
  private getPythonPath(): string {
    const configured = getConfigItem('pythonPath')
    // 如果配置的是 'python' 且系统有 python3，优先使用 python3
    if (configured === 'python') {
      return 'python3'
    }
    return configured
  }

  /** 获取项目根目录下的 python 脚本路径 */
  private getScriptPath(scriptName: string): string {
    // 使用 app.getAppPath() 获取应用根路径
    const appPath = process.cwd()
    return join(appPath, 'python', scriptName)
  }

  /** 执行 Python 脚本，返回 Promise */
  async execute(
    scriptName: string,
    args: string[] = [],
    options: {
      onData?: (data: PythonMessage) => void
      onError?: (error: string) => void
      onLog?: (line: string) => void
      timeout?: number
    } = {}
  ): Promise<PythonMessage | null> {
    const pythonPath = this.getPythonPath()
    const scriptPath = this.getScriptPath(scriptName)
    const processKey = `${scriptName}-${Date.now()}`

    return new Promise((resolve, reject) => {
      const proc = spawn(pythonPath, [scriptPath, ...args], {
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe']
      })

      this.processes.set(processKey, proc)

      let resultData: PythonMessage | null = null
      let errorOutput = ''
      let stdoutBuffer = ''

      proc.stdout.on('data', (data: Buffer) => {
        stdoutBuffer += data.toString()
        const lines = stdoutBuffer.split('\n')
        // Keep the last incomplete line in the buffer
        stdoutBuffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.trim()) continue
          // Forward raw line to onLog callback
          if (options.onLog) {
            options.onLog(line)
          }
          try {
            const msg: PythonMessage = JSON.parse(line)
            if (msg.type === 'progress' && options.onData) {
              options.onData(msg)
            } else if (msg.type === 'result') {
              resultData = msg
            } else if (msg.type === 'log') {
              const win = getMainWindow()
              if (win && !win.isDestroyed()) {
                win.webContents.send('strategy:log', {
                  level: msg.level || 'info',
                  message: msg.message || '',
                  timestamp: msg.timestamp || new Date().toISOString()
                })
              }
            }
          } catch {
            const win = getMainWindow()
            if (win && !win.isDestroyed()) {
              win.webContents.send('python:log', {
                source: scriptName,
                message: line
              })
            }
          }
        }
      })

      proc.stderr.on('data', (data: Buffer) => {
        const msg = data.toString().trim()
        errorOutput += msg + '\n'
        if (options.onError) {
          options.onError(msg)
        }
        // 向渲染进程推送 Python 日志
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('python:log', {
            source: scriptName,
            message: msg
          })
        }
      })

      proc.on('close', (code) => {
        this.processes.delete(processKey)
        // Flush remaining buffer
        if (stdoutBuffer.trim()) {
          try {
            const msg: PythonMessage = JSON.parse(stdoutBuffer)
            if (msg.type === 'result') {
              resultData = msg
            }
          } catch { /* ignore */ }
        }
        if (code === 0) {
          resolve(resultData)
        } else {
          reject(new Error(`Python 脚本 ${scriptName} 退出，code=${code}\n${errorOutput}`))
        }
      })

      proc.on('error', (err) => {
        this.processes.delete(processKey)
        reject(err)
      })

      // 超时处理
      if (options.timeout && options.timeout > 0) {
        setTimeout(() => {
          if (this.processes.has(processKey)) {
            proc.kill()
            this.processes.delete(processKey)
            reject(new Error(`Python 脚本 ${scriptName} 执行超时`))
          }
        }, options.timeout)
      }
    })
  }

  /** 终止指定脚本的所有进程 */
  kill(scriptName: string): void {
    for (const [key, proc] of this.processes.entries()) {
      if (key.startsWith(scriptName)) {
        proc.kill()
        this.processes.delete(key)
      }
    }
  }

  /** 终止所有 Python 进程 */
  killAll(): void {
    for (const [, proc] of this.processes.entries()) {
      proc.kill()
    }
    this.processes.clear()
  }
}

/** 全局 PythonBridge 实例 */
export const pythonBridge = new PythonBridge()
