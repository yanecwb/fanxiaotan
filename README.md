# 饭小探来啦

微信小程序首页用于查看全国店铺、按博主筛选、搜索和查阅探店视频。已经绑定运营权限的微信账号可以点首页「探店地图」进入录入和审核。

## 本地编译

使用 Node.js 22 安装依赖。开发和发布构建默认使用 .env 中的微信 AppID 和云环境 ID。需要覆盖配置时，可按 .env.example 在本地填写 .env.local 或对应模式的 .env.[模式].local。

    npm ci
    npm run typecheck
    npm test
    npm run build

将 dist/build/mp-weixin 导入微信开发者工具。使用 npm run dev 时导入 dist/dev/mp-weixin。界面调用微信云开发的 explore 云函数，测试使用内存数据库运行。

## 录入与发布

1. 在运营管理点击「录入探店」。选择哔哩哔哩或抖音，填写原视频链接。哔哩哔哩也接受 BV 号，点击「读取资料」可带出标题、简介与 UP 主，并自动导入封面到云存储。保存时，视频记录同时保留 B 站原始资料和互动数据快照。
2. 在同一页选择或新增博主，关联一家或多家店铺。新增店铺从腾讯地图选择分店，位置与地址自动带入。上传最多九张店铺照片，第一张为封面。
3. 可先保存草稿。发布时需要视频标题和封面、可公开的博主，以及至少一家有封面的店铺。公开视频关联的店铺会出现在地图、搜索和推荐中。
4. 顾客的文字评论会进入「评论审核」，运营审核通过后公开。收录与纠错进入「反馈与收录」。

视频直达支持来源小程序的 AppID 和播放页路径，需要真实目标在微信真机验证。复制原链接为备用入口。配置服务端 TENCENT_MAP_KEY 后可使用地点搜索与定位城市解析，定位失败时首页展示全国推荐。

## 云端结构

- shops、shop_images、bloggers、videos 和 video_shops 分别保存店铺、店铺图片、博主、视频及其与店铺的关联。
- comments、group_buy_offers、operation_tasks 和 audit_logs 分别保存评论、套餐、运营待办和变更记录。
- operators 按微信用户 ID 的 SHA-256 保存运营授权。settings 保存平台开关、点位、视频与博主主页的查重记录以及提交记录。media_uploads 保存受运营权限保护的图片上传凭证及状态。
- user_profiles 保存个人昵称、头像文件 ID 和时间。小程序启动时调用 wx.login，通过 explore 按微信身份首次建档，新用户使用默认头像和自动分配的「饭友」昵称，文档 ID 由当前用户的 OpenID 计算。
- 系统分配和用户修改的昵称共用一套查重规则，去掉首尾空格后按完整文本比较。昵称占用和资料更新在同一个事务里提交，占用记录保存在 settings。旧资料在下次打开小程序时登记已有昵称。若旧资料已重名，最早建档的账号保留原名，其余账号获得新昵称，原名保留在 legacyNickname 字段。
- shop_favorites 保存账号与收藏店铺的关系，每个账号和店铺对应一条记录。部署收藏功能时创建该集合，权限设为仅管理端可读写，并按 database.js 添加索引。
- cloudfunctions/explore/database.js 声明集合及索引。各集合由云函数读取，根据账号和数据发布状态返回对应字段。新接口请求包含 version: 2。

使用 cloudfunctions/explore 目录部署事件云函数 explore，并安装目录内依赖。通过 WECHAT_APP_ID 或上传目录内带 appid 字段的 deployment.json 绑定微信 AppID。运营授权使用云数据库里的 operators 或服务端的 WECHAT_OPERATOR_OPENIDS。图片通过微信小程序的云存储 SDK 上传。云函数根据云文件 ID 签发同一存储桶的临时读取地址，并检查上传文件的类型和大小。

首页城市概览使用 `prefetchCities` 预拉取。部署前执行 `node scripts/prepare-prefetch.mjs`，再上传构建后的 `dist/cloudfunctions/prefetchCities` 并安装云端依赖。在微信公众平台的「开发管理 → 开发设置 → 数据预加载」选择同一云环境下的 `prefetchCities`。

使用 HTTPS 图片直链时，需要更新小程序 `VITE_CLOUD_ENV` 指向的云环境中的 `explore`。在微信云开发控制台更新现有云函数的代码，使用 `cloudfunctions/explore` 目录并安装依赖，保留原有的云函数环境变量。如果添加外链照片后保存提示「请检查图片顺序和重复项」，请确认更新的是小程序正在连接的云环境，再重试保存。

接入个人中心时，在同一云环境创建 `user_profiles` 集合，数据库权限设为仅管理端读写。用户头像由云函数写入 `fanxao-profile-avatars/`，通过当前用户的资料接口发放临时读取地址。云存储使用路径白名单时，客户端读写规则排除该目录，保留现有业务图片目录的访问权限。在微信公众平台的《用户隐私保护指引》中声明头像和昵称用于展示个人资料。

云函数配置 `WECHAT_APP_SECRET` 后，启动时会用 `code2Session` 核对登录凭证和云调用身份。未配置时沿用微信云开发提供的 OpenID。密钥仅配置在服务端。
