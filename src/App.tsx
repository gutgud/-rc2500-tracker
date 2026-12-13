import { useEffect, useMemo, useRef, useState } from 'react'
import type { ControlMode } from './controlMode.ts'
import { CenterStage } from './components/CenterStage.tsx'
import { Ft8Panel } from './components/Ft8Panel.tsx'
import { Ic705RemotePanel } from './components/Ic705RemotePanel.tsx'
import { PhoneSensorPanel } from './components/PhoneSensorPanel.tsx'
import { Wt901Panel } from './components/Wt901Panel.tsx'
import { LeftSidebar } from './components/LeftSidebar.tsx'
import { MobileTabBar, type MobileTab } from './components/MobileTabBar.tsx'
import { RightSidebar } from './components/RightSidebar.tsx'
import { RehearsalBar } from './components/RehearsalBar.tsx'
import { SerialDrawer } from './components/SerialDrawer.tsx'
import { TopBar } from './components/TopBar.tsx'
import { useCatalog } from './hooks/useCatalog.ts'
import { useLiveLook } from './hooks/useLiveLook.ts'
import { useObserver } from './hooks/useObserver.ts'
import { usePasses } from './hooks/usePasses.ts'
import { useAutoTrack } from './hooks/useAutoTrack.ts'
import { useRotatorLink } from './hooks/useRotatorLink.ts'
import { useVirtualClock } from './hooks/useVirtualClock.ts'
import { usePhoneOrientation } from './hooks/usePhoneOrientation.ts'
import { useKeyboardJog } from './hooks/useKeyboardJog.ts'
import { useIc705Link } from './hooks/useIc705Link.ts'
import { useWt901 } from './hooks/useWt901.ts'
import { preferredPassIndex } from './lib/passSelect.ts'
import { buildFallbackTrack, buildPassTracks } from './lib/track.ts'
import type { LookSample } from './types/tracking.ts'

