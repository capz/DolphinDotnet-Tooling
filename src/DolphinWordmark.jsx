import React, { useLayoutEffect, useRef } from 'react'
import { wordmarkFilenameWidth } from './wordmarkLayout.js'
import './wordmark.css'

// Use the original approved transparent artwork as a shared CSS alpha mask.
// This preserves the lettering exactly while following the editor's palette.
export function DolphinWordmark() {
  const ref = useRef(null)

  useLayoutEffect(() => {
    const mark = ref.current
    const header = mark.parentElement
    const filename = header.querySelector(':scope > .filename')
    const firstAction = filename.nextElementSibling
    const lastAction = mark.previousElementSibling
    let frame = 0

    function measure() {
      const logo = mark.getBoundingClientRect()
      const bounds = header.getBoundingClientRect()
      const css = getComputedStyle(header)
      const width = wordmarkFilenameWidth({
        logoLeft: logo.left,
        logoRight: logo.right,
        filenameLeft: filename.getBoundingClientRect().left,
        actionWidth: lastAction.getBoundingClientRect().right - firstAction.getBoundingClientRect().left,
        contentRight: bounds.right - parseFloat(css.paddingRight) - parseFloat(css.borderRightWidth),
      })
      if (width !== null) header.style.setProperty('--wordmark-filename-width', width + 'px')
      header.classList.toggle('has-dolphin-wordmark', width !== null)
    }

    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.observe(header)
    for (const child of header.children) {
      if (child !== mark && !child.hidden) observer.observe(child)
    }
    measure()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      header.classList.remove('has-dolphin-wordmark')
      header.style.removeProperty('--wordmark-filename-width')
    }
  }, [])

  return <span ref={ref} className="dolphin-wordmark" role="img" aria-label="DolphinDotNet" />
}
