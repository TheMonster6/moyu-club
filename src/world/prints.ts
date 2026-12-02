import { Studio } from './model'

export function createPrints(s: Studio) {
  const panorama = (mode: 'day' | 'dusk' | 'night') =>
    s.canvas(1024, 390, (c) => {
      const night = mode === 'night',
        dusk = mode === 'dusk'
      const sky = c.createLinearGradient(0, 0, 0, 390)
      sky.addColorStop(0, night ? '#314f72' : dusk ? '#b196aa' : '#acd3cf')
      sky.addColorStop(0.63, night ? '#69819a' : dusk ? '#f4ba9b' : '#f4e2b9')
      sky.addColorStop(1, night ? '#9aa0a3' : dusk ? '#eab187' : '#ffd19a')
      c.fillStyle = sky
      c.fillRect(0, 0, 1024, 390)
      c.fillStyle = night ? '#ffe7ad' : '#fff1c4'
      c.beginPath()
      c.arc(737, dusk ? 165 : 94, night ? 31 : 54, 0, Math.PI * 2)
      c.fill()
      if (night)
        for (let i = 0; i < 42; i++) {
          c.fillStyle = '#eee6c1'
          c.fillRect((421 * i) % 1024, 13 + ((61 * i) % 157), 2, 2)
        }
      for (let layer = 0; layer < 2; layer++)
        for (let i = 0; i < 18; i++) {
          const x = ((i * 68 + layer * 35) % 1051) - 38,
            y = 150 + ((i * 47 + layer * 65) % 122) + layer * 38
          c.fillStyle = night
            ? layer
              ? '#3c616d'
              : '#68828b'
            : dusk
              ? layer
                ? '#9d9983'
                : '#baac96'
              : layer
                ? '#93b29b'
                : '#bfc8ae'
          c.fillRect(x, y, 52 + (i % 3) * 12, 390 - y)
          c.fillRect(x + 7, y - 7, 37, 7)
          if (i % 3 === 1) c.fillRect(x + 16, y - 20, 11, 16)
          c.fillStyle = night ? '#eac98c' : layer ? '#c8d1ae' : '#e0d7b5'
          for (let k = 0; k < 5; k++)
            for (let j = 0; j < 3; j++)
              c.fillRect(x + 7 + j * 13, y + 10 + k * 20, 5, 8)
        }
      for (let i = 0; i < 50; i++) {
        c.fillStyle = (
          night
            ? ['#36595d', '#486961', '#36565d']
            : ['#91ac8e', '#9eb696', '#729a81']
        )[i % 3]
        c.beginPath()
        c.ellipse(
          i * 25,
          376 + (i % 5) * 7,
          34,
          19 + ((i * 7) % 23),
          -0.15,
          0,
          Math.PI * 2,
        )
        c.fill()
      }
    })
  const window = panorama('day'),
    windowMaps = {
      day: window.map,
      dusk: panorama('dusk').map,
      night: panorama('night').map,
    }
  const art = s.canvas(420, 550, (c) => {
    c.fillStyle = '#f5e5be'
    c.fillRect(0, 0, 420, 550)
    c.fillStyle = '#2a6252'
    c.font = 'bold 33px Arial'
    c.fillText('摸鱼万岁', 32, 53)
    c.fillStyle = '#bd6947'
    c.font = 'bold 15px monospace'
    c.fillText('SLACK BREAK CLUB', 34, 83)
    c.save()
    c.beginPath()
    c.rect(30, 105, 360, 334)
    c.clip()
    c.fillStyle = '#90b6a0'
    c.fillRect(30, 105, 360, 334)
    c.fillStyle = '#f8ca7b'
    c.beginPath()
    c.arc(298, 186, 59, 0, 2 * Math.PI)
    c.fill()
    c.fillStyle = '#376e5b'
    c.beginPath()
    c.moveTo(17, 389)
    c.bezierCurveTo(90, 296, 170, 310, 253, 233)
    c.bezierCurveTo(340, 172, 385, 265, 433, 226)
    c.lineTo(450, 500)
    c.lineTo(17, 500)
    c.fill()
    c.fillStyle = '#e39465'
    c.beginPath()
    c.moveTo(15, 394)
    c.bezierCurveTo(159, 348, 179, 369, 309, 291)
    c.bezierCurveTo(390, 241, 410, 312, 441, 307)
    c.lineTo(441, 461)
    c.lineTo(15, 461)
    c.fill()
    c.fillStyle = '#f6d79a'
    c.beginPath()
    c.moveTo(56, 450)
    c.bezierCurveTo(101, 390, 310, 370, 278, 339)
    c.bezierCurveTo(244, 315, 315, 298, 322, 295)
    c.bezierCurveTo(283, 318, 292, 324, 308, 332)
    c.bezierCurveTo(370, 366, 194, 412, 166, 450)
    c.fill()
    c.restore()
    c.fillStyle = '#2b6253'
    c.font = 'bold 54px Arial'
    c.fillText('TAKE FIVE', 30, 503)
    c.fillStyle = '#a46b4e'
    c.fillRect(33, 517, 354, 3)
  })
  const notice = s.canvas(640, 300, (c) => {
    c.fillStyle = '#bd955f'
    c.fillRect(0, 0, 640, 300)
    for (let i = 0; i < 430; i++) {
      c.fillStyle = i % 2 ? '#b48a57' : '#c9a378'
      c.fillRect((113 * i) % 639, (79 * i) % 300, 2, 2)
    }
    const notes = [
      [25, 20, 135, 187, -0.06],
      [189, 44, 109, 111, 0.06],
      [325, 23, 140, 164, -0.04],
      [488, 57, 124, 132, 0.09],
      [193, 188, 156, 78, -0.04],
      [419, 200, 141, 71, 0.02],
    ]
    const colors = [
      '#fce9bc',
      '#b0ccc0',
      '#edab82',
      '#eac673',
      '#f3d9b1',
      '#ebc9b9',
    ]
    notes.forEach(([x, y, w, h, r], i) => {
      c.save()
      c.translate(x, y)
      c.rotate(r)
      c.fillStyle = colors[i]
      c.fillRect(0, 0, w, h)
      c.fillStyle = i % 2 ? '#568476' : '#ab7350'
      for (let j = 0; j < 3; j++)
        c.fillRect(15, 38 + j * 16, w * (0.55 - j * 0.065), 4)
      if (i === 0) {
        c.fillStyle = '#6f9a82'
        c.beginPath()
        c.arc(w / 2, h * 0.75, 21, 0, Math.PI * 2)
        c.fill()
      }
      c.fillStyle = '#c15d43'
      c.beginPath()
      c.arc(w / 2, 9, 4, 0, 2 * Math.PI)
      c.fill()
      c.restore()
    })
  })
  const sign = s.canvas(700, 140, (c) => {
    c.fillStyle = '#427760'
    c.fillRect(0, 0, 700, 140)
    c.strokeStyle = '#c5d6b1'
    c.lineWidth = 4
    c.strokeRect(8, 8, 684, 124)
    c.fillStyle = '#fff1c7'
    c.textAlign = 'center'
    c.font = 'bold 72px Arial'
    c.fillText('SLACK BREAK CLUB', 350, 95,640)
  })
  const screen = (style: string) =>
    s.canvas(240, 145, (c) => {
      c.fillStyle = style === 'code' ? '#284e48' : '#e7d5b6'
      c.fillRect(0, 0, 240, 145)
      c.fillStyle = style === 'code' ? '#40746c' : '#91ad95'
      c.fillRect(0, 0, 240, 16)
      for (let i = 0; i < 3; i++) {
        c.fillStyle = ['#e99772', '#e8c978', '#c0cfaa'][i]
        c.beginPath()
        c.arc(9 + i * 9, 8, 2.8, 0, Math.PI * 2)
        c.fill()
      }
      if (style === 'code') {
        for (let k = 0; k < 7; k++) {
          c.fillStyle = ['#a7c9aa', '#edb786', '#e3d9ac'][k % 3]
          c.fillRect(18 + (k % 3) * 12, 27 + k * 13, 58 + ((k * 23) % 100), 4)
        }
      } else if (style === 'design') {
        c.fillStyle = '#f5e5c0'
        c.fillRect(12, 27, 145, 99)
        c.fillStyle = '#e99476'
        c.beginPath()
        c.arc(86, 73, 31, 0, Math.PI * 2)
        c.fill()
        c.fillStyle = '#78a58b'
        c.fillRect(93, 83, 43, 29)
        for (let i = 0; i < 4; i++) {
          c.fillStyle = ['#d69171', '#86aa98', '#bda274', '#c6aeaa'][i]
          c.fillRect(173, 30 + i * 24, 46, 14)
        }
      } else if (style === 'sunset') {
        c.fillStyle = '#f1bb88'
        c.fillRect(0, 19, 240, 126)
        c.fillStyle = '#ffdda0'
        c.beginPath()
        c.arc(157, 62, 24, 0, Math.PI * 2)
        c.fill()
        for (let i = 0; i < 3; i++) {
          c.fillStyle = ['#8fa98b', '#719883', '#497d71'][i]
          c.beginPath()
          c.moveTo(-5, 84 + i * 20)
          c.bezierCurveTo(63, 145 - i * 19, 155, 26 + i * 29, 245, 75 + i * 19)
          c.lineTo(245, 145)
          c.lineTo(0, 145)
          c.fill()
        }
      } else {
        for (let i = 0; i < 3; i++) {
          c.fillStyle = ['#e8ac7d', '#b3c7aa', '#e0b9a7'][i]
          c.fillRect(10 + i * 74, 29, 65, 98)
          c.fillStyle = '#fcf0d5'
          c.fillRect(16 + i * 74, 46, 52, 25)
          c.fillRect(16 + i * 74, 80, 52, 30)
        }
      }
    })
  const screens: Record<string, ReturnType<typeof screen>> = {}
  for (const name of ['code', 'design', 'sunset', 'notes'])
    screens[name] = screen(name)
  return { window, windowMaps, art, notice, sign, screens }
}
