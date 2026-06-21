/**
 * FutureMon 开发模式启动脚本
 * 
 * 修复 ELECTRON_RUN_AS_NODE 环境变量问题后启动 electron-vite dev。
 */
const { spawn } = require('child_process')
const path = require('path')

// 清除会干扰 Electron 的环境变量
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
delete env.NODE_OPTIONS

// 启动 electron-vite dev
const child = spawn('npx', ['electron-vite', 'dev'], {
  env,
  stdio: 'inherit',
  shell: true
})

child.on('close', (code) => {
  process.exit(code ?? 0)
})
