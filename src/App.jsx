import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Globus from './komponenten/Globus.jsx'
import RennListe from './komponenten/RennListe.jsx'
import DetailPanel from './komponenten/DetailPanel.jsx'
import SeriesAuswahl from './komponenten/SeriesAuswahl.jsx'
import ComingSoon from './komponenten/ComingSoon.jsx'
import Bildnachweise from './komponenten/Bildnachweise.jsx'
import Leaderboard from './komponenten/Leaderboard.jsx'
import Wetterbericht from './komponenten/Wetterbericht.jsx'
import BesucherZaehler from './komponenten/BesucherZaehler.jsx'
import streckenDaten from './data/strecken.json'
import { annotiereEintraege } from './utils/status.js'
import { SIMGRID_URL } from './utils/links.js'
import { useSprache } from './i18n.jsx'
import { useBlattZiehen } from './utils/blattgeste.js'

// Alle Kalender-Dateien automatisch einlesen: eine neue Saison/Series ist nur
// eine neue JSON-Datei unter src/data/kalender/ — ohne Code-Aenderung.
const kalenderModule = import.meta.glob('./data/kalender/*.json', { eager: true })
const alleKalender = Object.values(kalenderModule)
  .map((m) => m.default)
  .sort((a, b) => (a.sortierung ?? 99) - (b.sortierung ?? 99))

// Series mit "ohneSaison" laufen in eigenem Rhythmus (Endurance) und haengen an
// keiner Saison: sie stehen abgesetzt und zeigen immer denselben Kalender.
const saisonKalender = alleKalender.filter((k) => !k.ohneSaison)
const freieKalender = alleKalender.filter((k) => k.ohneSaison)

// Nummer aus "saison3" ziehen, um die neueste Saison zu finden.
const saisonNummer = (id) => Number(String(id).replace(/\D+/g, '')) || 0

// Beim Oeffnen die neueste Saison zeigen — nicht die aelteste.
const neuesteSaison = saisonKalender
  .map((k) => k.saisonId)
  .sort((a, b) => saisonNummer(b) - saisonNummer(a))[0]
const startKalender =
  saisonKalender.find((k) => k.saisonId === neuesteSaison) ?? alleKalender[0]

// Rennergebnisse: pro Saison+Series eine JSON-Datei unter src/data/ergebnisse/ —
// neue Rennen sind nur ein weiterer Strecken-Key, neue Saisons eine neue Datei
const ergebnisModule = import.meta.glob('./data/ergebnisse/*.json', { eager: true })
const alleErgebnisse = Object.values(ergebnisModule).map((m) => m.default)

// Strecken-Stammdaten als Map fuer schnellen Zugriff per ID
const streckenMap = Object.fromEntries(streckenDaten.map((s) => [s.id, s]))

// Einfache Hash-Route: '#/bildnachweise' zeigt die Nachweise-Seite
function aktuelleRoute() {
  return window.location.hash === '#/bildnachweise' ? 'bildnachweise' : 'kalender'
}

