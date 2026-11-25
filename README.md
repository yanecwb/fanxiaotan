# 饭小探来啦

微信小程序首页用于查看全国门店、按博主筛选、搜索和查阅探店视频。已经绑定运营权限的微信账号可以点首页「探店地图」进入录入和审核。

## 本地编译

使用 Node.js 22 安装依赖。开发和发布构建默认使用 .env 中的微信 AppID 和云环境 ID。需要覆盖配置时，可按 .env.example 在本地填写 .env.local 或对应模式的 .env.[模式].local。

    npm ci
    npm run typecheck
    npm test
    npm run build

将 dist/build/mp-weixin 导入微信开发者工具。使用 npm run dev 时导入 dist/dev/mp-weixin。界面调用微信云开发的 explore 云函数，测试使用内存数据库运行。

## 录入与发布

1. 录入博主并填写内容来源。
2. 在门店管理中搜索腾讯地图，按店名或分店名选择实际店铺。门店名称、地址、坐标和地图点位 ID 随结果带入，可补充其他店铺信息。上传最多九张照片并排序，第一张是封面。至少一张照片后可发布门店。
3. 录入视频封面、博主、来源平台及原视频 HTTPS 链接，勾选关联店铺并发布。已有公开视频关联后，门店会出现在地图、搜索与推荐。
4. 顾客的文字评论会进入「评论审核」，运营审核通过后公开。收录与纠错进入「反馈与收录」。

视频直达支持来源小程序的 AppID 和播放页路径，需要真实目标在微信真机验证。复制原链接为备用入口。配置服务端 TENCENT_MAP_KEY 后可使用地点搜索与定位城市解析，定位失败时首页展示全国推荐。

## 云端结构

- shops、shop_images、bloggers、videos 和 video_shops 分别保存店铺、门店图片、博主、视频及其与店铺的关联。
- comments、group_buy_offers、operation_tasks 和 audit_logs 分别保存评论、套餐、运营待办和变更记录。
- operators 按微信用户 ID 的 SHA-256 保存运营授权。settings 保存平台开关、点位占用和提交频次记录。media_uploads 保存受运营权限保护的图片上传凭证及状态。
- cloudfunctions/explore/database.js 声明集合及索引。各集合由云函数读取，根据账号和数据发布状态返回对应字段。新接口请求包含 version: 2。

使用 cloudfunctions/explore 目录部署事件云函数 explore，并安装目录内依赖。通过 WECHAT_APP_ID 或上传目录内带 appid 字段的 deployment.json 绑定微信 AppID。运营授权使用云数据库里的 operators 或服务端的 WECHAT_OPERATOR_OPENIDS。图片通过微信小程序的云存储 SDK 上传。云函数根据云文件 ID 签发同一存储桶的临时读取地址，并检查上传文件的类型和大小。
