// Blurs or shows every pay amount (screen sharing). It sits on Compensation, where the pay is; B does the
// same from any page (Header.tsx, useBlurShortcut) and Display has it as a switch.
import { usePrefs } from '@/store/prefs'
import { Button } from '@/ui'

export function BlurToggle() {
  const blur = usePrefs((s) => s.privacyBlur)
  const toggle = usePrefs((s) => s.togglePrivacyBlur)
  return (
    <Button icon={blur ? 'eye-off' : 'eye'} aria-pressed={blur} onClick={toggle} title={blur ? 'Press B to show them' : 'For screen sharing (B)'}>
      Blur pay
    </Button>
  )
}
