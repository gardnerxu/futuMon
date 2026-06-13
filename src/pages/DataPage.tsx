import React, { useEffect, useState } from 'react'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  LinearProgress,
  TextField,
  Switch,
  FormControlLabel,
  Snackbar,
  Alert,
  Divider,
  Stack
} from '@mui/material'
import {
  CloudDownload as DownloadIcon,
  Refresh as RefreshIcon,
  CheckCircle as CheckIcon,
  Schedule as ScheduleIcon,
  PlayArrow as PlayIcon
} from '@mui/icons-material'
import DataOverviewPanel from '../components/DataOverview'
import StockTable from '../components/StockTable'
import { useData } from '../hooks/useIpc'
import type { DataMaintenanceConfig } from '../types'

/** 数据维护页面 */
const DataPage: React.FC = () => {
  const {
    overview,
    stocks,
    loading,
    progress,
    maintenanceConfig,
    fetchOverview,
    fetchStocks,
    checkIntegrity,
    updateHistory,
    downloadRange,
    getMaintenanceConfig,
    setMaintenanceConfig,
    triggerMaintenance
  } = useData()

  // 日期范围下载状态
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')

  // 完整性检查结果
  const [integrityResult, setIntegrityResult] = useState<Record<string, string[]> | null>(null)

  // 提示消息
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')
  const [snackSeverity, setSnackSeverity] = useState<'success' | 'error' | 'info' | 'warning'>('info')

  // 定时维护本地状态
  const [localConfig, setLocalConfig] = useState<DataMaintenanceConfig>({
    enabled: false,
    dailyTime: '18:00',
    weeklyBasicRefresh: true,
    weeklyFinancialRefresh: true
  })

  // 初始化加载
  useEffect(() => {
    fetchOverview()
    fetchStocks()
    getMaintenanceConfig().then((config) => {
      if (config) {
        setLocalConfig(config)
      }
    })
  }, [fetchOverview, fetchStocks, getMaintenanceConfig])

  /** 显示提示消息 */
  const showSnack = (msg: string, severity: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    setSnackMsg(msg)
    setSnackSeverity(severity)
    setSnackOpen(true)
  }

  /** 刷新数据：补充所有股票到今天 */
  const handleRefreshData = async () => {
    try {
      await updateHistory()
      showSnack('数据刷新任务已启动，请等待进度完成', 'info')
      setTimeout(() => {
        fetchOverview()
        fetchStocks()
      }, 5000)
    } catch (err) {
      showSnack('数据刷新失败: ' + (err as Error).message, 'error')
    }
  }

  /** 按日期范围下载 */
  const handleDownloadRange = async () => {
    if (!startDate || !endDate) {
      showSnack('请选择起始日期和截至日期', 'warning')
      return
    }
    if (startDate > endDate) {
      showSnack('起始日期不能晚于截至日期', 'warning')
      return
    }

    try {
      await downloadRange(startDate, endDate)
      showSnack(`正在下载 ${startDate} 至 ${endDate} 的数据`, 'info')
      setTimeout(() => {
        fetchOverview()
        fetchStocks()
      }, 5000)
    } catch (err) {
      showSnack('下载失败: ' + (err as Error).message, 'error')
    }
  }

  /** 检查数据完整性 */
  const handleCheckIntegrity = async () => {
    try {
      const result = await checkIntegrity()
      setIntegrityResult(result.missing)
      if (Object.keys(result.missing).length === 0) {
        showSnack('数据完整性检查通过，无缺失数据', 'success')
      } else {
        showSnack(`发现 ${Object.keys(result.missing).length} 只股票存在数据缺失`, 'warning')
      }
    } catch (err) {
      showSnack('检查失败: ' + (err as Error).message, 'error')
    }
  }

  /** 更新定时维护配置 */
  const handleConfigChange = async (updates: Partial<DataMaintenanceConfig>) => {
    const newConfig = { ...localConfig, ...updates }
    setLocalConfig(newConfig)
    try {
      await setMaintenanceConfig(newConfig)
      showSnack('定时维护配置已保存', 'success')
    } catch (err) {
      showSnack('保存配置失败: ' + (err as Error).message, 'error')
    }
  }

  /** 手动触发一次数据维护 */
  const handleTriggerMaintenance = async () => {
    try {
      await triggerMaintenance()
      showSnack('数据维护任务已触发，请等待完成', 'info')
      setTimeout(() => {
        fetchOverview()
        fetchStocks()
      }, 5000)
    } catch (err) {
      showSnack('触发维护失败: ' + (err as Error).message, 'error')
    }
  }

  return (
    <Box>
      {/* 顶部标题 */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          数据维护
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          管理历史行情数据，检查完整性，配置定时维护
        </Typography>
      </Box>

      {/* 卡片1：数据概况 */}
      <Box sx={{ mb: 3 }}>
        <DataOverviewPanel overview={overview} loading={loading} />
      </Box>

      {/* 卡片2：数据操作区 */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>
            数据操作
          </Typography>

          {/* 进度条 */}
          {progress && progress.total > 0 && (
            <Box sx={{ mb: 2 }}>
              <LinearProgress
                variant="determinate"
                value={(progress.current / progress.total) * 100}
              />
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                {progress.message} ({progress.current}/{progress.total})
              </Typography>
            </Box>
          )}

          <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
            {/* 按日期下载区域 */}
            <Box sx={{ flex: 1 }}>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5 }}>
                按日期下载
              </Typography>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <TextField
                  label="起始日期"
                  type="date"
                  size="small"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  sx={{ width: 180 }}
                />
                <Typography variant="body2" color="text.secondary">
                  至
                </Typography>
                <TextField
                  label="截至日期"
                  type="date"
                  size="small"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  sx={{ width: 180 }}
                />
                <Button
                  variant="contained"
                  startIcon={<DownloadIcon />}
                  onClick={handleDownloadRange}
                  disabled={loading || !startDate || !endDate}
                  size="small"
                >
                  下载
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                下载所有已有股票在指定日期范围内的数据
              </Typography>
            </Box>

            <Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', md: 'block' } }} />
            <Divider sx={{ display: { xs: 'block', md: 'none' } }} />

            {/* 刷新数据 + 完整性检查 */}
            <Box sx={{ flex: 1 }}>
              <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1.5 }}>
                刷新与检查
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  variant="contained"
                  startIcon={<RefreshIcon />}
                  onClick={handleRefreshData}
                  disabled={loading}
                  size="small"
                >
                  刷新数据
                </Button>
                <Button
                  variant="outlined"
                  startIcon={<CheckIcon />}
                  onClick={handleCheckIntegrity}
                  size="small"
                >
                  完整性检查
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                刷新数据：补充所有股票历史数据到今天
              </Typography>
            </Box>
          </Stack>

          {/* 完整性检查结果 */}
          {integrityResult && Object.keys(integrityResult).length > 0 && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle2" color="warning.main" sx={{ mb: 1 }}>
                发现数据缺失:
              </Typography>
              {Object.entries(integrityResult).map(([symbol, dates]) => (
                <Typography key={symbol} variant="body2" color="text.secondary">
                  {symbol}: 缺失 {dates.length} 个交易日
                </Typography>
              ))}
            </Box>
          )}
          {integrityResult && Object.keys(integrityResult).length === 0 && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle2" color="success.main">
                数据完整性检查通过，无缺失数据
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>

      {/* 卡片3：定时维护配置 */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <ScheduleIcon sx={{ mr: 1, color: 'primary.main' }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              定时维护配置
            </Typography>
          </Box>

          <Stack spacing={2}>
            {/* 启用/禁用定时维护 */}
            <FormControlLabel
              control={
                <Switch
                  checked={localConfig.enabled}
                  onChange={(e) => handleConfigChange({ enabled: e.target.checked })}
                  color="primary"
                />
              }
              label="启用定时维护"
            />

            {/* 每日维护时间 */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Typography variant="body2" sx={{ minWidth: 120 }}>
                每日维护时间：
              </Typography>
              <TextField
                type="time"
                size="small"
                value={localConfig.dailyTime}
                onChange={(e) => handleConfigChange({ dailyTime: e.target.value })}
                InputLabelProps={{ shrink: true }}
                inputProps={{ step: 300 }} // 5分钟步进
                disabled={!localConfig.enabled}
                sx={{ width: 140 }}
              />
              <Typography variant="caption" color="text.secondary">
                每天到时间自动补充历史数据到今天
              </Typography>
            </Box>

            {/* 每周刷新基础数据 */}
            <FormControlLabel
              control={
                <Switch
                  checked={localConfig.weeklyBasicRefresh}
                  onChange={(e) => handleConfigChange({ weeklyBasicRefresh: e.target.checked })}
                  color="primary"
                  disabled={!localConfig.enabled}
                />
              }
              label="每周刷新基础数据（股票列表等）"
            />

            {/* 每周刷新财务数据 */}
            <FormControlLabel
              control={
                <Switch
                  checked={localConfig.weeklyFinancialRefresh}
                  onChange={(e) => handleConfigChange({ weeklyFinancialRefresh: e.target.checked })}
                  color="primary"
                  disabled={!localConfig.enabled}
                />
              }
              label="每周刷新财务数据"
            />

            <Divider />

            {/* 手动触发一次 */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Button
                variant="outlined"
                startIcon={<PlayIcon />}
                onClick={handleTriggerMaintenance}
                disabled={loading}
                size="small"
              >
                立即执行一次
              </Button>
              <Typography variant="caption" color="text.secondary">
                立即执行一次数据维护，补充所有股票到今天
              </Typography>
            </Box>
          </Stack>
        </CardContent>
      </Card>

      {/* 底部：股票数据列表 */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
          股票数据列表
        </Typography>
        <StockTable stocks={stocks} loading={loading} />
      </Box>

      {/* 提示消息 */}
      <Snackbar
        open={snackOpen}
        autoHideDuration={3000}
        onClose={() => setSnackOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackOpen(false)} severity={snackSeverity} sx={{ width: '100%' }}>
          {snackMsg}
        </Alert>
      </Snackbar>
    </Box>
  )
}

export default DataPage
