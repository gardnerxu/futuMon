/**
 * FutureMon 启动脚本
 * 
 * 修复 ELECTRON_RUN_AS_NODE 环境变量问题：
 * 当 Electron 应用（如 WorkBuddy/VS Code）spawn 子进程时，会自动设置
 * ELECTRON_RUN_AS_NODE=1，导致子进程中的 Electron 以纯 Node.js 模式运行，
 * require('electron') 返回路径字符串而非 API 对象。
 * 
 * 这个脚本在启动 Electron 前清除该变量，确保 Electron 主进程正常初始化。
 */
const { spawn } = require('child_process')
const path = require('path')

// 清除 ELECTRON_RUN_AS_NODE，防止 Electron 以 Node 模式运行
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE

// 获取 electron 可执行文件路径
const electronPath = require('electron')

// 启动 Electron
const args = process.argv.slice(2)
const entry = args[0] || '.'

const child = spawn(electronPath, [entry, ...args.slice(1)], {
  env,
  stdio: 'inherit'
})

child.on('close', (code) => {
  process.exit(code ?? 0)
})
