import { useEffect, useMemo, useRef, useState } from 'react'
import { CenterStage } from './components/CenterStage.tsx'
import { LeftSidebar } from './components/LeftSidebar.tsx'
import { MobileTabBar, type MobileTab } from './components/MobileTabBar.tsx'
import { RightSidebar } from './components/RightSidebar.tsx'
import { SerialDrawer } from './components/SerialDrawer.tsx'
import { TopBar } from './components/TopBar.tsx'
import { useCatalog } from './hooks/useCatalog.ts'
import { useLiveLook } from './hooks/useLiveLook.ts'
import { useNow } from './hooks/useNow.ts'
import { useObserver } from './hooks/useObserver.ts'
import { usePasses } from './hooks/usePasses.ts'
import { useAutoTrack } from './hooks/useAutoTrack.ts'
import { useRotatorLink } from './hooks/useRotatorLink.ts'
import { preferredPassIndex } from './lib/passSelect.ts'
import { buildTracks } from './lib/track.ts'
import type { LookSample } from './types/tracking.ts'

export default function App() {
  const now = useNow()
  const observer = useObserver()
  const catalog = useCatalog()
  const live = useLiveLook(catalog.selected, observer.site, now)
  const passes = usePasses(catalog.selected, observer.site)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('sky')
  const link = useRotatorLink()
  const linked = link.status === 'open' || link.status === 'simulator'
  const tracking = useAutoTrack({
    linked,
    look: live.look,
    rotator: link.position,
    sendGoto: link.sendAutoGoto,
    cancelPending: link.cancelPendingAuto,
  })
  const previousLinkStatus = useRef(link.status)
  const emergencyStop = () => {
    tracking.disarm()
    link.emergencyStop()
  }
  const [pickedPass, setPickedPass] = useState<{ identity: string; index: number } | null>(null)
  const passIdentity = `${catalog.selected?.noradId ?? ''}|${passes.passes.map((pass) => pass.maxElevationTime.getTime()).join(',')}`
  const selectedPassIndex =
    pickedPass?.identity === passIdentity
      ? Math.min(pickedPass.index, passes.passes.length - 1)
      : preferredPassIndex(passes.passes, now)
  const tracks = useMemo(() => {
    if (!catalog.selected || !observer.site || !passes.computedAt) {
      return { ground: [] as LookSample[], passTracks: [] as LookSample[][] }
    }
    return buildTracks(
      catalog.selected.line1,
      catalog.selected.line2,
      observer.site,
      passes.passes,
      passes.computedAt,
    )
  }, [catalog.selected, observer.site, passes.computedAt, passes.passes])
  const fitKey = `${passIdentity}|${selectedPassIndex}|${observer.site?.latitudeDeg ?? ''}|${observer.site?.longitudeDeg ?? ''}`

  useEffect(() => {
    const previous = previousLinkStatus.current
    previousLinkStatus.current = link.status
    if (previous !== link.status && (link.status === 'open' || link.status === 'simulator')) setConsoleOpen(true)
  }, [link.status])

  return (
    <div className="dashboard flex h-[100dvh] w-full min-h-0 flex-col overflow-hidden text-radar-ink">
      <TopBar
        now={now}
        site={observer.site}
        error={observer.error}
        locating={observer.locating}
        onSave={observer.save}
        onLocate={observer.locate}
        link={{ ...link, emergencyStop }}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:grid md:grid-cols-[25%_45%_30%]">
        <div className={mobilePaneClass(mobileTab === 'list')}>
          <LeftSidebar
            catalog={catalog}
            passes={passes}
            hasObserver={observer.site != null}
            now={now}
            selectedPassIndex={selectedPassIndex}
            onSelectPass={(index) => setPickedPass({ identity: passIdentity, index })}
          />
        </div>
        <div className={mobilePaneClass(mobileTab === 'sky')}>
          <CenterStage
            satellite={catalog.selected}
            observer={observer.site}
            look={live.look}
            error={live.error}
            passTracks={tracks.passTracks}
            groundTrack={tracks.ground}
            selectedPassIndex={selectedPassIndex}
            fitKey={fitKey}
            rotator={link.position}
          />
        </div>
        <div className={mobilePaneClass(mobileTab === 'control')}>
          <RightSidebar
          satellite={catalog.selected}
          look={live.look}
          epoch={live.epoch}
          error={live.error}
          now={now}
          rotator={link.position}
          linked={linked}
          autoTrack={tracking.enabled}
          onAutoTrack={tracking.setAutoTrack}
          deadbandText={tracking.deadbandText}
          onDeadbandText={tracking.setDeadbandText}
          intervalText={tracking.intervalText}
          onIntervalText={tracking.setIntervalText}
          pollIntervalMs={link.pollIntervalMs}
          onPollIntervalMs={link.setPollIntervalMs}
          trackNotice={tracking.notice}
          onJogStart={(command) => {
            tracking.disarm()
            link.jog(command)
          }}
          onJogStop={emergencyStop}
          onGoto={(azimuthDeg, elevationDeg) => {
            tracking.disarm()
            link.goto(azimuthDeg, elevationDeg)
          }}
          onPark={() => {
            tracking.disarm()
            link.park()
          }}
          onStop={emergencyStop}
        />
        </div>
      </div>
      <SerialDrawer
        open={consoleOpen}
        onToggle={() => setConsoleOpen((open) => !open)}
        baudRate={link.baudRate}
        logs={link.logs}
        onSend={(command, ending) => {
          tracking.disarm()
          link.send(command, ending)
        }}
      />
      <MobileTabBar tab={mobileTab} onChange={setMobileTab} />
    </div>
  )
}

function mobilePaneClass(active: boolean): string {
  return active
    ? 'flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:block'
    : 'hidden h-full min-h-0 min-w-0 overflow-hidden md:block'
}
