import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react'

export type Locale = 'zh' | 'en'

const STORAGE_KEY = 'frameleaf.locale'

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'zh'
  try {
    const params = new URLSearchParams(window.location.search)
    const param = params.get('lang')?.toLowerCase()
    if (param === 'en' || param === 'en-us') return 'en'
    if (param === 'zh' || param === 'zh-cn') return 'zh'
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'zh') return saved
    if (window.location.hostname.endsWith('.github.io') || params.get('autoLang') === '1') {
      return /^zh\b/i.test(window.navigator.language || '') ? 'zh' : 'en'
    }
  } catch {
    // Ignore storage/URL access errors in restricted environments
  }
  return 'zh'
}

interface I18nContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  toggleLocale: () => void
  t: (zh: string, en: string) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  setLocale: () => {},
  toggleLocale: () => {},
  t: (zh) => zh
})

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale)

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Ignore storage quota / privacy errors
    }
  }, [])

  const toggleLocale = useCallback(() => {
    setLocale(locale === 'en' ? 'zh' : 'en')
  }, [locale, setLocale])

  useEffect(() => {
    document.documentElement.lang = locale === 'en' ? 'en' : 'zh-CN'
    document.title =
      locale === 'en' ? 'Frameleaf · Visual Web Workbench' : 'Frameleaf · 网页可视化工作台'
  }, [locale])

  const t = useCallback((zh: string, en: string) => (locale === 'en' ? en : zh), [locale])

  const value = useMemo(
    () => ({ locale, setLocale, toggleLocale, t }),
    [locale, setLocale, toggleLocale, t]
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
