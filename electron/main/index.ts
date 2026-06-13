import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { registerIpcHandlers } from './ipc-handlers'
import { setConfigItem, getConfig, getConfigItem } from './store'
import { dataScheduler } from './data-scheduler'

let mainWindow: BrowserWindow | null = null

/** 创建主窗口 */
function createWindow(): BrowserWindow {
  const isDev = !app.isPackaged

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    title: 'FutureMon',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 开发环境加载 dev server，生产环境加载打包文件
  if (isDev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return mainWindow
}

/** 获取主窗口实例 */
export function getMainWindow(): BrowserWindow | null {
  return mainWindow
}

app.whenReady().then(() => {
  const isDev = !app.isPackaged

  // 设置应用用户模型 ID（Windows）
  if (process.platform === 'win32') {
    app.setAppUserModelId(isDev ? process.execPath : 'com.futuremon')
  }

  // 确保 dataPath 默认值指向 userData 目录（在 app ready 之后才能调用 getPath）
  const config = getConfig()
  if (!config.dataPath) {
    setConfigItem('dataPath', join(app.getPath('userData'), 'data'))
  }

  createWindow()
  registerIpcHandlers()

  // 如果定时维护已启用，自动启动数据调度器
  const maintenanceConfig = getConfigItem('dataMaintenance')
  if (maintenanceConfig.enabled) {
    dataScheduler.start()
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
