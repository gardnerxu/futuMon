import React from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { ThemeProvider, CssBaseline } from '@mui/material'
import theme from './theme'
import Layout from './components/Layout'
import DataPage from './pages/DataPage'
import StrategyPage from './pages/StrategyPage'
import StrategyDetailPage from './pages/StrategyDetailPage'
import BacktestPage from './pages/BacktestPage'
import LivePage from './pages/LivePage'
import AccountPage from './pages/AccountPage'
import SettingsPage from './pages/SettingsPage'

const App: React.FC = () => {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<StrategyPage />} />
            <Route path="data" element={<DataPage />} />
            <Route path="strategy" element={<StrategyPage />} />
            <Route path="strategy/:id" element={<StrategyDetailPage />} />
            <Route path="backtest" element={<BacktestPage />} />
            <Route path="live" element={<LivePage />} />
            <Route path="account" element={<AccountPage />} />
            <Route path="settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  )
}

export default App
