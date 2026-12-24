import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// ?relief=test opens the relief renderer's timing page instead of the app.
const ReliefTest = lazy(() => import('./relief/ReliefTest.jsx'))
const reliefTest = new URLSearchParams(window.location.search).get('relief') === 'test'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {reliefTest ? <Suspense fallback={null}><ReliefTest /></Suspense> : <App />}
  </StrictMode>,
)
