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
  Alert
} from '@mui/material'
import { Add as AddIcon } from '@mui/icons-material'
import StrategyCard from '../components/StrategyCard'
import { useStrategy } from '../hooks/useIpc'

/** 策略管理页面 */
const StrategyPage: React.FC = () => {
  const navigate = useNavigate()
  const { strategies, loading, fetchList, create, toggle } = useStrategy()
  const [createDialogOpen, setCreateDialogOpen] = React.useState(false)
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
              <StrategyCard
                strategy={strategy}
                onToggle={handleToggle}
                onClick={handleClick}
              />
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
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateDialogOpen(false)}>取消</Button>
          <Button onClick={handleCreate} variant="contained" disabled={!newName.trim()}>
            创建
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
