import test from 'node:test'
import assert from 'node:assert/strict'
import { choosePilotStep, manualPilotUntil, seededPilotRandom } from '../src/play/pilot.ts'

function simulate(seed,style) {
  const random = seededPilotRandom(seed)
  let space = 'office', now = 1000
  const steps = []
  for (let i=0; i<180; i++) {
    const step = choosePilotStep({space,now,random,style})
    assert.equal(step.until, now+step.durationMs)
    assert.ok(step.durationMs>0)
    if(!style || style==='balanced') assert.ok(step.durationMs>=15_000 && step.durationMs<=82_000)
    steps.push(step)
    now = step.until
    space = step.space
  }
  return steps
}
test('seeded agent follows repeatable work, coffee and arcade trips', () => {
  const steps = simulate('试验-A')
  assert.deepEqual(steps,simulate('试验-A'))
  assert.notDeepEqual(steps,simulate('试验-B'))
  assert.deepEqual(new Set(steps.map(s=>s.command)),new Set(['work','coffee','lounge','game']))
  const working = steps.filter(s=>s.command==='work').reduce((sum,s)=>sum+s.durationMs,0)
  assert.ok(working / steps.reduce((sum,s)=>sum+s.durationMs,0) > .6)
})
test('pilot styles change work, trip frequency and stop durations without changing the default sequence', () => {
  const seed='三种风格的同一天'
  const schedule=style=>{
    const steps=simulate(seed,style)
    const work=steps.filter(s=>s.command==='work')
    const other=steps.filter(s=>s.command!=='work')
    const totalMs=steps.at(-1).until-1000
    const travel=steps.filter((s,i)=>s.space!==(i?steps[i-1].space:'office'))
    const average=items=>items.reduce((sum,s)=>sum+s.durationMs,0)/items.length
    return {workStops:work.length,workStay:average(work),outingStay:average(other),tripsPerHour:travel.length*3600000/totalMs}
  }
  assert.deepEqual(simulate(seed,'balanced'),simulate(seed))
  const [focused,balanced,social]=['focused','balanced','social'].map(schedule)
  for(const key of ['workStops','workStay']) assert.ok(focused[key]>balanced[key] && balanced[key]>social[key],key)
  for(const key of ['tripsPerHour','outingStay']) assert.ok(focused[key]<balanced[key] && balanced[key]<social[key],key)
})
test('manual hold follows supplied clock, never ends before the gesture', () => {
  assert.equal(manualPilotUntil(100),60100)
  assert.equal(manualPilotUntil(100,1200),1300)
  assert.equal(manualPilotUntil(100,-40),100)
})
