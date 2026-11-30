import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Analyzer from './pages/Analyzer.jsx'
import Method from './pages/Method.jsx'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="analyze" element={<Analyzer />} />
        <Route path="method" element={<Method />} />
        <Route path="*" element={<Dashboard />} />
      </Route>
    </Routes>
  )
}
