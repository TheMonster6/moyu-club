export type PlaySpace = 'office' | 'pantry' | 'arcade'
export type PilotCommand = 'work' | 'coffee' | 'lounge' | 'game'
export type PilotStyle = 'balanced' | 'focused' | 'social'
export type PilotStep = {
  space: PlaySpace
  command: PilotCommand
  durationMs: number
  until: number
}

/** Seed only the avatar's fictional activity, independent of local device use. */
export function seededPilotRandom(seed: number | string) {
  let state = 2166136261
  for (const c of String(seed))
    state = Math.imul(state ^ c.charCodeAt(0), 16777619)
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

type Activity = [
  space: PlaySpace,
  command: PilotCommand,
  minSeconds: number,
  maxSeconds: number,
]
const work: Activity = ['office', 'work', 44, 82]
const coffee: Activity = ['pantry', 'coffee', 16, 30]
const rest: Activity = ['arcade', 'lounge', 15, 25]
const game: Activity = ['arcade', 'game', 19, 35]

// Each space has a cumulative trip table. In the office these thresholds
// choose work/coffee/rest/game, in the pantry work/coffee/rest, and in the
// arcade work/game/coffee. The default is the original pilot's schedule.
const patterns = {
  balanced: {
    office: [0.58, 0.79, 0.89],
    pantry: [0.78, 0.9],
    arcade: [0.73, 0.86],
    workTime: 1,
    outingTime: 1,
  },
  focused: {
    office: [0.83, 0.92, 0.96],
    pantry: [0.91, 0.96],
    arcade: [0.9, 0.95],
    workTime: 1.4,
    outingTime: 0.75,
  },
  social: {
    office: [0.32, 0.64, 0.81],
    pantry: [0.49, 0.72],
    arcade: [0.44, 0.74],
    workTime: 0.8,
    outingTime: 1.35,
  },
}

export function choosePilotStep({
  space,
  now,
  style = 'balanced',
  random = Math.random,
}: {
  space: PlaySpace
  now: number
  style?: PilotStyle
  random?: () => number
}): PilotStep {
  const choice = random()
  const pattern = patterns[style]
  let activity: Activity
  if (space === 'office') {
    const [desk, breakRoom, restStop] = pattern.office
    activity =
      choice < desk
        ? work
        : choice < breakRoom
          ? coffee
          : choice < restStop
            ? rest
            : game
  } else if (space === 'pantry') {
    const [desk, breakRoom] = pattern.pantry
    activity = choice < desk ? work : choice < breakRoom ? coffee : rest
  } else {
    const [desk, arcade] = pattern.arcade
    activity = choice < desk ? work : choice < arcade ? game : coffee
  }
  const [destination, command, minSeconds, maxSeconds] = activity
  const timeScale = command === 'work' ? pattern.workTime : pattern.outingTime
  const durationMs = Math.round(
    (minSeconds + (maxSeconds - minSeconds) * random()) * 1000 * timeScale,
  )
  return { space: destination, command, durationMs, until: now + durationMs }
}

/** A manual gesture may temporarily preempt an enabled pilot. The explicit
 * "我来接管" control disables it until the player enables it again. */
export function manualPilotUntil(now: number, pauseMs = 60_000) {
  return now + Math.max(0, pauseMs)
}
