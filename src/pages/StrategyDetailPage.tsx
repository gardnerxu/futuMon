import React, { useEffect, useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  Box,
  Button,
  Typography,
  Card,
  CardContent,
  Grid,
  Chip,
  Divider,
  IconButton,
  Tooltip,
  Snackbar,
  Alert,
  Tabs,
  Tab,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction
} from '@mui/material'
import {
  ArrowBack as BackIcon,
  PlayArrow as PlayIcon,
  Pause as PauseIcon,
  Refresh as RefreshIcon,
  FolderOpen as FolderIcon,
  Save as SaveIcon,
  BookmarkAdd as TagIcon,
  Restore as RestoreIcon,
  Visibility as ViewIcon
} from '@mui/icons-material'
import SignalLog from '../components/SignalLog'
import { useStrategy } from '../hooks/useIpc'
import type { Strategy } from '../types'

/** 获取 preload API */
function getApi() {
  return (window as unknown as { api: Record<string, (...args: unknown[]) => Promise<unknown>> }).api
}

/** 版本信息 */
interface VersionInfo {
  id: string
  label: string
  timestamp: string
  date: string
}

/** 策略详情页面 */
const StrategyDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { currentStrategy, signals, log, loading, fetchDetail, toggle, openFolder, fetchSignals, fetchLog } = useStrategy()

  // Tab 状态
  const [tabIndex, setTabIndex] = useState(0)

  // 代码编辑器状态
  const [sourceCode, setSourceCode] = useState('')
  const [originalCode, setOriginalCode] = useState('')
  const [codeLoading, setCodeLoading] = useState(false)
  const [codeDirty, setCodeDirty] = useState(false)

  // 版本管理状态
  const [versions, setVersions] = useState<VersionInfo[]>([])
  const [tagDialogOpen, setTagDialogOpen] = useState(false)
  const [tagLabel, setTagLabel] = useState('')
  const [viewVersionContent, setViewVersionContent] = useState<string | null>(null)
  const [viewVersionLabel, setViewVersionLabel] = useState('')

  // 提示
  const [snackOpen, setSnackOpen] = useState(false)
  const [snackMsg, setSnackMsg] = useState('')
  const [snackSeverity, setSnackSeverity] = useState<'success' | 'info' | 'error'>('info')

  const showSnack = (msg: string, severity: 'success' | 'info' | 'error' = 'info') => {
    setSnackMsg(msg)
    setSnackSeverity(severity)
    setSnackOpen(true)
  }

  // 加载策略信息
  useEffect(() => {
    if (id) {
      fetchDetail(id)
      fetchSignals(id)
      fetchLog(id)
    }
  }, [id, fetchDetail, fetchSignals, fetchLog])

  // 加载源码
  const loadSource = useCallback(async () => {
    if (!id) return
    setCodeLoading(true)
    try {
      const result = await getApi().strategyReadSource(id) as { content: string; exists: boolean }
      if (result.exists) {
        setSourceCode(result.content)
        setOriginalCode(result.content)
        setCodeDirty(false)
      } else {
        setSourceCode('# main.py 文件不存在')
        setOriginalCode('')
      }
    } catch {
      showSnack('读取源码失败', 'error')
    } finally {
      setCodeLoading(false)
    }
  }, [id])

  // 加载版本列表
  const loadVersions = useCallback(async () => {
    if (!id) return
    try {
      const result = await getApi().strategyVersionList(id) as VersionInfo[]
      setVersions(result)
    } catch { /* ignore */ }
  }, [id])

  // Tab 切换时加载对应数据
  useEffect(() => {
    if (tabIndex === 1) {
      loadSource()
    } else if (tabIndex === 2) {
      loadVersions()
    }
  }, [tabIndex, loadSource, loadVersions])

  // 保存源码
  const handleSave = async () => {
    if (!id) return
    try {
      await getApi().strategyWriteSource(id, sourceCode)
      setOriginalCode(sourceCode)
      setCodeDirty(false)
      showSnack('保存成功', 'success')
    } catch {
      showSnack('保存失败', 'error')
    }
  }

  // 创建版本标签
  const handleCreateTag = async () => {
    if (!id || !tagLabel.trim()) return
    try {
      const result = await getApi().strategyVersionCreate(id, tagLabel.trim()) as { success: boolean; error?: string }
      if (result.success) {
        showSnack(`版本 "${tagLabel}" 已创建`, 'success')
        setTagDialogOpen(false)
        setTagLabel('')
        loadVersions()
      } else {
        showSnack(result.error || '创建失败', 'error')
      }
    } catch {
      showSnack('创建版本失败', 'error')
    }
  }

  // 恢复版本
  const handleRestore = async (versionId: string, label: string) => {
    if (!id) return
    if (!confirm(`确定恢复到版本 "${label}"？当前未保存的修改将丢失。`)) return
    try {
      const result = await getApi().strategyVersionRestore(id, versionId) as { success: boolean; content?: string; error?: string }
      if (result.success && result.content) {
        setSourceCode(result.content)
        setOriginalCode(result.content)
        setCodeDirty(false)
        setTabIndex(1) // 切到编辑器
        showSnack(`已恢复到版本 "${label}"`, 'success')
      } else {
        showSnack(result.error || '恢复失败', 'error')
      }
    } catch {
      showSnack('恢复失败', 'error')
    }
  }

  // 查看版本内容
  const handleViewVersion = async (versionId: string, label: string) => {
    if (!id) return
    try {
      const result = await getApi().strategyVersionGetContent(id, versionId) as { content: string; exists: boolean }
      if (result.exists) {
        setViewVersionContent(result.content)
        setViewVersionLabel(label)
      } else {
        showSnack('版本快照不存在', 'error')
      }
    } catch {
      showSnack('读取版本失败', 'error')
    }
  }

  // 代码变化
  const handleCodeChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newCode = e.target.value
    setSourceCode(newCode)
    setCodeDirty(newCode !== originalCode)
  }

  // 切换策略启停
  const handleToggle = async () => {
    if (!id || !currentStrategy) return
    try {
      await toggle(id, currentStrategy.status !== 'running')
      fetchDetail(id)
      showSnack(currentStrategy.status === 'running' ? '策略已暂停' : '策略已启动')
    } catch (err) {
      showSnack('操作失败: ' + (err as Error).message, 'error')
    }
  }

  // 刷新
  const handleRefresh = () => {
    if (id) {
      fetchDetail(id)
      fetchSignals(id)
      fetchLog(id)
    }
  }

  if (!currentStrategy && !loading) {
    return (
      <Box sx={{ textAlign: 'center', py: 8 }}>
        <Typography variant="h6" color="text.secondary">策略不存在</Typography>
        <Button sx={{ mt: 2 }} onClick={() => navigate('/strategy')}>返回策略列表</Button>
      </Box>
    )
  }

  const strategy: Strategy = currentStrategy || {
    id: id || '',
    name: '加载中...',
    folder: '',
    status: 'stopped',
    lastRun: null,
    lastSignal: null,
    config: { enabled: false, symbols: [], params: {} }
  }

  const statusLabelMap: Record<Strategy['status'], string> = {
    running: '运行中',
    paused: '已暂停',
    stopped: '已停止',
    error: '错误'
  }

  return (
    <Box>
      {/* 顶部导航 */}
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
        <IconButton onClick={() => navigate('/strategy')} sx={{ mr: 1 }}>
          <BackIcon />
        </IconButton>
        <Typography variant="h5" sx={{ fontWeight: 700, flexGrow: 1 }}>
          {strategy.name}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Tooltip title="刷新">
            <IconButton onClick={handleRefresh}><RefreshIcon /></IconButton>
          </Tooltip>
          <Button
            variant="contained"
            startIcon={strategy.status === 'running' ? <PauseIcon /> : <PlayIcon />}
            onClick={handleToggle}
            color={strategy.status === 'running' ? 'warning' : 'success'}
            size="small"
          >
            {strategy.status === 'running' ? '暂停' : '启动'}
          </Button>
        </Box>
      </Box>

      {/* Tab 导航 */}
      <Tabs value={tabIndex} onChange={(_, v) => setTabIndex(v)} sx={{ mb: 2 }}>
        <Tab label="概览" />
        <Tab label={codeDirty ? '代码编辑 ●' : '代码编辑'} />
        <Tab label="版本历史" />
      </Tabs>

      {/* Tab 0: 概览 */}
      {tabIndex === 0 && (
        <Grid container spacing={3}>
          <Grid item xs={12} md={6}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>策略信息</Typography>
                <Divider sx={{ mb: 2 }} />
                <Box sx={{ display: 'grid', gap: 1.5 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography variant="body2" color="text.secondary">状态</Typography>
                    <Chip
                      label={statusLabelMap[strategy.status]}
                      color={strategy.status === 'running' ? 'success' : strategy.status === 'error' ? 'error' : 'default'}
                      size="small"
                    />
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography variant="body2" color="text.secondary">策略 ID</Typography>
                    <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{strategy.id}</Typography>
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography variant="body2" color="text.secondary">目录</Typography>
                    <Tooltip title="打开目录">
                      <IconButton size="small" onClick={() => id && openFolder(id)}>
                        <FolderIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography variant="body2" color="text.secondary">最近运行</Typography>
                    <Typography variant="body2">
                      {strategy.lastRun ? new Date(strategy.lastRun).toLocaleString('zh-CN') : '未运行'}
                    </Typography>
                  </Box>
                </Box>
              </CardContent>
            </Card>
          </Grid>

          <Grid item xs={12} md={6}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>信号记录</Typography>
                <Divider sx={{ mb: 2 }} />
                <SignalLog signals={signals} maxHeight={300} />
              </CardContent>
            </Card>
          </Grid>

          <Grid item xs={12}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>运行日志</Typography>
                <Divider sx={{ mb: 2 }} />
                <Box
                  sx={{
                    bgcolor: 'grey.900', borderRadius: 1, p: 2,
                    fontFamily: 'monospace', fontSize: '0.8rem',
                    maxHeight: 250, overflow: 'auto',
                    whiteSpace: 'pre-wrap', color: 'grey.300'
                  }}
                >
                  {log || '暂无运行日志'}
                </Box>
              </CardContent>
            </Card>
          </Grid>
        </Grid>
      )}

      {/* Tab 1: 代码编辑 */}
      {tabIndex === 1 && (
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="h6">
                main.py
                {codeDirty && <Chip label="未保存" size="small" color="warning" sx={{ ml: 1 }} />}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<TagIcon />}
                  onClick={() => setTagDialogOpen(true)}
                  disabled={codeDirty}
                >
                  打标签
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<SaveIcon />}
                  onClick={handleSave}
                  disabled={!codeDirty}
                >
                  保存
                </Button>
              </Box>
            </Box>
            <Divider sx={{ mb: 2 }} />
            <Box
              component="textarea"
              value={sourceCode}
              onChange={handleCodeChange}
              disabled={codeLoading}
              spellCheck={false}
              sx={{
                width: '100%',
                minHeight: 500,
                fontFamily: '"Fira Code", "JetBrains Mono", "Consolas", monospace',
                fontSize: '13px',
                lineHeight: 1.6,
                p: 2,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                bgcolor: 'grey.900',
                color: 'grey.100',
                resize: 'vertical',
                outline: 'none',
                tabSize: 4,
                '&:focus': {
                  borderColor: 'primary.main',
                },
              }}
            />
            <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
              提示：保存后代码即生效。建议在保存前先"打标签"保留当前版本。
              支持快捷键 Ctrl+S / ⌘S 保存。
            </Typography>
          </CardContent>
        </Card>
      )}

      {/* Tab 2: 版本历史 */}
      {tabIndex === 2 && (
        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="h6">版本历史</Typography>
              <Button
                size="small"
                variant="outlined"
                startIcon={<TagIcon />}
                onClick={() => setTagDialogOpen(true)}
              >
                创建新标签
              </Button>
            </Box>
            <Divider sx={{ mb: 2 }} />
            {versions.length === 0 ? (
              <Box sx={{ textAlign: 'center', py: 4 }}>
                <Typography color="text.secondary">暂无版本记录</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                  在代码编辑器中点击"打标签"可保存当前代码的快照
                </Typography>
              </Box>
            ) : (
              <List>
                {versions.map((v) => (
                  <ListItem key={v.id} divider>
                    <ListItemText
                      primary={v.label}
                      secondary={new Date(v.timestamp).toLocaleString('zh-CN')}
                    />
                    <ListItemSecondaryAction>
                      <Tooltip title="查看">
                        <IconButton size="small" onClick={() => handleViewVersion(v.id, v.label)}>
                          <ViewIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="恢复到此版本">
                        <IconButton size="small" onClick={() => handleRestore(v.id, v.label)}>
                          <RestoreIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </ListItemSecondaryAction>
                  </ListItem>
                ))}
              </List>
            )}
          </CardContent>
        </Card>
      )}

      {/* 打标签对话框 */}
      <Dialog open={tagDialogOpen} onClose={() => setTagDialogOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>创建版本标签</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="版本标签名"
            placeholder="如：v1.0 初始版本、调参优化、加入止损"
            fullWidth
            variant="outlined"
            value={tagLabel}
            onChange={(e) => setTagLabel(e.target.value)}
          />
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            将保存当前 main.py 的完整快照，可随时恢复。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTagDialogOpen(false)}>取消</Button>
          <Button onClick={handleCreateTag} variant="contained" disabled={!tagLabel.trim()}>
            创建
          </Button>
        </DialogActions>
      </Dialog>

      {/* 查看历史版本内容 */}
      <Dialog open={viewVersionContent !== null} onClose={() => setViewVersionContent(null)} maxWidth="md" fullWidth>
        <DialogTitle>版本内容 — {viewVersionLabel}</DialogTitle>
        <DialogContent>
          <Box
            component="pre"
            sx={{
              bgcolor: 'grey.900', color: 'grey.100', p: 2, borderRadius: 1,
              fontFamily: 'monospace', fontSize: '12px', lineHeight: 1.5,
              maxHeight: 500, overflow: 'auto', whiteSpace: 'pre-wrap',
            }}
          >
            {viewVersionContent}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setViewVersionContent(null)}>关闭</Button>
        </DialogActions>
      </Dialog>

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

export default StrategyDetailPage
