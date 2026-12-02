import { FishSymbol, Fish } from 'lucide-react'
export function Brand() {
  return (
    <span className="brand" data-origin="moyu-tm666-club">
      <span className="brandtile">
        <Fish size={29} strokeWidth={2.65} />
      </span>
      <span>
        <b>摸鱼万岁</b>
        <small>© TheMonster666</small>
      </span>
    </span>
  )
}
export function AvatarMark() {
  return <FishSymbol size={15} />
}
