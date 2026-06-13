import React, { useEffect } from 'react'
import {
  Box,
  Typography,
  Card,
  CardContent,
  Grid,
  Divider,
  Chip
} from '@mui/material'
import {
  AccountBalance as BalanceIcon
} from '@mui/icons-material'
import PositionTable from '../components/PositionTable'
import { useAccount } from '../hooks/useIpc'

/** 账户管理页面 */
const AccountPage: React.FC = () => {
  const { positions, balance, loading, fetchPositions, fetchBalance } = useAccount()

  useEffect(() => {
    fetchPositions()
    fetchBalance()
  }, [fetchPositions, fetchBalance])

  /** 计算持仓总市值 */
  const totalMarketValue = positions.reduce((sum, p) => sum + p.marketValue, 0)
  /** 计算总盈亏 */
  const totalProfitLoss = positions.reduce((sum, p) => sum + p.profitLoss, 0)
  const isProfit = totalProfitLoss >= 0

  return (
    <Box>
      {/* 顶部 */}
      <Box sx={{ mb: 3 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          账户管理
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          查看账户余额和持仓信息
        </Typography>
      </Box>

      {/* 账户概览 */}
      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center' }}>
              <Typography variant="caption" color="text.secondary">总资产</Typography>
              <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700 }}>
                {balance ? balance.totalAssets.toFixed(2) : '0.00'}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center' }}>
              <Typography variant="caption" color="text.secondary">可用资金</Typography>
              <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700 }}>
                {balance ? balance.availableCash.toFixed(2) : '0.00'}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center' }}>
              <Typography variant="caption" color="text.secondary">持仓市值</Typography>
              <Typography variant="h5" className="font-mono-num" sx={{ fontWeight: 700 }}>
                {totalMarketValue.toFixed(2)}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
        <Grid item xs={12} sm={3}>
          <Card>
            <CardContent sx={{ textAlign: 'center' }}>
              <Typography variant="caption" color="text.secondary">总盈亏</Typography>
              <Typography
                variant="h5"
                className={`font-mono-num ${isProfit ? 'price-up' : 'price-down'}`}
                sx={{ fontWeight: 700 }}
              >
                {isProfit ? '+' : ''}{totalProfitLoss.toFixed(2)}
              </Typography>
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* 余额详情 */}
      {balance && (
        <Card sx={{ mb: 3 }}>
          <CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
              <BalanceIcon sx={{ mr: 1 }} />
              <Typography variant="h6">余额详情</Typography>
            </Box>
            <Divider sx={{ mb: 2 }} />
            <Grid container spacing={2}>
              <Grid item xs={6} md={3}>
                <Typography variant="body2" color="text.secondary">总资产</Typography>
                <Typography variant="body1" className="font-mono-num">{balance.totalAssets.toFixed(2)}</Typography>
              </Grid>
              <Grid item xs={6} md={3}>
                <Typography variant="body2" color="text.secondary">可用资金</Typography>
                <Typography variant="body1" className="font-mono-num">{balance.availableCash.toFixed(2)}</Typography>
              </Grid>
              <Grid item xs={6} md={3}>
                <Typography variant="body2" color="text.secondary">持仓市值</Typography>
                <Typography variant="body1" className="font-mono-num">{balance.marketValue.toFixed(2)}</Typography>
              </Grid>
              <Grid item xs={6} md={3}>
                <Typography variant="body2" color="text.secondary">盈亏</Typography>
                <Typography variant="body1" className={`font-mono-num ${balance.profitLoss >= 0 ? 'price-up' : 'price-down'}`}>
                  {balance.profitLoss >= 0 ? '+' : ''}{balance.profitLoss.toFixed(2)}
                </Typography>
              </Grid>
            </Grid>
            {balance.lastUpdate && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 2, display: 'block' }}>
                最后更新: {new Date(balance.lastUpdate).toLocaleString('zh-CN')}
              </Typography>
            )}
          </CardContent>
        </Card>
      )}

      {/* 持仓列表 */}
      <Typography variant="h6" sx={{ mb: 2 }}>持仓明细</Typography>
      <PositionTable positions={positions} loading={loading} />
    </Box>
  )
}

export default AccountPage
