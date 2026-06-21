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
  Stack,
  Checkbox
} from '@mui/material'
import {
  CloudDownload as DownloadIcon,
  Refresh as RefreshIcon,
  Schedule as ScheduleIcon,
  PlayArrow as PlayIcon
} from '@mui/icons-material'
import DataOverviewPanel from '../components/DataOverview'
import StockTable, { StockDetailDialog } from '../components/StockTable'
import type { StockDetailData } from '../components/StockTable'
import { useData } from '../hooks/useIpc'
import type { DataMaintenanceConfig, StockOverview } from '../types'

/** 数据维护页面 */
const DataPage: React.FC = () => {
  const {
    overview,
    stocks,
    loading,
    progress,
    fetchOverview,
    fetchStocks,
    getStockDetail,
    updateHistory,
    downloadRange,
    downloadActive,
    refresh,
    getMaintenanceConfig,
    setMaintenanceConfig,
    triggerMaintenance
  } = useData()

  // 日期范围（留空则使用应用配置的默认起始日期）
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  // 重新下载选项
  const [forceRedownload, setForceRedownload] = useState(false)

  // 操作中状态
  const [refreshing, setRefreshing] = useState(false)
  const [downloading, setDownloading] = useState(false)

  // 股票详情弹窗
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailSymbol, setDetailSymbol] = useState('')
  const [detailStock, setDetailStock] = useState<StockOverview | null>(null)
  const [detailData, setDetailData] = useState<StockDetailData | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // 提示消息
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')
  const [snackSeverity, setSnackSeverity] = useState<'success' | 'error' | 'info' | 'warning'>('info')

  // 定时维护本地状态
  const [localConfig, setLocalConfig] = useState<DataMaintenanceConfig>({
    enabled: false,
    dailyTime: '18:00',
    weeklyBasicRefresh: true,
    weeklyFinancialRefresh: true,
    weeklyCalendarRefresh: true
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

  /** 刷新：同步股票列表，扫描本地数据，更新概况与完整性信息 */
  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await refresh()
      // 重新拉取概况和股票列表（强制跳过缓存）
      await Promise.all([fetchOverview(true), fetchStocks(true)])
      showSnack('已同步股票列表并刷新数据状态', 'success')
    } catch (err) {
      showSnack('刷新失败: ' + (err as Error).message, 'error')
    } finally {
      setRefreshing(false)
    }
  }

  /** 下载：指定日期范围 / 增量补齐 / 强制重下 */
  const handleDownload = async () => {
    setDownloading(true)
    try {
      const hasRange = startDate.trim() !== '' || endDate.trim() !== ''
      if (hasRange) {
        const s = startDate.trim() || '20150101'
        const e = endDate.trim() || new Date().toISOString().slice(0, 10).replace(/-/g, '')
        await downloadRange(s, e)
        showSnack(`按日期范围 ${s} ~ ${e} 下载任务已启动，请等待进度条完成`, 'info')
      } else {
        await updateHistory({ forceRedownload })
        const tip = forceRedownload
          ? '重新下载任务已启动，将清空本地数据并重新下载'
          : '增量下载任务已启动，将补齐缺失数据'
        showSnack(tip, 'info')
      }
      // 数据概况将在 downloadActive 变为 false 时由 hook 自动刷新
    } catch (err) {
      showSnack('下载失败: ' + (err as Error).message, 'error')
    } finally {
      setDownloading(false)
    }
  }

  /** 点击股票查看详情 */
  const handleStockClick = async (symbol: string) => {
    setDetailSymbol(symbol)
    setDetailStock(stocks.find((s) => s.symbol === symbol) || null)
    setDetailOpen(true)
    setDetailLoading(true)
    try {
      const detail = await getStockDetail(symbol) as unknown as StockDetailData
      setDetailData(detail)
    } catch {
      setDetailData(null)
    } finally {
      setDetailLoading(false)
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
        fetchOverview(true)
        fetchStocks(true)
      }, 5000)
    } catch (err) {
      showSnack('触发维护失败: ' + (err as Error).message, 'error')
    }
  }

  // 缺失统计（从 overview 中聚合）
  const missingCount = overview?.missingStats?.length || 0

  return (
    <Box>
      {/* 顶部标题 */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          数据维护
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          管理历史行情数据，查看完整性，配置定时维护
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
          {(downloadActive || (progress && progress.total > 0)) && (
            <Box sx={{ mb: 2 }}>
              {progress && progress.total > 0 ? (
                <LinearProgress
                  variant="determinate"
                  value={(progress.current / progress.total) * 100}
                />
              ) : (
                <LinearProgress variant="indeterminate" />
              )}
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5 }}>
                {progress?.message || '正在处理...'}
                {progress && progress.total > 0 && ` (${progress.current}/${progress.total})`}
              </Typography>
            </Box>
          )}

          {/* 日期范围（可选）——留空则按应用配置的默认起始日期做增量下载 */}
          <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
            <TextField
              label="起始日期"
              type="date"
              size="small"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              InputLabelProps={{ shrink: true }}
              inputProps={{ max: endDate || undefined }}
              sx={{ width: 160 }}
              helperText="留空使用默认"
            />
            <TextField
              label="结束日期"
              type="date"
              size="small"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              InputLabelProps={{ shrink: true }}
              inputProps={{ min: startDate || undefined }}
              sx={{ width: 160 }}
              helperText="留空到今天"
            />
            {(startDate || endDate) && (
              <Button
                size="small"
                variant="text"
                onClick={() => { setStartDate(''); setEndDate('') }}
                sx={{ alignSelf: 'center', mt: -1 }}
              >
                清除
              </Button>
            )}
          </Stack>

          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={handleRefresh}
              disabled={refreshing || downloading}
              size="small"
            >
              {refreshing ? '刷新中...' : '刷新'}
            </Button>

            <Button
              variant="contained"
              startIcon={<DownloadIcon />}
              onClick={handleDownload}
              disabled={refreshing || downloading || downloadActive}
              size="small"
              color={forceRedownload ? 'warning' : 'primary'}
            >
              {downloading || downloadActive
                ? '下载中...'
                : (startDate || endDate)
                  ? '按日期下载'
                  : forceRedownload
                    ? '重新下载'
                    : '下载'}
            </Button>

            <FormControlLabel
              control={
                <Checkbox
                  checked={forceRedownload}
                  onChange={(e) => setForceRedownload(e.target.checked)}
                  size="small"
                  disabled={!!(startDate || endDate)}
                />
              }
              label="重新下载（清空本地后重下）"
              sx={{ ml: 0 }}
            />
          </Stack>

          <Typography variant="caption" color="text.secondary" sx={{ mt: 1.5, display: 'block' }}>
            刷新：同步股票列表 + 扫描本地数据并更新完整性信息（不下载行情）。
            下载：指定日期范围时按范围下载；不指定时对本地已有股票做增量补齐；勾选"重新下载"后将清空本地数据后重下。
          </Typography>

          {/* 缺失提示 */}
          {missingCount > 0 && (
            <Box sx={{ mt: 2 }}>
              <Alert severity="warning" sx={{ py: 0.5 }}>
                有 {missingCount} 只股票存在数据缺失，下载会自动补齐。
              </Alert>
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
                inputProps={{ step: 300 }}
                disabled={!localConfig.enabled}
                sx={{ width: 140 }}
              />
              <Typography variant="caption" color="text.secondary">
                每天到时间自动补充历史数据到今天
              </Typography>
            </Box>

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

            <FormControlLabel
              control={
                <Switch
                  checked={localConfig.weeklyCalendarRefresh !== false}
                  onChange={(e) => handleConfigChange({ weeklyCalendarRefresh: e.target.checked })}
                  color="primary"
                  disabled={!localConfig.enabled}
                />
              }
              label="每周刷新交易日历（精确缺失日检测依赖此日历，建议保持开启）"
            />

            <Divider />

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

      {/* 底部：股票数据列表 — 可点击查看详情 */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
          股票数据列表
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          点击股票可查看详细数据和完整性报告
        </Typography>
        <StockTable stocks={stocks} loading={loading} onStockClick={handleStockClick} />
      </Box>

      {/* 股票详情弹窗 */}
      <StockDetailDialog
        open={detailOpen}
        symbol={detailSymbol}
        stock={detailStock}
        detail={detailData}
        detailLoading={detailLoading}
        onClose={() => setDetailOpen(false)}
      />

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
