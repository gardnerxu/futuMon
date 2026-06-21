import React, { useEffect, useState } from 'react'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  TextField,
  Grid,
  Divider,
  Snackbar,
  Alert,
  MenuItem,
  Select,
  InputLabel,
  FormControl,
  Switch,
  FormControlLabel
} from '@mui/material'
import {
  Save as SaveIcon,
  FolderOpen as FolderIcon,
  Notifications as NotificationIcon,
  OpenInNew as OpenInNewIcon
} from '@mui/icons-material'
import { useConfig } from '../hooks/useIpc'
import type { AppConfig, NotificationConfig } from '../types'

/** 系统设置页面 */
const SettingsPage: React.FC = () => {
  const { config, loading, fetchConfig, saveConfig } = useConfig()

  const [form, setForm] = useState<Partial<AppConfig>>({})
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')

  useEffect(() => {
    fetchConfig()
  }, [fetchConfig])

  useEffect(() => {
    if (config) {
      setForm({
        tushareToken: config.tushareToken,
        dataPath: config.dataPath,
        pythonPath: config.pythonPath,
        schedulerInterval: config.schedulerInterval,
        realtimeSource: config.realtimeSource,
        logDir: config.logDir,
        dataStartDate: config.dataStartDate,
        fridayRealtime: config.fridayRealtime,
        notification: config.notification
      })
    }
  }, [config])

  /** 保存配置 */
  const handleSave = async () => {
    try {
      await saveConfig(form)
      setSnackMsg('配置已保存')
      setSnackOpen(true)
    } catch (err) {
      setSnackMsg('保存失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 更新表单字段 */
  const updateField = (key: keyof AppConfig, value: string | number) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  /** 更新通知配置子字段 */
  const updateNotification = (key: keyof NotificationConfig, value: string | number | boolean) => {
    setForm((prev) => ({
      ...prev,
      notification: { ...prev.notification!, [key]: value }
    }))
  }

  /** 浏览选择目录 */
  const browseDirectory = async (field: keyof AppConfig) => {
    const currentPath = (form[field] as string) || ''
    const selected = await window.api.dialogOpenDirectory('选择目录', currentPath)
    if (selected) {
      setForm((prev) => ({ ...prev, [field]: selected }))
    }
  }

  /** 在文件管理器中打开目录 */
  const openDirectory = async (path: string) => {
    if (path) {
      await window.api.shellOpenPath(path)
    }
  }

  return (
    <Box>
      {/* 顶部 */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            系统设置
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            配置应用参数和数据源
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<SaveIcon />}
          onClick={handleSave}
          size="small"
        >
          保存设置
        </Button>
      </Box>

      <Grid container spacing={3}>
        {/* 数据源配置 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>数据源配置</Typography>
              <Divider sx={{ mb: 2 }} />

              <TextField
                label="Tushare Token"
                placeholder="输入你的 Tushare API Token"
                value={form.tushareToken || ''}
                onChange={(e) => updateField('tushareToken', e.target.value)}
                fullWidth
                size="small"
                type="password"
                sx={{ mb: 2 }}
                helperText="在 tushare.pro 注册获取"
              />

              <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                <InputLabel>实时数据源</InputLabel>
                <Select
                  label="实时数据源"
                  value={form.realtimeSource || 'eastmoney'}
                  onChange={(e) => updateField('realtimeSource', e.target.value)}
                >
                  <MenuItem value="eastmoney">东方财富</MenuItem>
                  <MenuItem value="sina">新浪财经</MenuItem>
                </Select>
              </FormControl>

              <TextField
                label="数据起始日期"
                type="date"
                value={form.dataStartDate || '2015-01-01'}
                onChange={(e) => updateField('dataStartDate', e.target.value)}
                fullWidth
                size="small"
                InputLabelProps={{ shrink: true }}
                helperText="下载数据时使用的起始日期，如 2015-01-01"
              />
            </CardContent>
          </Card>
        </Grid>

        {/* 路径配置 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>路径配置</Typography>
              <Divider sx={{ mb: 2 }} />

              <TextField
                label="数据存储路径"
                placeholder="数据文件存储目录"
                value={form.dataPath || ''}
                onChange={(e) => updateField('dataPath', e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                InputProps={{
                  startAdornment: <FolderIcon sx={{ mr: 1, color: 'text.secondary' }} />,
                  endAdornment: (
                    <Box sx={{ display: 'flex', gap: 0.5, ml: 1 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => browseDirectory('dataPath')}
                        sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: '0.7rem' }}
                      >
                        浏览
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={!form.dataPath}
                        onClick={() => openDirectory(form.dataPath!)}
                        sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: '0.7rem' }}
                      >
                        <OpenInNewIcon sx={{ fontSize: 14 }} />
                      </Button>
                    </Box>
                  )
                }}
                helperText="历史数据、实时缓存、账户数据的存储目录"
              />

              <TextField
                label="Python 路径"
                placeholder="Python 可执行文件路径"
                value={form.pythonPath || ''}
                onChange={(e) => updateField('pythonPath', e.target.value)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                helperText="如：python 或 C:\Python313\python.exe"
              />

              <TextField
                label="日志目录"
                placeholder="日志文件存储目录（留空使用默认目录）"
                value={form.logDir || ''}
                onChange={(e) => updateField('logDir', e.target.value)}
                fullWidth
                size="small"
                InputProps={{
                  startAdornment: <FolderIcon sx={{ mr: 1, color: 'text.secondary' }} />,
                  endAdornment: (
                    <Box sx={{ display: 'flex', gap: 0.5, ml: 1 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={() => browseDirectory('logDir')}
                        sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: '0.7rem' }}
                      >
                        浏览
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={!form.logDir}
                        onClick={() => openDirectory(form.logDir!)}
                        sx={{ minWidth: 'auto', px: 1, py: 0.25, fontSize: '0.7rem' }}
                      >
                        <OpenInNewIcon sx={{ fontSize: 14 }} />
                      </Button>
                    </Box>
                  )
                }}
                helperText="各模块日志文件存储目录，留空则使用应用数据目录下的 logs"
              />
            </CardContent>
          </Card>
        </Grid>

        {/* 调度器配置 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>调度器配置</Typography>
              <Divider sx={{ mb: 2 }} />

              <TextField
                label="调度间隔（秒）"
                type="number"
                value={form.schedulerInterval || 60}
                onChange={(e) => updateField('schedulerInterval', Number(e.target.value) || 60)}
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                helperText="策略调度器执行间隔，建议 60 秒"
                inputProps={{ min: 10, max: 3600 }}
              />
            </CardContent>
          </Card>
        </Grid>

        {/* 周五实时采集配置 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>周五实时采集</Typography>
              <Divider sx={{ mb: 2 }} />

              <FormControlLabel
                control={
                  <Switch
                    checked={form.fridayRealtime?.enabled ?? true}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        fridayRealtime: { ...prev.fridayRealtime!, enabled: e.target.checked }
                      }))
                    }
                  />
                }
                label="启用周五实时采集"
                sx={{ mb: 2 }}
              />

              <TextField
                label="开始时间"
                placeholder="HH:mm"
                value={form.fridayRealtime?.startTime ?? '14:00'}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    fridayRealtime: { ...prev.fridayRealtime!, startTime: e.target.value }
                  }))
                }
                fullWidth
                size="small"
                sx={{ mb: 2 }}
                helperText="周五实时采集开始时间，格式 HH:mm"
                disabled={!form.fridayRealtime?.enabled}
              />

              <TextField
                label="采集间隔（分钟）"
                type="number"
                value={form.fridayRealtime?.interval ?? 10}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    fridayRealtime: { ...prev.fridayRealtime!, interval: Number(e.target.value) || 10 }
                  }))
                }
                fullWidth
                size="small"
                helperText="两次采集之间的间隔时间（分钟）"
                inputProps={{ min: 1, max: 60 }}
                disabled={!form.fridayRealtime?.enabled}
              />
            </CardContent>
          </Card>
        </Grid>

        {/* 信号通知配置 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                <NotificationIcon sx={{ mr: 1 }} />
                <Typography variant="h6">信号通知</Typography>
              </Box>
              <Divider sx={{ mb: 2 }} />

              <FormControlLabel
                control={
                  <Switch
                    checked={form.notification?.enabled ?? false}
                    onChange={(e) => updateNotification('enabled', e.target.checked)}
                  />
                }
                label="启用信号通知"
                sx={{ mb: 2 }}
              />

              <FormControl fullWidth size="small" sx={{ mb: 2 }}>
                <InputLabel>通知方式</InputLabel>
                <Select
                  label="通知方式"
                  value={form.notification?.type || 'webhook'}
                  onChange={(e) => updateNotification('type', e.target.value)}
                  disabled={!form.notification?.enabled}
                >
                  <MenuItem value="webhook">Webhook</MenuItem>
                  <MenuItem value="bark">Bark (iOS)</MenuItem>
                  <MenuItem value="serverchan">Server酱</MenuItem>
                </Select>
              </FormControl>

              {form.notification?.type === 'webhook' && (
                <TextField
                  label="Webhook URL"
                  placeholder="https://example.com/webhook"
                  value={form.notification?.url || ''}
                  onChange={(e) => updateNotification('url', e.target.value)}
                  fullWidth
                  size="small"
                  sx={{ mb: 2 }}
                  disabled={!form.notification?.enabled}
                  helperText="策略信号将 POST 到此 URL"
                />
              )}

              {form.notification?.type === 'bark' && (
                <TextField
                  label="Bark Key"
                  placeholder="你的 Bark 设备 Key"
                  value={form.notification?.barkKey || ''}
                  onChange={(e) => updateNotification('barkKey', e.target.value)}
                  fullWidth
                  size="small"
                  sx={{ mb: 2 }}
                  disabled={!form.notification?.enabled}
                  helperText="Bark 推送服务的设备 Key"
                />
              )}

              {form.notification?.type === 'serverchan' && (
                <TextField
                  label="Server酱 SendKey"
                  placeholder="你的 Server酱 SendKey"
                  value={form.notification?.serverChanKey || ''}
                  onChange={(e) => updateNotification('serverChanKey', e.target.value)}
                  fullWidth
                  size="small"
                  sx={{ mb: 2 }}
                  disabled={!form.notification?.enabled}
                  helperText="Server酱推送服务的 SendKey"
                />
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* 关于 */}
        <Grid item xs={12} md={6}>
          <Card>
            <CardContent>
              <Typography variant="h6" sx={{ mb: 2 }}>关于</Typography>
              <Divider sx={{ mb: 2 }} />

              <Box sx={{ display: 'grid', gap: 1 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">应用名称</Typography>
                  <Typography variant="body2">FutureMon</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">版本</Typography>
                  <Typography variant="body2" className="font-mono-num">0.1.0</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">技术栈</Typography>
                  <Typography variant="body2">Electron + React + Python</Typography>
                </Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="text.secondary">构建工具</Typography>
                  <Typography variant="body2">electron-vite</Typography>
                </Box>
              </Box>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* 提示消息 */}
      <Snackbar
        open={snackOpen}
        autoHideDuration={3000}
        onClose={() => setSnackOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackOpen(false)} severity="success" sx={{ width: '100%' }}>
          {snackMsg}
        </Alert>
      </Snackbar>
    </Box>
  )
}

export default SettingsPage
