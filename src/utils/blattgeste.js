import { useEffect } from 'react'

const HANDY = '(max-width: 900px)'

/** Laeuft die Seite gerade im Handy-Layout (Panels sind dort Blaetter)? */
export function istHandy() {
  return typeof window !== 'undefined' && window.matchMedia(HANDY).matches
}

/**
 * Wischgeste fuer ein Panel, das auf dem Handy als Blatt von unten kommt:
 * nach unten ziehen schliesst es, nach oben wird normal im Panel gescrollt.
 *
 * Steckte vorher nur im Streckendetail — Meisterschaft und Wetterbericht
 * liessen sich deshalb nicht zuwischen. Jetzt teilen sich alle drei
 * dieselbe Geste.
 *
 * Nebenbei faengt der Hook ab, was auf iOS das eigentliche Aergernis war:
 * hat das Panel nichts zu scrollen (etwa "Noch keine Ergebnisse"), reicht
 * iOS die Geste an die Seite dahinter durch und scrollt dort die Rennliste.
 * overscroll-behavior hilft da nicht zuverlaessig, also wird die Bewegung
 * in diesem Fall unterbunden.
 */
export function useBlattGeste(panelRef, overlayRef, onClose) {
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return

    const setOverlay = (o) => {
      if (overlayRef?.current) overlayRef.current.style.opacity = String(o)
    }
    const scrollbar = () => panel.scrollHeight - panel.clientHeight > 2

    let startY = null
    let dy = 0
    let ziehend = false
    let startZeit = 0

    const onStart = (e) => {
      if (!istHandy() || e.touches.length !== 1) {
        startY = null
        return
      }
      startY = e.touches[0].clientY
      startZeit = Date.now()
      dy = 0
      ziehend = false
    }

    const onMove = (e) => {
      if (startY === null) return
      dy = e.touches[0].clientY - startY

      if (!ziehend) {
        if (dy > 6 && panel.scrollTop <= 0) {
          ziehend = true // oben und nach unten: Blatt zuziehen
        } else if (!scrollbar()) {
          // Nichts zu scrollen: Geste hier behalten, sonst scrollt iOS
          // die Rennliste hinter dem Panel.
          e.preventDefault()
          return
        } else if (dy < 0 || panel.scrollTop > 0) {
          startY = null // normales Scrollen im Panel zulassen
          return
        } else {
          return
        }
      }

      e.preventDefault()
      const t = Math.max(0, dy)
      panel.style.transition = 'none'
      panel.style.transform = `translateY(${t}px)`
      setOverlay(Math.max(0, 1 - t / 380))
    }

    const onEnd = () => {
      if (startY === null) return
      const schnellerFlick = dy > 45 && Date.now() - startZeit < 260
      const weitGenug = dy > panel.offsetHeight * 0.28
      if (ziehend && (weitGenug || schnellerFlick)) {
        navigator.vibrate?.(6)
        panel.style.transition = 'transform 0.2s ease-in'
        panel.style.transform = 'translateY(100%)'
        setOverlay(0)
        setTimeout(onClose, 190)
      } else if (ziehend) {
        panel.style.transition = 'transform 0.25s ease'
        panel.style.transform = 'translateY(0)'
        setOverlay(1)
      }
      startY = null
      ziehend = false
      dy = 0
    }

    panel.addEventListener('touchstart', onStart, { passive: true })
    panel.addEventListener('touchmove', onMove, { passive: false })
    panel.addEventListener('touchend', onEnd)
    panel.addEventListener('touchcancel', onEnd)
    return () => {
      panel.removeEventListener('touchstart', onStart)
      panel.removeEventListener('touchmove', onMove)
      panel.removeEventListener('touchend', onEnd)
      panel.removeEventListener('touchcancel', onEnd)
    }
  }, [panelRef, overlayRef, onClose])
}

/**
 * Ziehgeste fuer die Rennliste als Blatt am unteren Rand.
 *
 * Vorher liess sich das Blatt nur antippen — hochwischen tat nichts, was
 * genau das ist, was man auf dem Handy zuerst versucht. Jetzt folgt es dem
 * Finger und rastet am Ende nach Richtung und Schwung ein.
 */
export function useBlattZiehen(huelleRef, griffRef, offen, setOffen) {
  useEffect(() => {
    const huelle = huelleRef.current
    const griff = griffRef.current
    if (!huelle || !griff) return

    let startY = null
    let dy = 0
    let startZeit = 0
    // Wie weit das Blatt im zugezogenen Zustand nach unten geschoben ist
    const zuOffset = () => Math.max(0, huelle.offsetHeight - griff.offsetHeight)

    const setzen = (px) => {
      huelle.style.transition = 'none'
      huelle.style.transform = `translateY(${px}px)`
    }
    const loslassen = () => {
      huelle.style.transition = ''
      huelle.style.transform = ''
    }

    const onStart = (e) => {
      if (!istHandy() || e.touches.length !== 1) return
      startY = e.touches[0].clientY
      startZeit = Date.now()
      dy = 0
    }
    const onMove = (e) => {
      if (startY === null) return
      dy = e.touches[0].clientY - startY
      e.preventDefault() // sonst scrollt stattdessen der Inhalt
      const basis = offen ? 0 : zuOffset()
      setzen(Math.min(zuOffset(), Math.max(0, basis + dy)))
    }
    // Ein Tippen schaltet weiterhin ueber den Klick um. Nach einem echten Zug
    // muss der daraus synthetisierte Klick geschluckt werden, sonst klappt das
    // Blatt sofort wieder zurueck.
    let gezogen = false
    const onEnd = () => {
      if (startY === null) return
      const schnell = Math.abs(dy) > 30 && Date.now() - startZeit < 300
      const weit = Math.abs(dy) > 60
      loslassen()
      if (Math.abs(dy) >= 8) {
        gezogen = true
        setTimeout(() => { gezogen = false }, 400)
        if (schnell || weit) setOffen(dy < 0)
      }
      startY = null
      dy = 0
    }
    const onKlick = (e) => {
      if (!gezogen) return
      e.preventDefault()
      e.stopPropagation()
      gezogen = false
    }

    griff.addEventListener('touchstart', onStart, { passive: true })
    griff.addEventListener('touchmove', onMove, { passive: false })
    griff.addEventListener('touchend', onEnd)
    griff.addEventListener('touchcancel', onEnd)
    griff.addEventListener('click', onKlick, true)
    return () => {
      griff.removeEventListener('touchstart', onStart)
      griff.removeEventListener('touchmove', onMove)
      griff.removeEventListener('touchend', onEnd)
      griff.removeEventListener('touchcancel', onEnd)
      griff.removeEventListener('click', onKlick, true)
    }
  }, [huelleRef, griffRef, offen, setOffen])
}
