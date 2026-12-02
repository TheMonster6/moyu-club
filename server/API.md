# 摸鱼万岁客户端接口

所有 HTTP 路径均以 `/api` 开头。使用 JSON 和 `Authorization: Bearer <token>`。失败统一返回 `{error: 中文原因}` 和对应 HTTP 状态。时间戳为毫秒，用户和房间 ID 为字符串。登录只保留最新会话。客户端使用同源相对地址。

## 账号与办公室

- `POST /register` 和 `POST /login` 发送 `{username,password,nickname?}`，返回 `{token,user,room}`。用户名长度 3–40，密码 8–128。注册后 `room:null`。
- `GET /me` 返回 `{user,room}`。`POST /logout` 注销当前凭证。
- `PATCH /profile` 接受 `{nickname,avatar,job,signature,appearance,decoration,schedule}` 的任意子集。`avatar` 为短文本或 emoji。`appearance`、`decoration`、`schedule` 为对象。返回 `{user}`。
- `POST /rooms` 传 `{name}` 创建；`POST /rooms/join` 传 `{code}` 加入。返回 `{room,user}`。`room={id,name,code,capacity,theme}`，真人容量为 24。工位号 0–23 分作四组六席，系统优先分配同组邻座，保留已有席位。每人一个当前房间。
- `GET /room` 返回 `{room,members,bots,amenities,unread,invites}`。`members` 包含本人及离线成员。`User={id,username?,nickname,avatar,job,signature,appearance,decoration,schedule?,seat,online,status,pose,shift}`。`pose={x,z,angle,action}` 或 null，`shift` 为 `idle|working|overtime|off`。`unread` 是可见未读消息数量。`POST /room/seat` 传 `{seat}`。`PATCH /room` 传 `{theme}`，仅创建人。
- `PATCH /status` 接受 `{name,text,emoji,visibility,duration,action}`。visibility 为 `room|private`，duration 为分钟，0 表示持续。返回 `{user}`。`POST /shift` 传 `{mode:'working'|'overtime'|'off',desk?:object}`。`GET /history` 返回 `{items:[{mode,at,desk}]}`。

## 房间社交

- `GET /messages` 为群聊，`GET /messages?peer=ID` 为私聊，返回 `{items,unread}`。不会自动已读；`POST /messages/read` 发送 `{peer?:ID}` 标记该频道已读。`POST /messages` 发送 `{text,to?:ID}`。返回 `{item}`。消息 `{id,from,to,text,at}`，群聊 `to:null`。
- `GET /invites` 返回 `{items}`。`POST /invites` 发送 `{to,kind}`；kind 为 `coffee|lunch|leave|wave`。`POST /invites/:id` 传 `{decision:'accepted'|'declined'}`，只允许收件人处理。返回 `{item}`。邀请 `{id,from,to,kind,state,at}`，初始 `pending`，可忽略。仅通知，接受方自主移动。
- `GET /foods` 返回 `{items}`。`POST /foods` 传 `{name,description,price,image}`。图片可使用 data URL (JPEG/PNG/WebP，最多 320 KiB 图像) 或 HTTPS 图片地址。`POST /foods/:id/vote` 切换本日自己的午餐投票，`POST /foods/:id/reviews` 传 `{rating:1..5,text}`。食物 `{id,from,name,description,price,image,votes,voted,rating,reviews:[{id,from,text,rating,at}],at}`。`GET /foods/random` 返回 `{item}`。投票、点评和新增均返回 `{item}`。
- `GET /posts` 返回 `{items}`。`POST /posts` 传 `{category,text}`。`POST /posts/:id/like` 切换点赞，`POST /posts/:id/comments` 传 `{text}`。帖子 `{id,from,category,text,likes,liked,comments:[{id,from,text,at}],at}`，写入均返回 `{item}`。`DELETE /posts/:id` 和 `DELETE /comments/:id` 删除本人内容。`POST /reports` 传 `{type:'post'|'comment',id,reason}`。`POST /blocks` 传 `{userId}` 屏蔽成员，`DELETE /blocks/:id` 解除。`GET /blocks` 返回 `{items:[成员ID]}`。
- `POST /feedback` 传 `{text}` 保存反馈。

## WebSocket

