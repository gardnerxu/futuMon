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
  FormControl
} from '@mui/material'
import {
  Save as SaveIcon,
  FolderOpen as FolderIcon
} from '@mui/icons-material'
import { useConfig } from '../hooks/useIpc'
import type { AppConfig } from '../types'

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
        realtimeSource: config.realtimeSource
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
                  startAdornment: <FolderIcon sx={{ mr: 1, color: 'text.secondary' }} />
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
