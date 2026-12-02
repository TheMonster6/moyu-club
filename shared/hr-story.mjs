import { POINTS, AISLE_X, BOSS } from './office-layout.mjs'

/** An alternate itinerary for the first existing colleague. It uses the wide office aisle throughout. */
export function hrItinerary(seat, forgotten) {
  const steps = []
  let end = 0,
    position = { x: seat.x, z: seat.z }
  function step(action, to, duration, stage, load = 0, door = false, hidden = false, angle = 0) {
    steps.push({
      start: end,
      end: end + duration,
      zone: 'office',
      visit: 0,
      action,
      from: position,
      to,
      angle,
      task: 'hr',
      stage,
      load,
      door,
      hidden,
    })
    end += duration
    position = to
  }
  function walk(to, stage, load = 0, door = false) {
    const dx = to.x - position.x,
      dz = to.z - position.z
    step(
      load ? 'carry' : 'walk',
      to,
      (Math.hypot(dx, dz) * 1000) / 2.8,
      stage,
      load,
      door,
      false,
      Math.atan2(dx, dz),
    )
  }
  const aisle = (z) => ({ x: AISLE_X, z })
  const doorway = aisle(BOSS.front + .72)
  step('stand', position, 700, '电话响了')
  for (const p of [
    seat.approach,
    { x: -3.96, z: -4.545 },
    { x: -0.53, z: -4.3 },
    { x: 0.45, z: -3.565 },
    aisle(3.2),
    POINTS.reception,
  ])
    walk(p, '去前台接电话')
  step('answer', position, 4400, '接前台电话', 0, false, false, 1.1)
  walk(POINTS.printer, '去打印机取件')
  step('collect', position, 3500, '整理打印件', 1, false, false, Math.PI / 2)
  walk(aisle(3.8), '送文件', 2)
  if (forgotten) {
    walk(aisle(-2.7), '送文件', 2)
    step('remember', position, 1900, '糟了，附件还在打印机！', 2)
    walk(aisle(3.8), '折返拿附件', 2)
    walk(POINTS.printer, '折返拿附件', 2)
    step('collect', position, 1500, '找到了，重新装订', 3, false, false, Math.PI / 2)
    walk(aisle(3.8), '抱文件去老板办公室', 3)
  }
  walk(doorway, '抱文件去老板办公室', 3)
  step('knock', position, 1500, '敲老板的门', 3, false, false, Math.PI)
  step('carry', position, 650, '门开了', 3, true, false, Math.PI)
  walk(aisle(-14.15), '进去交文件', 3, true)
  step('idle', position, 4500, '在老板办公室', 0, false, true)
  step('carry', position, 650, '会客结束', 5, true, true)
  walk(doorway, '出来又多了一摞', 5, true)
  step('remember', position, 1900, '怎么比刚才还多？', 5)
  for (const p of [
    aisle(-4.42),
    { x: 0.45, z: -3.81 },
    { x: -1.02, z: -4.3 },
    { x: -5.92, z: -4.79 },
    seat.approach,
    { x: seat.x, z: seat.z },
  ])
    walk(p, '带批注回工位', 5)
  step('sit', position, 850, '整理批注', 0, false, false, seat.yaw)
  return steps
}
