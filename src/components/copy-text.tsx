import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useI18n } from '../lib/i18n'

export function CopyText({text, label, compact, className = 'copy-button'}: {text: string; label?: string; compact?: boolean; className?: string}) {
  const {t} = useI18n()
  const [feedback, setFeedback] = useState<'copied' | 'manual'>()
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(undefined), 2500)
    return () => window.clearTimeout(timer)
  }, [feedback, text])
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setFeedback('copied')
    } catch {
      setFeedback('manual')
    }
  }
  return <button type="button" className={className} title={compact ? label : text} aria-label={label || t('复制路径', 'Copy path')} onClick={copy}>
    {feedback === 'copied' ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
    <span aria-live="polite">{feedback === 'manual' ? t('请手动复制', 'Copy manually') : feedback === 'copied' ? t('已复制', 'Copied') : compact ? t('复制', 'Copy') : label}</span>
  </button>
}