export default function App() {
  const { t, feld, sprache, umschalten } = useSprache()
  const [route, setRoute] = useState(aktuelleRoute)
  const [saisonId, setSaisonId] = useState(startKalender?.saisonId)
  const [seriesId, setSeriesId] = useState(startKalender?.seriesId)
  const [aktivesRennen, setAktivesRennen] = useState(null)
  const [flyZiel, setFlyZiel] = useState(null)
  const [leaderboardOffen, setLeaderboardOffen] = useState(false)
  const [wetterOffen, setWetterOffen] = useState(false)
  // Nur fuer das Blatt auf dem Handy: auf dem Desktop steht die Liste ohnehin fest.
  const [listeOffen, setListeOffen] = useState(false)
  const huelleRef = useRef(null)
  const griffRef = useRef(null)
  const [neueVersion, setNeueVersion] = useState(false)
  // Alle ACC-Strecken sind standardmaessig sichtbar und klickbar;
  // der Toggle blendet sie bei Bedarf aus (?alle=0 als Deep-Link)
  const [alleStrecken, setAlleStrecken] = useState(
    () => new URLSearchParams(window.location.search).get('alle') !== '0'
  )

  useEffect(() => {
    const onHash = () => setRoute(aktuelleRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Update-Erkennung: vergleicht periodisch den Skript-Hash der Live-Seite
  // mit dem gerade laufenden Build — bei Abweichung erscheint der
  // "Aktualisieren"-Knopf (wichtig fuer installierte PWA/Handy-Nutzer)
  useEffect(() => {
    const laufendesSkript = document
      .querySelector('script[src*="assets/index-"]')
      ?.getAttribute('src')
    if (!laufendesSkript) return // Dev-Modus
    const pruefe = async () => {
      try {
        const antwort = await fetch(import.meta.env.BASE_URL + 'index.html', { cache: 'no-store' })
        if (!antwort.ok) return
        const html = await antwort.text()
        const neu = html.match(/assets\/index-[\w-]+\.js/)
        if (neu && !laufendesSkript.includes(neu[0])) setNeueVersion(true)
      } catch {
        /* offline o. ae. — beim naechsten Versuch */
      }
    }
    const timer = setInterval(pruefe, 5 * 60 * 1000)
    const beiSichtbar = () => {
      if (document.visibilityState === 'visible') pruefe()
    }
    document.addEventListener('visibilitychange', beiSichtbar)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', beiSichtbar)
    }
  }, [])

  // Deep-Link ?rennen=<runde|streckeId>: fliegt nach dem Laden direkt zum Rennen.
  // Ist die Strecke kein Rennen im aktiven Kalender, oeffnet sie als ACC-Strecke.
  useEffect(() => {
    const ziel = new URLSearchParams(window.location.search).get('rennen')
    if (!ziel) return
    const gesucht = ziel.toLowerCase()
    const eintrag =
      eintraege.find(
        (e) =>
          e.typ === 'rennen' &&
          (e.runde.toLowerCase() === gesucht || e.streckeId.toLowerCase() === gesucht)
      ) ??
      (streckenMap[gesucht]
        ? { typ: 'acc', id: 'acc-' + gesucht, streckeId: gesucht, status: 'acc' }
        : null)
    if (!eintrag) return
    const timer = setTimeout(() => waehleRennen(eintrag), 700)
    return () => clearTimeout(timer)
    // bewusst nur einmal beim Start ausfuehren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auswahl-Listen fuer die Selektoren (rein datengetrieben)
  const saisons = useMemo(() => {
    const gesehen = new Map()
    saisonKalender.forEach((k) => gesehen.set(k.saisonId, k.saisonName))
    return [...gesehen.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => saisonNummer(b.id) - saisonNummer(a.id))
  }, [])

  const seriesInSaison = useMemo(
    () => saisonKalender.filter((k) => k.saisonId === saisonId),
    [saisonId]
  )

  // Die saisonlosen Series sind von jeder Saison aus erreichbar.
  const kalender =
    [...seriesInSaison, ...freieKalender].find((k) => k.seriesId === seriesId) ?? seriesInSaison[0]
  const freieSeriesAktiv = !!kalender?.ohneSaison

  // Ergebnisse der aktuell gewaehlten Saison+Series (kann fehlen)
  const ergebnisse = alleErgebnisse.find(
    (e) => e.saisonId === kalender?.saisonId && e.seriesId === kalender?.seriesId
  )

  // Punktesystem der Series: Endurance nutzt FIA-Endurance, sonst DTM.
  // Kann pro Ergebnis-Datei via "punkteSystem" ueberschrieben werden.
  const punkteSystem =
    ergebnisse?.punkteSystem ?? (kalender?.seriesId === 'endurance' ? 'endurance' : 'dtm')

  // Sieger pro Strecke — fuer die Einblendung auf gefahrenen Rennkarten
  const siegerMap = useMemo(() => {
    const m = {}
    for (const [streckeId, liste] of Object.entries(ergebnisse?.strecken ?? {})) {
      const p1 = liste.find((e) => e.platz === 1)
      if (p1) m[streckeId] = p1.fahrer
    }
    return m
  }, [ergebnisse])

  // Eintraege mit automatisch berechnetem Status anreichern
  const eintraege = useMemo(
    () => (kalender ? annotiereEintraege(kalender.eintraege) : []),
    [kalender]
  )

  // Marker-Daten fuer den Globus: Rennen + Streckenkoordinaten zusammenfuehren
  const kalenderMarker = useMemo(
    () =>
      eintraege
        .filter((e) => e.typ === 'rennen' && streckenMap[e.streckeId])
        .map((e) => ({ ...e, strecke: streckenMap[e.streckeId] })),
    [eintraege]
  )

  // Zusaetzliche ACC-Strecken (blau): dynamisch alle Strecken, die im aktuell
  // gewaehlten Kalender NICHT als Rennen vorkommen — bleibt automatisch korrekt,
  // sobald z. B. die Team-Series eigene Termine bekommt
  const accStrecken = useMemo(() => {
    const imKalender = new Set(
      eintraege.filter((e) => e.typ === 'rennen').map((e) => e.streckeId)
    )
    return streckenDaten.filter((s) => !imKalender.has(s.id))
  }, [eintraege])

  const marker = useMemo(
    () =>
      alleStrecken
        ? [
            ...kalenderMarker,
            ...accStrecken.map((s) => ({
              typ: 'acc',
              id: 'acc-' + s.id,
              streckeId: s.id,
              status: 'acc',
              strecke: s,
            })),
          ]
        : kalenderMarker,
    [kalenderMarker, accStrecken, alleStrecken]
  )

  // Blatt laesst sich ziehen, nicht nur antippen
  useBlattZiehen(huelleRef, griffRef, listeOffen, setListeOffen)

  const anzahlRennen = useMemo(
    () => eintraege.filter((e) => e.typ === 'rennen').length,
    [eintraege]
  )

  // Klick auf Marker oder Rennkarte: Globus fliegt zur Strecke, Panel oeffnet
  const waehleRennen = useCallback((eintrag) => {
    const strecke = streckenMap[eintrag.streckeId]
    if (!strecke) return
    setLeaderboardOffen(false)
    // Auf dem Handy das Blatt zuziehen, sonst verdeckt es Globus und Panel
    setListeOffen(false)
    setAktivesRennen({ ...eintrag, strecke })
    setFlyZiel({ lat: strecke.lat, lng: strecke.lng, key: Date.now() })
  }, [])

  const schliessePanel = useCallback(() => setAktivesRennen(null), [])

  // Beim Wechsel von Saison/Series offenes Panel schliessen
  const wechsleSaison = (id) => {
    setSaisonId(id)
    const erste = alleKalender.find((k) => k.saisonId === id)
    if (erste && !alleKalender.some((k) => k.saisonId === id && k.seriesId === seriesId)) {
      setSeriesId(erste.seriesId)
    }
    setAktivesRennen(null)
  }
  const wechsleSeries = (id) => {
    setSeriesId(id)
    setAktivesRennen(null)
  }

  if (route === 'bildnachweise') {
    return <Bildnachweise />
  }

  // Liegt ein Panel oben, darf der Hintergrund nicht mitscrollen
  const panelOffen = !!aktivesRennen || leaderboardOffen || wetterOffen

  return (
    <div className={'app' + (panelOffen ? ' panel-offen' : '')}>
      <header className="kopf">
        <div className="kopf-innen">
          <a className="logo" href="#/">
            <img className="logo-icon" src={import.meta.env.BASE_URL + 'logo.svg'} alt="" />
            <span className="logo-text">
              <span className="logo-aspl">ASPL</span>
              <span className="logo-sub">RENNKALENDER</span>
            </span>
          </a>
          {/* Werkzeuge rechts in einer eigenen Gruppe: so bleibt die obere Zeile
              auch auf dem Handy einzeilig, statt in vier Reihen umzubrechen. */}
          <div className="kopf-aktionen">
            <div className="icon-gruppe">
              <button
                className="pokal-button"
                aria-label={t('meisterschaftAria')}
                title={t('meisterschaftTitel')}
                onClick={() => {
                  setAktivesRennen(null)
                  setLeaderboardOffen(true)
                }}
              >
                🏆
              </button>
              <button
                className="pokal-button"
                aria-label={t('wetterberichtAria')}
                title={t('wetterbericht')}
                onClick={() => {
                  setAktivesRennen(null)
                  setWetterOffen(true)
                }}
              >
                🌦️
              </button>
              <button
                className="sprache-button"
                onClick={umschalten}
                title={t('spracheTitel')}
                aria-label={t('spracheTitel')}
              >
                {sprache === 'de' ? 'EN' : 'DE'}
              </button>
            </div>
            <a className="kopf-anmelden" href={SIMGRID_URL} target="_blank" rel="noreferrer">
              <span aria-hidden="true">🏁</span>
              <span className="anmelden-text">{t('anmelden')}</span>
            </a>
            <a className="kopf-domain" href="https://asplracing.com" target="_blank" rel="noreferrer">
              asplracing.com
            </a>
          </div>
        </div>

        {/* Zweite Zeile: alles, was die Ansicht umschaltet. Auf schmalen
            Bildschirmen seitlich scrollbar statt umgebrochen. */}
        <div className="kopf-steuerung">
          <SeriesAuswahl
            saisons={saisons}
            saisonId={saisonId}
            series={seriesInSaison.map((k) => ({ id: k.seriesId, name: k.seriesName }))}
            freieSeries={freieKalender.map((k) => ({ id: k.seriesId, name: k.seriesName }))}
            freieAktiv={freieSeriesAktiv}
            seriesId={kalender?.seriesId}
            onSaison={wechsleSaison}
            onSeries={wechsleSeries}
          />
          {!kalender?.comingSoon && (
            <button
              className={'strecken-toggle' + (alleStrecken ? ' aktiv' : '')}
              aria-pressed={alleStrecken}
              title={alleStrecken ? t('alleAccTitelAn') : t('alleAccTitelAus')}
              onClick={() => setAlleStrecken(!alleStrecken)}
            >
              <span className="toggle-punkt" aria-hidden="true" />
              <span className="toggle-text">{t('alleAcc')}</span>
            </button>
          )}
        </div>
        <div className="racing-streifen" />
      </header>

      {kalender?.comingSoon ? (
        <ComingSoon seriesName={kalender.seriesName} />
      ) : (
        <main className="haupt">
          <section className="globus-bereich" aria-label={t('globusAria')}>
            <Globus
              marker={marker}
              flyZiel={flyZiel}
              onMarkerKlick={waehleRennen}
              onHintergrundKlick={schliessePanel}
              panelOffen={!!aktivesRennen}
            />
          {/* Legende liegt jetzt auf dem Globus statt darunter: auf dem Handy
              gewinnt das eine ganze Zeile Hoehe. */}
          <div className="legende">
              <span className="legende-item">
                <span className="legende-punkt gefahren" /> {t('legGefahren')}
              </span>
              <span className="legende-item">
                <span className="legende-punkt ausstehend" /> {t('legAusstehend')}
              </span>
              {kalenderMarker.some((m) => m.status === 'verschoben') && (
                <span className="legende-item">
                  <span className="legende-punkt verschoben" /> {t('legVerschoben')}
                </span>
              )}
              <span className="legende-item">
                <span className="legende-punkt naechstes" /> {t('legNext')}
              </span>
              {alleStrecken && (
                <span className="legende-item">
                  <span className="legende-punkt acc" /> {t('legAcc')}
                </span>
              )}
          </div>
          </section>

          {/* Die Liste liegt als Karte ueber dem Globus. Auf dem Handy ist sie
              ein Blatt, das am Griff hochgezogen wird — der Globus bleibt
              dadurch gross, statt sich einen Streifen zu teilen. */}
          <div className={'liste-huelle' + (listeOffen ? ' offen' : '')} ref={huelleRef}>
            <button
              ref={griffRef}
              className="sheet-griff"
              onClick={() => setListeOffen((o) => !o)}
              aria-expanded={listeOffen}
              aria-label={listeOffen ? t('listeSchliessen') : t('listeOeffnen')}
            >
              <span className="sheet-strich" aria-hidden="true" />
              <span className="sheet-titel">
                {kalender?.seriesName}
                <small>{anzahlRennen} {anzahlRennen === 1 ? t('rennenEinz') : t('rennenMehrz')}</small>
              </span>
              <span className="sheet-pfeil" aria-hidden="true">⌃</span>
            </button>
            <RennListe
              key={kalender?.saisonId + '-' + kalender?.seriesId}
              eintraege={eintraege}
              streckenMap={streckenMap}
              aktivId={aktivesRennen?.id}
              onWahl={waehleRennen}
              hinweis={kalender ? feld(kalender, 'hinweis') : undefined}
              accStrecken={alleStrecken ? accStrecken : []}
              siegerMap={siegerMap}
              seriesId={kalender?.seriesId}
              zeiten={kalender?.zeiten}
            />
          </div>
        </main>
      )}

      {aktivesRennen && (
        <DetailPanel
          rennen={aktivesRennen}
          zeiten={kalender?.zeiten}
          ergebnisse={ergebnisse?.strecken?.[aktivesRennen.streckeId]}
          punkteSystem={punkteSystem}
          onClose={schliessePanel}
        />
      )}

      {leaderboardOffen && (
        <Leaderboard
          saisonName={kalender?.saisonName}
          seriesId={kalender?.seriesId}
          seriesName={kalender?.seriesName}
          ergebnisse={ergebnisse}
          streckenMap={streckenMap}
          rundenMap={Object.fromEntries(
            eintraege.filter((e) => e.typ === 'rennen').map((e) => [e.streckeId, e.runde])
          )}
          punkteSystem={punkteSystem}
          onClose={() => setLeaderboardOffen(false)}
        />
      )}

      {wetterOffen && (
        <Wetterbericht
          seriesName={kalender?.seriesName}
          rennen={eintraege}
          streckenMap={streckenMap}
          zeiten={kalender?.zeiten}
          /* Fuers Wochenbild: bei einer Saison beide Series (Mittwoch + Samstag),
             bei einer saisonlosen Series nur diese. */
          serien={(freieSeriesAktiv ? [kalender] : seriesInSaison)
            .filter(Boolean)
            .map((k) => ({
              id: k.seriesId,
              name: k.seriesName,
              zeiten: k.zeiten,
              eintraege: k.eintraege,
            }))}
          onClose={() => setWetterOffen(false)}
        />
      )}

      {neueVersion && (
        <button className="update-banner" onClick={() => window.location.reload()}>
          {t('updateBanner')}
        </button>
      )}

      <footer className="fuss">
        <span>ASPL GT3 Racing Series · PS5 &amp; Xbox Series · ACC · asplracing.com</span>
        <BesucherZaehler />
        <a href="#/bildnachweise">{t('bildnachweise')}</a>
      </footer>
    </div>
  )
}