连接同源 `/ws`，连接打开后立即发 `{type:'auth',token}`。认证成功收到 `{type:'snapshot',room,members,unread,invites}`。收到 4001 关闭码表示凭证失效；4003 表示需要加入办公室。其他意外断开可重连，用新快照恢复。重复连接只保留同一账号最新连接，旧连接关闭码 4002。

客户端发送 `{type:'pose',x,z,angle,action}`，建议不超过 10 Hz。服务器发送 `{type:'pose',id,x,z,angle,action}`。`action` 为动画标识字符串。其他推送包括 `{type:'member',user}`（含上下线/资料变动），`{type:'left',id}`，`{type:'message',item}`，`{type:'invite',item}`，`{type:'refresh',scope:'foods'|'posts'|'room'|'blocks'}`。群聊、私聊、邀请和内容创建统一用 HTTP。发送方也会收到推送，按 ID 去重。

## 历史记录和静默处理

- `GET /messages/unread` 返回 `{items:[{peer,count,latest}]}`，其中群聊的 peer 为 null。通过 `POST /messages/read` 的可选整数 `through` 仅标记截至已显示 ID 的消息。消息、帖子和美食列表支持 `?before=最早ID` 向前分页，每次最多 100 条消息或 50 条帖子、美食。
- 收件人也可提交邀请决策 `ignored`。该决定仅向收件人同步，发送方看到原有邀请仍是已发送待回复，并可发出新的邀请。
- 已离开房间的同事保留其在原房间的聊天历史。查询要求本人参与过该私聊，发送新消息时双方必须同屋。
- 状态包含可空的 `expiresAt` 时间戳。时间到期后服务清理并重新广播成员状态。会话有效期为登录后 30 天。

## 本机管理

`schedule` 可含 `start`、`end`（HH:mm）及布尔值 `journal`。关闭 journal 后的新班次继续更新角色，跳过手账写入。GET /history 返回最近 100 条 items、所有已记入的下班车票数 departures、当前已解锁的称号数组 titles。用户可通过 PATCH /profile 的 appearance.title 佩戴已得称号，服务端会验证资格。

默认仅监听 `127.0.0.1:4174`。SQLite 文件位于 `data/office.sqlite` 或 `DATA_DIR` 指定的目录。`HOST`、`PORT` 可供受信内网测试部署使用。启动命令为 `node server/index.mjs`。公开健康探测 `GET /api/health` 返回 `{ok:true,app:'off-work-run'}`。

本机管理员可在同一 DATA_DIR 下运行 `node server/moderate.mjs reports` 查看待审举报，或使用 `feedback` 查看用户主动提交的意见。核对编号后，`dismiss 编号` 将举报标记为已审，`remove 编号` 删除被举报的帖子或评论并登记决定。上述命令仅操作给定数据库，无网络管理入口。客户端下次读取列表时可见处理结果。

## 空间和短暂趣味互动

同一办公室的三个空间为 `office`、`pantry`、`arcade`。成员含 `space`、`spaceVersion`、`playPrefs`，房间含 `labels`。已存在的 SQLite 文件在本机启动时追加列，既有账号默认处于办公室，真人默认允许趣味互动，托管默认关闭。已有明确保存的 allowPlay=false 继续生效。

