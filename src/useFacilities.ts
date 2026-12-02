import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  newAmenities,
  useAmenity,
  leaveEquipment,
  type Amenities,
  type FacilityCommand,
} from '../shared/amenities.mjs'
import { POINTS, MILLS, POOL } from '../shared/office-layout.mjs'
import type { useOffice } from './useOffice'
import type { createOffice } from './world'
import { appStorageKey } from './data'
export type FacilityPanel = 'fitness' | 'pool' | 'hr' | 'boss'
type World = ReturnType<typeof createOffice>
type Props = {
  o: ReturnType<typeof useOffice>
  world: RefObject<World | null>
  id: string
  space: string
  spaceVersion: number
  shift: string
  hrRound: number
  manual: () => void
  notify: (s: string) => void
}
const savedKey = appStorageKey('moyu.practice-table.v1')
function initial() {
  try {
    return newAmenities(JSON.parse(sessionStorage.getItem(savedKey) || 'null') || undefined)
  } catch {
    return newAmenities()
  }
}
export function useFacilities({
  o,
  world,
  id,
  space,
  spaceVersion,
  shift,
  hrRound,
  manual,
  notify,
}: Props) {
  const preview = !o.room,
    [demo, setDemo] = useState(initial),
    [panel, setPanel] = useState<FacilityPanel | null>(null)
  const [travelling, setTravelling] = useState(''),
    [busy, setBusy] = useState(false)
  const local = useRef(demo),
    plan = useRef<{ key: string; cmd: FacilityCommand } | null>(null),
    lock = useRef(false)
  const session = [o.room?.id || 'demo', id, space, spaceVersion, shift === 'off'].join('/'),
    latest = useRef(session)
  latest.current = session
  const state = preview ? demo : o.amenities
  function save(s: Amenities) {
    local.current = s
    setDemo(s)
  }
  function cancel() {
    plan.current = null
    setTravelling('')
  }
  useEffect(() => {
    cancel()
    setPanel(null)
    if (preview) save(leaveEquipment(local.current, id, true))
  }, [session, space, shift === 'off'])
  function open(which: FacilityPanel, focus?: keyof typeof POINTS) {
    if (which !== panel) cancel()
    setPanel(which)
    if (focus) world.current?.focusFacility(focus)
  }
  function close() {
    cancel()
    setPanel(null)
  }
  async function act(cmd: FacilityCommand) {
    if (lock.current) return
    if (space !== 'office' || shift === 'off' || (!preview && o.link !== '实时已连接')) {
      notify('请先回到已连接的办公区')
      return
    }
    lock.current = true
    setBusy(true)
    try {
      let result: Amenities
      if (preview) {
        result = useAmenity(local.current, { id }, cmd, Date.now(), hrRound)
        save(result)
        if (cmd.action === 'pool.shoot' || cmd.action === 'pool.rack')
          sessionStorage.setItem(
            savedKey,
            JSON.stringify({ balls: result.pool.balls, serial: result.pool.serial }),
          )
      } else {
        result = (
          await o.api('/amenities', {
            method: 'POST',
            body: JSON.stringify({ ...cmd, spaceVersion }),
          })
        ).amenities
        if (latest.current !== session) return
        o.applyAmenities(result)
      }
      switch (cmd.action) {
        case 'mill.join':
          world.current?.command('mountMill', String(cmd.index))
          break
        case 'pool.join':
          world.current?.command('poolAim')
          break
        case 'pool.shoot':
          world.current?.command('cueStrike')
          break
        case 'door.knock':
          world.current?.command('knock')
          notify('笃笃。会客灯亮了。')
          break
        case 'hr.pickup':
          world.current?.command('collect')
          notify('已接过附件，可以送去老板门口。')
          break
        case 'hr.deliver':
          world.current?.command('knock')
          notify('阿栈：附件收到了，多谢！')
          break
        case 'leave': {
          const was = state.mills.findIndex((m) => m?.id === id)
          if (was >= 0) world.current?.command('dismountMill', String(was))
          else world.current?.command('idle')
          break
        }
      }
    } catch (e) {
      notify((e as Error).message)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function perform(cmd: FacilityCommand, key?: keyof typeof POINTS) {
    if (!world.current || !id || shift === 'off') {
      notify('请先进场，再使用设施')
      return
    }
    manual()
    cancel()
    if (key) {
      plan.current = { key, cmd }
      setTravelling(key)
      world.current.command('facility', key)
    } else void act(cmd)
  }
  function arrived(key: string) {
    const trip = plan.current
    if (!trip || trip.key !== key) return
    cancel()
    void act(trip.cmd)
  }
  function onPose(x: number, z: number) {
    if (!preview) return
    const current = local.current
    const i = current.mills.findIndex((m) => m?.id === id)
    if (
      (i >= 0 && Math.hypot(x - MILLS[i].x, z - MILLS[i].z) > 2.2) ||
      (current.pool.players.includes(id) && Math.hypot(x - POOL.x, z - POOL.z) > 3.15)
    )
      save(leaveEquipment(current, id))
  }
  return { state, panel, busy, travelling, open, close, cancel, perform, arrived, onPose }
}
