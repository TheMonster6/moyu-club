# 摸鱼万岁部署

## 使用网页便携包

解压 `Moyu-Portable-0.4.1.zip` 的全部内容，准备 Node.js 22.16 或更新版本。包内带有预构建的网页、ws 和 fflate 运行依赖，无需 npm install。在解压目录运行 `node start.mjs`。默认监听本机 `127.0.0.1:4174`，终端会打印实际地址。

同事共享一台常开的内网主机时，在 PowerShell 设置以下变量。IP 与数据目录请按实际机器修改。

```powershell
$env:HOST = '192.168.1.20'
$env:PORT = '4174'
$env:DATA_DIR = 'D:\MoyuData'
node start.mjs
```

Linux 可使用环境变量运行同一命令，例如 `HOST=127.0.0.1 PORT=4174 DATA_DIR=/srv/moyu-data node start.mjs`。服务器同时提供页面、下载、HTTP API 和 WebSocket。请用相同的 URL 登录，再分享同一间办公室的邀请码。

## 对外提供网页与下载

可从 HTTPS 站点的根目录或子目录反向代理到 Node 监听端口。子目录入口应以 / 结尾。代理剥离挂载前缀并保留外部 Host，单独处理 WebSocket Upgrade。网页会从当前入口目录加载 API、WS、下载、资源和 PWA。例如公网 API 健康入口为 /moyu/api/health。Node 服务默认绑定回环地址，实际公开范围由部署者决定。

网页右上「下载游戏」可触发桌面网页安装，或下载当前挂载目录下的 downloads/moyu-portable.zip。ZIP 只打包允许的程序文件与公共美术资源，不含本服数据库、账号、会话、反馈或私聊。每次下载的独立副本使用自己的数据目录。HTTPS 或 localhost 上支持 service worker；缓存只保存公共游戏外壳。离线使用演示空间，真实账号和多人同步需要连接服务器。

## 从源码构建

在项目目录依次运行 `npm ci`、`npm run build`、`npm start`。发布 ZIP 使用 `npm run pack:web`。构建完成后重启服务，使网页、公共资源、服务逻辑和 ZIP 对应同一版本。请将 DATA_DIR 与发布文件分开。

## 数据升级和恢复

旧版账号仍使用原数据库和会话机制。升级前正常停止服务，备份整个 DATA_DIR，再将 0.3.0 指向原目录。首次启动会为旧表补充空间、互动偏好及房间文字等字段。0.4.1 起，缺少互动开关的旧账号和新注册账号都默认允许被逗；已经存储的关闭选项继续生效。个人托管开关仍独立。保持相同域名和端口可沿用浏览器端保存的登录凭证。

默认数据库是程序目录的 data/office.sqlite。运行时 SQLite 使用 WAL，备份应包含完整目录。恢复时用对应程序版本打开备份。要回退到老版本，恢复升级前的备份。

## 主持人维护

设置到同一 DATA_DIR 后，`node server/moderate.mjs reports` 查看举报，`node server/moderate.mjs feedback` 查看反馈。核对具体举报后使用 `dismiss 编号` 或 `remove 编号` 处理。

0.3.0 在 users 表追加可空的 reaction 字段。已有账号默认平静；迁移保留原心情、资料、工位和消息。便携包包含 shared/prank-rules.mjs，使用完整 ZIP 部署即可。

## 现网 0.3.1

- [公网游戏](https://114.215.255.8/moyu/) · [便携下载](https://114.215.255.8/moyu/downloads/moyu-portable.zip)
- 云服务器自身运行 Node 22.22.0。服务名为 moyu.service，只监听 127.0.0.1:18474。systemd 使用独立非 root 身份、UMask 0077、StateDirectory 和失败重启，开机已启用。
- 程序目录 /opt/moyu/current 指向 /opt/moyu/releases/0.3.1-9d27729dc8ac。数据库位于 /var/lib/moyu/office.sqlite，目录权限 0700、文件权限 0600，SQLite 使用 WAL。
- 专属路由文件是 /etc/nginx/moyu/locations.conf。原 IP HTTPS 虚拟主机 /etc/nginx/conf.d/xmm-birthday-ip-tls.conf 新增一行 include。/moyu 重定向至 /moyu/，其余站点继续按原有规则响应。服务单元和路由模板分别在 deploy/moyu.service 和 deploy/nginx-moyu.locations.conf。
- 查看服务可运行 systemctl status moyu.service、journalctl -u moyu.service。完整备份数据库时可使用 SQLite 在线备份；停服备份应保留整个数据目录。后续版本替换程序目录并重启专属服务，继续指向同一个 DATA_DIR。
- 首次路由变更前的原文件保存在 /opt/moyu/deploy-backups/0.3.1-9d27729dc8ac/https-entry.before。如需撤下公网游戏，只移除虚拟主机内本游戏对应的 include，先 nginx -t 再平滑 reload，最后停用 moyu.service 并保留数据库。如果后来其他服务修改过这份入口，应保留那些修改。

## 现网 0.4.0

公开地址仍是 https://114.215.255.8/moyu/。本次仅轮换摸鱼万岁程序：/opt/moyu/current 指向 /opt/moyu/releases/0.4.0-ea6cc81ee8cd。原 SQLite 路径、专属内部端口和正式 HTTPS 路由沿用。激活前已做 SQLite 在线备份并 quick_check，备份在 /opt/moyu/deploy-backups/0.4.0-ea6cc81ee8cd/。旧程序保留。deploy/activate-release.sh 对预期旧版本和新版本进行检查，备份后切换符号链接，只重启 moyu.service。

双 Edge 公网验收在临时受保护的游戏子路径上使用相同发布包与独立数据库，验收结束后已移除临时路由、服务、数据库。正式 HTTPS 配置已比对复原，/tank/ 首页内容核对一致。

## 现网 0.4.1

公网入口和数据库目录不变，当前程序为 /opt/moyu/releases/0.4.1-dc16ea98f0fa。升级只更新游戏服务，Nginx 配置未变。AI 临时反应由服务端自动建表，真人的互动许可由存储偏好和默认值共同决定。
