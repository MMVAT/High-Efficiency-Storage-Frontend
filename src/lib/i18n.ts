import { useCallback, useSyncExternalStore } from 'react'

export type Language = 'zh' | 'en'
export type Translate = (chinese: string, english: string) => string
const STORAGE_KEY = 'histocodec.language'
function readLanguage(): Language {
  try { return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'zh' } catch { return 'zh' }
}
let currentLanguage: Language = readLanguage()
const listeners = new Set<() => void>()
function notify(language: Language) {
  if (language === currentLanguage) return
  currentLanguage = language
  listeners.forEach(listener => listener())
}
function storageChanged(event: StorageEvent) {
  if (event.key === STORAGE_KEY || event.key === null) notify(readLanguage())
}
function subscribe(listener: () => void) {
  if (!listeners.size) window.addEventListener('storage', storageChanged)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size) window.removeEventListener('storage', storageChanged)
  }
}
export const getLanguage = () => currentLanguage
export function setLanguage(language: Language) {
  try { localStorage.setItem(STORAGE_KEY, language) } catch { /* The in-memory choice still works. */ }
  notify(language)
}
/** For request errors and other non-React helpers. Never translate data or IDs. */
export const translate: Translate = (chinese, english) => currentLanguage === 'zh' ? chinese : english

export function useI18n() {
  const language = useSyncExternalStore(subscribe, getLanguage, () => 'zh' as const)
  const t: Translate = useCallback((chinese, english) => language === 'zh' ? chinese : english, [language])
  return { language, t, setLanguage }
}
