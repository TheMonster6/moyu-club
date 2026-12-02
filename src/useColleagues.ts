import {useEffect,useState} from 'react'
import {sampleOfficeBots} from '../shared/ai-office.mjs'
import type {AiColleague} from './useOffice'

export function aiActivity(bot:AiColleague) {
  if(bot.hr && (bot.activity==='hr'||bot.activity==='code'))return bot.hr.stage
  switch(bot.pose.action) {
    case 'walk':
      return bot.activity==='coffee'?'去喝咖啡':bot.activity==='game'?'去玩街机':'回工位'
    case 'sit': return '正在落座'
    case 'stand': return '起身活动'
    case 'type': return '正在码字'
    case 'drink': return '喝咖啡'
    case 'game': return '玩街机'
    default: return bot.space==='office'?'在工位':bot.space==='pantry'?'在茶水间':'在休息区'
  }
}

// The offline showroom runs its own sample. Signed-in offices only consume server snapshots.
export function useColleagues(preview:boolean, live:AiColleague[]) {
  const [demo,setDemo]=useState<AiColleague[]>([])
  useEffect(()=>{
    if(!preview)return
    const start=performance.now()
    let previous=''
    function sample(){
      if(document.hidden)return
      const next=sampleOfficeBots('showroom',performance.now()-start)
      const key=next.map(b=>[b.id,b.space,b.pose.action,b.pose.x,b.pose.z,b.pose.angle,b.hr?.stage,b.hr?.door,b.hr?.hidden].join('/')).join('|')
      if(previous!==key){previous=key;setDemo(next)}
    }
    sample()
    const timer=setInterval(sample,350)
    return()=>clearInterval(timer)
  },[preview])
  return preview?demo:live
}