- `POST /space` 发送 `{space}`，返回 `{user}`。新空间入口按工位错开（0 号仍为 x=1.75、z=6.23），工位和上下班状态继续保留。同一空间的重复请求保留当前位置。服务端为全屋广播 member，向切换者补发 snapshot。
- 客户端移动报文携带当前 `space` 和 `spaceVersion`。服务端检查空间及已提供的版本，只向同空间转发 pose。旧客户端在办公室初次连接时可以沿用无空间字段的报文。切过空间的连接需带空间字段。
- `PATCH /profile` 可发送 `{playPrefs:{allowPlay,autopilot,pilotStyle,phrases}}` 任意子集。两个开关取布尔值。没有 allowPlay 键时按 true 读取，只有显式提交该键才会写入它。pilotStyle 默认为 balanced，另可选 focused 或 social。phrases 可包含以下八种动作的个人短语，各不超过 40 字；提交空字符串恢复默认。同屋成员可见这些设置。
- `POST /play` 发送 `{to,kind,space?,spaceVersion?}`。提供 spaceVersion 时会拒绝来自旧空间版本的请求，即使已再次回到同名空间。kind 可选 tap、paper、tomato、argue、unplug、sticky、squeak、tea。发起人须在线且在场。目标须是同屋同空间在线且在场的可互动真人，或此屋服务端名册上的 AI。真人目标需允许互动，双方不得互相屏蔽。纸团和番茄最远 8 场景单位，其余动作最远 2.8。拔虚拟显示器时，双方必须都在办公室内，距目标工位椅心各不超过 1.85。相邻两次操作至少间隔 350 毫秒，同目标同动作在 2 秒内续连击。返回 `{item:{id,from,to,kind,combo,space,at,reaction},serverNow}`，可见客户端收到 `{type:'play',item,serverNow}`。按 id 去重，使用 item.reaction 更新目标的表现。真人保有自己的移动与班次控制，AI 继续原有日程。
- 房主通过 `PATCH /room` 提交 `{labels:{key:value}}`。支持 office、pantry、arcade、tap、paper、tomato、argue、unplug、sticky、squeak、tea、work、coffee、lounge、game、lunch、meeting、exit、desk、board、lunchBoard、chat、people、status、pass、travel、boardNav、chatOpen，每项最多 24 字。按键合并，空字符串清除单项。可与 theme 同时提交，成功后全屋收到 room 刷新通知。
- `GET /downloads/moyu-portable.zip` 下载当前构建的便携包，`HEAD` 只返回下载信息。

## 整蛊反应和屏幕状态

字段 `user.reaction` 在成员快照和资料中可见，接受动作时 `item.reaction` 返回目标的新状态。两者结构均为 `{points, at, screenUntil}`，时间为服务器 Unix 毫秒。points 是该玩家在 at 时刻的分值，范围 0–6。服务从上次更新起每满 12 秒减 1；读取快照时保留剩余的衰减间隔。0 为平静，1 为惊讶，2–3 为不悦，4–6 为生气。这些数值仅描述角色的趣味反应。

- 拔虚拟显示器增加 2 分，熄屏 5000 毫秒。熄屏中再次拔电返回 409，保持原状态和冷却。请奶茶减少 2 分，屏幕仍按原时间恢复；此动作应显示安抚效果。其余六种各增加 1 分。多人混用道具时，目标分数共享。
- 每个成功事件的 ID 对应一次房间广播。请用事件中的 reaction 替换该目标状态；服务不会为每次整蛊再广播 member。切换空间时收到 snapshot，刷新、断线、服务重启后也能从成员快照继续显示。关闭允许被逗、换办公室、明确退出账号或完成下班时，服务器清除反应；同一办公室的子空间切换继续累计。
- 客户端使用 WS snapshot、member、play 或 HTTP /room、/me、/play 的顶层 `serverNow` 估算时钟偏移。收到数据时记下 `offset = serverNow - Date.now()`，渲染时传 `Date.now() + offset` 给共享函数 `reactionAt`，得到 `{points,level,screenOff}`。每次同步可校准偏移。动画不依赖客户端时区或逐秒服务器广播。
- 旧版 SQLite 启动时新增可空 reaction 列，已有成员从零开始。实际共享规则和场景坐标定义在 `shared/prank-rules.mjs`，网页便携包包含同一个运行模块。

## 同屋 AI 同事与成员状态顺序

`GET /room` 与 WS 初始 `snapshot` 增加完整的 `bots` 数组。每个办公室有三个 AI 同事。稳定 ID 沿用 `ai:<room>:12` 至 `ai:<room>:14`。三位 AI 的物理座号为 24–26。机器人对象包含 `reaction`、`playPrefs.allowPlay:true`、`isBot:true`、`kind:"ai"`、`nickname`、`job`、`appearance`、`seat`、`shift`、`space`、`spaceVersion`、`pose` 和 `activity`。activity 可为 code、coffee、game 或 hr，pose 使用与场景角色相同的位置、朝向及动作结构。真人仍由 members 字段表示，真人座号为 0–23。

正在移动或改变动作的机器人由服务器以 `{type:"bots",roomId,roomRevision,serverNow,bots:[{id,space,spaceVersion,pose,activity}]}` 推送。按 ID 合并变化的行；列表中缺少某个 ID 只表示它本次没有变化。加入或重连以完整 snapshot 为准。机器人不会创建用户、登录会话、消息、手账或工位分配，客户端应显示 AI 身份。八种趣味互动可以选择 AI，个人私聊、邀请和其他账号操作仍只面向真人。

