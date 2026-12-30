import { type RefObject, useLayoutEffect, useState } from 'react'

/**
 * True while an element (an empty probe with classes such as `hidden lg:block`) is displayed. It asks the page
 * itself, because the breakpoints follow the zoomed layout width (styles.css), which media queries cannot see.
 */
export function useShown(probe: RefObject<HTMLElement | null>): boolean {
  const [shown, setShown] = useState(true)
  useLayoutEffect(() => {
    const read = () => setShown(!!probe.current && getComputedStyle(probe.current).display !== 'none')
    read()
    const seen = new ResizeObserver(read)
    seen.observe(document.body)
    return () => seen.disconnect()
  }, [probe])
  return shown
}
