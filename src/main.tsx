import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import App from './App'
import { LocaleProvider } from './i18n'
import './style.css'

createRoot(document.getElementById('app')!).render(
  <LocaleProvider>
    <App />
  </LocaleProvider>
)
