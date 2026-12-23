import React, { useLayoutEffect, useRef } from 'react'
import { wordmarkFilenameWidth } from './wordmarkLayout.js'
import './wordmark.css'

// Identical scalable artwork in Echo and TexelDolphin. The strokes use
// currentColor so the mark follows the editor's foreground palette.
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

  return (
    <svg ref={ref} className="dolphin-wordmark" viewBox="0 0 152 16"
      role="img" aria-label="DolphinDotNet" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
        {/* D O L P H I N */}
        <path d="M1 2h3.5C9 2 10 5 10 8s-1 6-5.5 6H1Z M17 2c-3.1 0-5 2.4-5 6s1.9 6 5 6 5-2.4 5-6-1.9-6-5-6Z M25 2v12h8 M36 14V2h5c4.8 0 4.8 6.4 0 6.4h-5 M47 2v12m9-12v12m-9-6h9 M60 2v12 M65 14V2l9 12V2"/>
      </g>
      <g fill="none" stroke="currentColor" strokeWidth="2.65" strokeLinejoin="round">
        {/* D O T N E T */}
        <path d="M81 2.5h3.5c4 0 5.5 2 5.5 5.5s-1.5 5.5-5.5 5.5H81Z M97 2.5c-3 0-4.5 2.1-4.5 5.5s1.5 5.5 4.5 5.5 4.5-2.1 4.5-5.5-1.5-5.5-4.5-5.5Z M104 2.5h10m-5 0v12 M117 14.5v-12l9 12v-12 M137 2.5h-8v11h8m-8-5.5h7 M140 2.5h11m-5.5 0v12"/>
      </g>
    </svg>
  )
}
