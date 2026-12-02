import * as T from 'three'
import {Studio} from './model'
import {seats,worldSeats} from './navigation'
import type {AvatarAnchor} from './avatar'

export type PropKind='unplug'|'sticky'|'squeak'|'tea'
export interface PlayActor {
  position:T.Vector3
  atSeat:boolean
  seat:number
  yaw:number
  allowPlay?:boolean
  anchor:(part:AvatarAnchor,out:T.Vector3)=>T.Vector3
}

/** Templates share room-owned art. Repeated throws, handoffs and stickers allocate no new textures. */
export function mischiefProps(s:Studio){
  const templates=new Map<PropKind,T.Group>(),p=new T.Vector3(),q=new T.Vector3()
  const B=s.box.bind(s),O=s.oval.bind(s),C=s.cyl.bind(s),R=s.rod.bind(s)
  function build(kind:PropKind){
    const root=new T.Group(),art=s.group(root);art.name='art'
    switch(kind){
      case 'unplug':{
        B(art,0,0,0,.242,.167,.133,'#edb76c',.044);B(art,-.089,0,0,.037,.177,.141,'#df9766',.016)
        for(const z of [-.036,.036])B(art,.148,.014,z,.109,.042,.024,'#cbd3c5',.008)
        const cord=[[-.105,0,0],[-.20,-.047,.02],[-.246,-.156,.034],[-.34,-.18,.056],[-.441,-.097,.050],[-.53,-.10,.027]]
        for(let i=1;i<cord.length;i++)R(art,cord[i-1],cord[i],.025,'#58695c')
        const sparks=s.group(root,.22,.13,0);sparks.name='spark'
        for(let i=0;i<3;i++){const ray=s.group(sparks,0,0,0,i*.73);ray.rotation.z=.30-i*.51;R(ray,[0,0,0],[.046,.085,0],.015,'#facb64');R(ray,[.046,.085,0],[.020,.094,0],.014,'#ffdd82');R(ray,[.020,.094,0],[.076,.193,0],.011,'#f4c371')}
        s.batch(sparks);break
      }
      case 'sticky':{
        B(art,0,0,0,.405,.37,.019,'#f1bf64',.012)
        const paper=s.canvas(320,286,c=>{
          c.fillStyle='#ffe599';c.fillRect(0,0,320,286);c.fillStyle='#f8ce75';c.beginPath();c.moveTo(278,0);c.lineTo(320,44);c.lineTo(320,0);c.fill();
          c.fillStyle='#7da698';c.fillRect(113,8,92,20)
          c.fillStyle='#689b91';c.beginPath();c.ellipse(165,107,66,41,-.08,0,Math.PI*2);c.fill()
          c.beginPath();c.moveTo(109,108);c.lineTo(66,78);c.lineTo(70,136);c.fill()
          c.fillStyle='#f1c979';c.beginPath();c.moveTo(152,91);c.lineTo(125,61);c.lineTo(177,75);c.fill()
          c.fillStyle='#284f49';c.beginPath();c.arc(203,99,5.3,0,Math.PI*2);c.fill()
          c.fillStyle='#3e695c';c.textAlign='center';c.font='bold 69px "Microsoft YaHei",sans-serif';c.fillText('摸鱼中',160,229,274)
          c.fillStyle='#c69e59';c.fillRect(61,250,197,3)
        })
        s.card(art,0,0,.012,.398,.361,paper);break
      }
      case 'squeak':{
        O(art,0,.035,0,.365,.257,.36,'#eec653');O(art,0,.174,.071,.275,.258,.25,'#f3d364')
        O(art,0,.151,.211,.166,.066,.115,'#e88c55')
        for(const side of [-1,1]){O(art,side*.085,.205,.157,.044,.046,.032,'#4b5147');const wing=O(art,side*.147,.060,-.025,.086,.133,.192,'#e8b34e');wing.rotation.x=.35}
        O(art,0,.112,-.153,.112,.131,.118,'#eed06b')
        for(let i=0;i<2;i++){
          const wave=s.group(root);wave.name='wave'+i
          const path=[[0,-.12,0],[.049,-.066,0],[.066,0,0],[.049,.066,0],[0,.12,0]]
          for(let n=1;n<path.length;n++)R(wave,path[n-1],path[n],.009,i?'#e5b260':'#f5ce80')
          s.batch(wave)
        }
        break
      }
      case 'tea':{
        C(art,0,.024,0,.123,.082,.302,'#d5a478',28);C(art,0,.048,0,.115,.106,.091,'#78a994',28)
        C(art,0,.181,0,.135,.130,.029,'#f4e4bf',28);O(art,0,.198,0,.241,.071,.241,'#ecd9b4')
        R(art,[.025,.206,0],[.073,.374,.008],.020,'#ba7663');O(art,.074,.374,.008,.038,.012,.038,'#735147')
        for(let i=0;i<12;i++){const ang=i*2.39996;O(art,Math.cos(ang)*.086,-.084+(i%3)*.016,Math.sin(ang)*.086,.038,.036,.038,'#594d43')}
        O(art,0,.051,.112,.066,.045,.018,'#f1dab0');break
      }
    }
    s.batch(art);root.traverse(obj=>{obj.layers.set(1);obj.castShadow=false});return root
  }
  function create(kind:PropKind,scene:T.Scene){
    if(!templates.has(kind))templates.set(kind,build(kind))
    const obj=templates.get(kind)!.clone();scene.add(obj);return obj
  }
  function position(kind:PropKind,obj:T.Group,from:PlayActor,to:PlayActor,age:number,flight:number,camera:T.Camera){
    const t=Math.min(1,age/flight),ease=t*t*(3-2*t),art=obj.getObjectByName('art')!
    from.anchor('hand',p);to.anchor(kind==='sticky'?'back':'hand',q)
    if(kind==='unplug'){
      const seat=worldSeats[to.seat];if(!seat){obj.visible=false;return}
      if(to.seat>=seats.length){
        obj.position.set(seat.x-.42-.18*ease,1.08+Math.sin(t*Math.PI)*.12,seat.benchZ+.22+.11*ease)
        art.rotation.set(.10,0,-.14+.10*Math.sin(age*8))
      }else{
        obj.position.set(seat.x+seat.sign*(.42+.20*ease),1.36+Math.sin(t*Math.PI)*.11,seat.benchZ+seat.sign*(.31+.16*ease))
        art.rotation.set(.10,seat.sign===1?0:Math.PI,-.19+.13*Math.sin(age*8))
      }
      const spark=obj.getObjectByName('spark')!
      spark.visible=age<1.36;spark.scale.setScalar(.78+.36*Math.abs(Math.sin(age*12)));return
    }
    if(kind==='sticky'){
      obj.position.lerpVectors(p,q,ease);obj.position.y+=Math.sin(t*Math.PI)*.15
      obj.rotation.set(0,to.yaw+Math.PI,Math.sin(t*Math.PI)*.39-.10)
      const pop=1+.18*Math.max(0,1-Math.abs(age-flight-.056)/.09);art.scale.setScalar(pop);return
    }
    if(kind==='squeak'){
      obj.position.copy(p);obj.position.y+=.081;art.rotation.y=Math.atan2(camera.position.x-p.x,camera.position.z-p.z)+.5
      const squeeze=Math.max(0,Math.sin(age*13));art.scale.set(1+squeeze*.14,1-squeeze*.26,1+squeeze*.12)
      for(let i=0;i<2;i++){
        const ring=obj.getObjectByName('wave'+i)!,wave=(age*1.75+i*.5)%1
        ring.quaternion.copy(camera.quaternion);ring.position.set(1,0,0).applyQuaternion(camera.quaternion).multiplyScalar(.22+wave*.22)
        ring.position.y+=.12+wave*.10;ring.scale.setScalar(.72+wave*.55);ring.visible=wave<.80
      }
      return
    }
    obj.position.lerpVectors(p,q,ease);obj.position.y+=.06+Math.sin(Math.PI*t)*.18
    art.rotation.set(0,to.yaw,.09*Math.sin(t*Math.PI));obj.scale.setScalar(1.13)
  }
  return {create,position}
}
