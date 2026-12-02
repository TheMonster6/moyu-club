# 资产说明

| 资产 | 来源与用途 |
|---|---|
| 办公室地板、桌椅、视窗、楼景、家具、咖啡机、会议画架、出入口、绿植和工位小物 | 项目原创，在 src/world/office.ts、prints.ts 和 model.ts 中生成网格与贴图。主场景支持拾取、移动、相机与实时光照。 |
| 骨骼角色、发型、服装、表情、动作道具与下班公文包 | 项目原创，src/world/avatar.ts 中的关节层级、蒙皮与混合姿势。手部道具随动作出现。 |
| 车票兔子 public/runner.webp | 使用内置图像生成工具创作的品牌插画，已检查透明背景并转为 WebP。提示词为“下班飞奔的小兔子，橙色工装、墨绿裤装，提着带小钟挂饰的公文包，奶油白和橘绿的复古丝网印刷质感，完整轮廓，无字，透明背景”。仅用于车票与离场盖章画面。 |
| Windows 图标 public/icon.ico | 本项目品牌图标。 |
| UI 图标 | Lucide，ISC，含 Feather 的 MIT 部分。 |
| 文字 | 优先使用设备已有的 Noto Sans SC、微软雅黑等字体。应用包没有分发系统字体文件。 |

React、React DOM、Scheduler、Three.js、Lucide 与 ws 的依赖版本和完整许可文本随网页一起发布在 public/THIRD-PARTY.txt。Windows 运行时的 Electron/Chromium 许可也随安装目录分发。演示角色是测试用的虚构身份，真实房间不会自动插入演示成员。


## 摸鱼万岁 0.2.0

小鱼品牌图标来自同版本 Lucide Fish，已生成 192/512px PWA 图标与浏览器图标。下班车票兔子保留为离场玩法插画。茶水间、游戏厅、像素街机画面、抓娃娃机、舞台与路牌由 src/world/breakrooms.ts 等模块原创生成。纸团、番茄、泡泡与轮廓使用场景几何、蒙皮和文本绘制。小鱼接星的鱼、星星与泳道使用原创像素画。ZIP 使用 fflate，其许可随便携包及公共许可证清单分发。

漫画生气符号为 Unicode U+1F4A2「💢」。符号串气泡采用漫画 grawlix 的表现形式。本次查询用来确认术语，游戏没有引用外部漫画画格。[Unicode 码表](https://www.unicode.org/Public/UCD/latest/charts/nameslist/1f300/) · [Merriam-Webster 词条](https://www.merriam-webster.com/dictionary/grawlix)

0.3.0 的虚拟插头、摸鱼便签、吱吱鸭、珍珠奶茶和表情动作均在本项目中绘制，使用 Three.js 的网格、关节锚点及文本贴图。显示器断电效果只更改场景材质。