export default function App() {
  const observer = useObserver()
  const catalog = useCatalog()
  const link = useRotatorLink()
  const sensor = useWt901()
  const phone = usePhoneOrientation()
  const radio = useIc705Link()
  const [controlMode, setControlMode] = useState<ControlMode>('rotator')
  const [keyboardJog, setKeyboardJog] = useState(false)
  const noteRef = useRef(link.note)
  useEffect(() => {
    noteRef.current = link.note
  })
  const clock = useVirtualClock(() => noteRef.current('模擬過境預演結束'))
  const now = clock.effective
  const live = useLiveLook(catalog.selected, observer.site, now)
  const passes = usePasses(catalog.selected, observer.site)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [mobileTab, setMobileTab] = useState<MobileTab>('sky')
  const linked = controlMode === 'simulator' ? link.status === 'simulator' : controlMode === 'rotator' && link.status === 'open'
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
  const changeControlMode = (next: ControlMode) => {
    if (next === controlMode) return
    tracking.disarm()
    if (controlMode === 'phone') phone.stop()
    if (link.status === 'open' || link.status === 'simulator') link.emergencyStop()
    if (next === 'simulator') void link.setSimulator(true)
    else if (link.status === 'simulator') void link.setSimulator(false)
    setControlMode(next)
  }
  const keyboardJogActive = keyboardJog && (controlMode === 'rotator' || controlMode === 'simulator')
  const heldJog = useKeyboardJog({
    enabled: keyboardJogActive,
    canSend: linked,
    onJog: (command) => {
      tracking.disarm()
      link.jog(command)
    },
    onStop: emergencyStop,
  })
  const aim = controlMode === 'phone' ? (phone.status === 'running' ? phone.pose : null) : controlMode === 'manual' ? sensor.pose : link.position
  const aimLabel = controlMode === 'phone' ? '手機指向' : controlMode === 'manual' ? '天線指向' : '雲台'
  const [pickedPass, setPickedPass] = useState<{ identity: string; index: number } | null>(null)
  const passIdentity = `${catalog.selected?.noradId ?? ''}|${passes.passes.map((pass) => pass.maxElevationTime.getTime()).join(',')}`
  const selectedPassIndex =
    pickedPass?.identity === passIdentity
      ? Math.min(pickedPass.index, passes.passes.length - 1)
      : preferredPassIndex(passes.passes, now)
  const passTracks = useMemo(() => {
    if (!catalog.selected || !observer.site || !passes.computedAt) return [] as LookSample[][]
    return buildPassTracks(
      catalog.selected.line1,
      catalog.selected.line2,
      observer.site,
      passes.passes,
      passes.computedAt,
    )
  }, [catalog.selected, observer.site, passes.computedAt, passes.passes])
  const fallbackMinute = Math.floor(now.getTime() / 60_000)
  const fallbackTrack = useMemo(() => {
    if (!catalog.selected || !observer.site || !passes.computedAt || passes.passes.length > 0) return [] as LookSample[]
    return buildFallbackTrack(
      catalog.selected.line1,
      catalog.selected.line2,
      observer.site,
      fallbackMinute * 60_000,
    )
  }, [catalog.selected, fallbackMinute, observer.site, passes.computedAt, passes.passes.length])
  const fitKey = `${passIdentity}|${selectedPassIndex}|${fallbackMinute}|${observer.site?.latitudeDeg ?? ''}|${observer.site?.longitudeDeg ?? ''}`
  const renderRehearsalBar = () =>
    clock.mode === 'simulation' && clock.range ? (
      <RehearsalBar
        time={clock.effective}
        startMs={clock.range.startMs}
        endMs={clock.range.endMs}
        playing={clock.playing}
        speed={clock.speed}
        atEnd={clock.atEnd}
        onTogglePlay={clock.togglePlay}
        onSpeed={clock.changeSpeed}
        onScrub={clock.scrub}
        onLive={() => {
          tracking.disarm()
          clock.returnToLive()
        }}
      />
    ) : null
  const startRehearsal = (startMs: number, endMs: number, passIndex: number | null) => {
    if (!clock.begin(startMs, endMs)) return
    setPickedPass(passIndex == null ? null : { identity: passIdentity, index: passIndex })
    setMobileTab('sky')
  }

  useEffect(() => {
    const previous = previousLinkStatus.current
    previousLinkStatus.current = link.status
    if (previous !== link.status && (link.status === 'open' || link.status === 'simulator')) setConsoleOpen(true)
  }, [link.status])

  return (
    <div className="dashboard flex h-[100dvh] w-full min-h-0 flex-col overflow-hidden text-radar-ink">
      <TopBar
        now={clock.wall}
        site={observer.site}
        error={observer.error}
        locating={observer.locating}
        onSave={observer.save}
        onLocate={observer.locate}
        link={{ ...link, emergencyStop }}
        controlMode={controlMode}
        onControlMode={changeControlMode}
        sensorConnected={sensor.status === 'open'}
        phoneStatus={phone.status}
        radioConnected={radio.status === 'open'}
      />
      {renderRehearsalBar() ? <div className="shrink-0 md:hidden">{renderRehearsalBar()}</div> : null}
      {controlMode === 'ft8' ? (
        <Ft8Panel radio={radio} />
      ) : controlMode === 'ic705' ? (
        <Ic705RemotePanel radio={radio} />
      ) : (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:grid md:grid-cols-[25%_45%_30%]">
        <div className={mobilePaneClass(mobileTab === 'list')}>
          <LeftSidebar
            catalog={catalog}
            passes={passes}
            hasObserver={observer.site != null}
            now={now}
            selectedPassIndex={selectedPassIndex}
            onSelectPass={(index) => setPickedPass({ identity: passIdentity, index })}
            onRehearsePass={(index) => {
              const pass = passes.passes[index]
              if (!pass?.aos || !pass.los) return
              startRehearsal(pass.aos.getTime(), pass.los.getTime(), index)
            }}
          />
        </div>
        <div className={mobilePaneClass(mobileTab === 'sky')}>
          <CenterStage
            satellite={catalog.selected}
            observer={observer.site}
            look={live.look}
            error={live.error}
            passTracks={passTracks}
            fallbackTrack={fallbackTrack}
            selectedPassIndex={selectedPassIndex}
            fitKey={fitKey}
            rotator={aim}
            aimLabel={aimLabel}
            banner={renderRehearsalBar()}
          />
        </div>
        <div className={mobilePaneClass(mobileTab === 'control')}>
          <RightSidebar
          satellite={catalog.selected}
          observer={observer.site}
          look={live.look}
          epoch={live.epoch}
          error={live.error}
          now={now}
          wallNow={clock.wall}
          onStartRehearsal={(startMs, endMs) => startRehearsal(startMs, endMs, null)}
          rotator={aim}
          controlMode={controlMode}
          radio={radio}
          phonePanel={
            <PhoneSensorPanel
              status={phone.status}
              message={phone.message}
              mount={phone.mount}
              pose={phone.pose}
              accuracyDeg={phone.accuracyDeg}
              azimuthTrimDeg={phone.calibration.azimuthTrimDeg}
              elevationTrimDeg={phone.calibration.elevationTrimDeg}
              canZero={phone.pose != null}
              look={live.look}
              onListen={phone.listen}
              onDenied={phone.deny}
              onStop={phone.stop}
              onMount={phone.setMount}
              onZeroAzimuth={phone.zeroAzimuth}
              onZeroElevation={phone.zeroElevation}
              onTrim={phone.setTrim}
              onClear={phone.clearCalibration}
            />
          }
          manualPanel={
            <Wt901Panel
              supported={sensor.supported}
              status={sensor.status}
              message={sensor.message}
              sample={sensor.sample}
              pose={sensor.pose}
              calibration={sensor.calibration}
              look={live.look}
              onConnect={() => void sensor.connect()}
              onDisconnect={() => void sensor.disconnect()}
              onCalibration={sensor.updateCalibration}
              onZeroAzimuth={sensor.zeroAzimuth}
              onZeroElevation={sensor.zeroElevation}
              onClearCalibration={sensor.clearCalibration}
            />
          }
          linked={linked}
          keyboardJog={keyboardJog}
          onKeyboardJog={setKeyboardJog}
          heldJog={heldJog}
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
      )}
      {controlMode === 'rotator' || controlMode === 'simulator' ? (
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
      ) : null}
      {controlMode === 'ic705' || controlMode === 'ft8' ? null : <MobileTabBar tab={mobileTab} onChange={setMobileTab} />}
    </div>
  )
}

function mobilePaneClass(active: boolean): string {
  return active
    ? 'flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:block'
    : 'hidden h-full min-h-0 min-w-0 overflow-hidden md:block'
}
