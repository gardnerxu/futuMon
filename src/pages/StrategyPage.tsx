import React, { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Box,
  Button,
  Typography,
  Grid,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Snackbar,
  Alert,
  IconButton
} from '@mui/material'
import { Add as AddIcon, Delete as DeleteIcon } from '@mui/icons-material'
import StrategyCard from '../components/StrategyCard'
import { useStrategy } from '../hooks/useIpc'

/** 策略管理页面 */
const StrategyPage: React.FC = () => {
  const navigate = useNavigate()
  const { strategies, loading, fetchList, create, toggle, remove } = useStrategy()
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false)
  const [deleteTarget, setDeleteTarget] = React.useState<{ id: string; name: string } | null>(null)
  const [newName, setNewName] = React.useState('')
  const [newFolder, setNewFolder] = React.useState('')
  const [snackOpen, setSnackOpen] = React.useState(false)
  const [snackMsg, setSnackMsg] = React.useState('')

  useEffect(() => {
    fetchList()
  }, [fetchList])

  /** 创建新策略 */
  const handleCreate = async () => {
    if (!newName.trim()) return

    try {
      await create(newName.trim(), newFolder.trim() || newName.trim())
      setCreateDialogOpen(false)
      setNewName('')
      setNewFolder('')
      setSnackMsg('策略创建成功')
      setSnackOpen(true)
      fetchList()
    } catch (err) {
      setSnackMsg('创建失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 切换策略启停 */
  const handleToggle = async (id: string, enabled: boolean) => {
    try {
      await toggle(id, enabled)
      fetchList()
    } catch (err) {
      setSnackMsg('操作失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 删除策略 */
  const handleDelete = async () => {
    if (!deleteTarget) return

    try {
      const success = await remove(deleteTarget.id)
      if (success) {
        setSnackMsg(`策略 "${deleteTarget.name}" 已删除`)
      } else {
        setSnackMsg('删除失败：策略不存在')
      }
      setSnackOpen(true)
      setDeleteDialogOpen(false)
      setDeleteTarget(null)
      fetchList()
    } catch (err) {
      setSnackMsg('删除失败: ' + (err as Error).message)
      setSnackOpen(true)
    }
  }

  /** 确认删除 */
  const confirmDelete = (id: string, name: string) => {
    setDeleteTarget({ id, name })
    setDeleteDialogOpen(true)
  }

  /** 查看策略详情 */
  const handleClick = (id: string) => {
    navigate(`/strategy/${id}`)
  }

  return (
    <Box>
      {/* 顶部操作栏 */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700 }}>
            策略管理
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            管理交易策略，查看策略状态和信号
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => setCreateDialogOpen(true)}
          size="small"
        >
          新建策略
        </Button>
      </Box>

      {/* 策略卡片网格 */}
      {strategies.length === 0 && !loading ? (
        <Box sx={{ textAlign: 'center', py: 8 }}>
          <Typography variant="h6" color="text.secondary" sx={{ mb: 2 }}>
            还没有策略
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            点击"新建策略"创建你的第一个交易策略
          </Typography>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setCreateDialogOpen(true)}
          >
            新建策略
          </Button>
        </Box>
      ) : (
        <Grid container spacing={2}>
          {strategies.map((strategy) => (
            <Grid item xs={12} sm={6} md={4} key={strategy.id}>
              <Box sx={{ position: 'relative' }}>
                <StrategyCard
                  strategy={strategy}
                  onToggle={handleToggle}
                  onClick={handleClick}
                />
                <IconButton
                  size="small"
                  color="error"
                  sx={{ position: 'absolute', top: 8, right: 8, opacity: 0.6, '&:hover': { opacity: 1 } }}
                  onClick={(e) => {
                    e.stopPropagation()
                    confirmDelete(strategy.id, strategy.name)
                  }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Box>
            </Grid>
          ))}
        </Grid>
      )}

      {/* 创建策略对话框 */}
      <Dialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>新建策略</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="策略名称"
            placeholder="如：均线交叉策略"
            fullWidth
            variant="outlined"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            sx={{ mb: 2 }}
          />
          <TextField
            margin="dense"
            label="策略文件夹名"
            placeholder="如：ma_cross（可选，默认使用策略名称）"
            fullWidth
            variant="outlined"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            helperText="策略代码将保存在 data/strategies/ 下的此文件夹中"
            sx={{ mb: 2 }}
          />
          <Typography variant="body2" color="text.secondary">
            新建策略将生成聚宽（JoinQuant）兼容的 Python 模板代码，
            你可以在创建后编辑 main.py 文件实现自己的策略逻辑。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateDialogOpen(false)}>取消</Button>
          <Button onClick={handleCreate} variant="contained" disabled={!newName.trim()}>
            创建
          </Button>
        </DialogActions>
      </Dialog>

      {/* 删除确认对话框 */}
      <Dialog open={deleteDialogOpen} onClose={() => setDeleteDialogOpen(false)}>
        <DialogTitle>确认删除</DialogTitle>
        <DialogContent>
          <Typography>
            确定要删除策略 <strong>"{deleteTarget?.name}"</strong> 吗？此操作不可撤销，策略脚本和所有历史数据将被永久删除。
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialogOpen(false)}>取消</Button>
          <Button onClick={handleDelete} variant="contained" color="error">
            确认删除
          </Button>
        </DialogActions>
      </Dialog>

      {/* 提示消息 */}
      <Snackbar
        open={snackOpen}
        autoHideDuration={3000}
        onClose={() => setSnackOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackOpen(false)} severity="info" sx={{ width: '100%' }}>
          {snackMsg}
        </Alert>
      </Snackbar>
    </Box>
  )
}

export default StrategyPage