服务器只为已认证真人 WS 占用的办公室运行同一个 350 毫秒调度时钟；最后一个有人的办公室断开后时钟停止。每间办公室在 SQLite 中保存首次活动时刻，重连与重启后按时刻恢复当前日程。三个专座的大部分时间用来码字，休息行程轮流错开，依次起身、经出口步行至茶水间或街机厅、活动、返回并坐下。独立试玩可调用 `shared/ai-office.mjs` 的 `sampleOfficeBots(roomId,elapsedMs)`，正式房间采用服务端推送。

HTTP 房间快照、WS snapshot、member、left、pose 和 bots 均带顶层 `roomId`、`roomRevision`。同一广播的版本在所有接收端一致；版本按服务端发生顺序递增，无连续编号要求。客户端在新连接时接受其 WS 初始快照，随后应按房间与版本判断迟到的 HTTP 快照，保留更新的成员和姿态。新入场与跨空间均采用共享的 `entranceForSeat(seat)` 错位入口以便区分真人，0 号座位保留原入口。

AI 的短时受击分值按房间与物理座号 24–26 保存在 ai_reactions。升级时旧反应记录随座号一次迁移。真实 /play 按服务端采样的位置和空间判定，可拔 AI 自己的虚拟显示器；范围、5 秒恢复、心情衰减和奶茶安抚与真人相同。HTTP /room 和 WS snapshot 的 bots 行含完整 reaction，WS play 仍使用 item.reaction。同空间的 bots 移动增量只含位置、空间与活动，客户端合并时保留已收到的反应。机器人切换空间（或空间版本更新）时，发往目的空间的那条增量会附带按当前时间衰减后的 reaction；其他空间只收到移动信息；过期记录自动回收。AI 目标不在真人成员表中。
## 0.5.0 · 来自 NPC 的短时互动

服务器沿用 WS play 事件及 item.reaction。当发送方为 NPC 时，item.from 为本房间的 AI ID，item.to 为玩家 ID，item.initiative 为 passing（路过）或 retort（还手），combo 为 1。玩家调用 POST /play 仍只代表自己的账号。NPC 出手不占用用户的输入队列，不产生聊天或邀请，也不改变玩家的 pose。多人保护期存储在 SQLite 的 ai_play_rest，仅含角色 ID 与到期时间。重启不补发积压的还手。

## 0.6.0 办公设施

`POST /amenities` 使用当前账号，提交 `action` 和当前的 `spaceVersion`，返回 `{amenities}`。玩家须在线且在办公区。上机、入桌、出杆、取件与敲门均会核对位置。HTTP 快照及 WS 首包携带完整 `amenities`，后续 `type="amenities"` 事件包含整个设施状态、修订号和服务端时间。

| action | 参数 | 规则 |
|---|---|---|
| `mill.join`、`mill.speed` | `index` 为 0 或 1，调速另传整数 `speed` | 每台一人，速度 2–12 km/h，只有使用者能调节 |
| `pool.join` | 无 | 两席共用一盘球，轮到谁由 `pool.turn` 指向 `pool.players` |
| `pool.shoot` | 当前 `serial`、弧度 `angle`、0–1 的 `power` | 球停稳后执杆者可出杆，一人连续练球，两人轮换 |
| `pool.rack` | 当前 `serial` | 清台后重新摆球 |
| `leave` | 无 | 释放当前运动器材，保留球位和文件 |
| `hr.pickup`、`hr.deliver` | 无 | 在打印机领取这一批附件，三分钟内送到老板门前，同时只允许一人持件 |
| `door.knock` | 无 | 门前敲门，重复请求有短暂间隔，会客中保持关门 |

`pool.balls` 是球停稳后的权威位置，开杆即写入 SQLite。`pool.shot` 带出杆起点、力度、方向和服务器时间，客户端可从当前帧加入回放。断线、离场、切空间会释放占用。重启后保留桌面的落球布局及完成的文件批次。

阿栈的机器人快照带 `hr={round,stage,load,door,hidden}`。日程切换时推送新状态。客户端按 `hidden` 隐藏门内角色和名牌。服务器会拒绝对正在室内会客的 HR 发起玩笑互动。
