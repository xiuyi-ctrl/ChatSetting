# 对话拾页 · ChatSetting

[![Web](https://img.shields.io/badge/Web-Python-3776AB?logo=python&logoColor=white)](#本地运行)
[![Android](https://img.shields.io/badge/Android-APK-3DDC84?logo=android&logoColor=white)](#android)
[![浏览器扩展](https://img.shields.io/badge/Extension-Chrome%20%2F%20Edge-4285F4?logo=googlechrome&logoColor=white)](#chatgpt-图片导入)

对话拾页是一个个人对话阅读器。把 Word 文档或公开的 ChatGPT、DeepSeek 分享链接导入工作空间，按问答轮次和回答标题浏览长对话。

[打开网页版](https://chatsetting.onrender.com) · [下载 Word 模板](AB_conversation_template_v2.docx) · [Android 构建](#android)

网页版供个人使用，需要站点密码。也可以在电脑本地运行，或安装 Android APK。

## 功能

- **显示主题** — 默认使用浅色蓝版。电脑侧栏和手机标签栏的主题按钮可切换到「夜读」深色模式，刷新后会保留选择。
- **整理与导航** — 电脑端可拖动目录右缘调整宽度，手机端在阅读页右滑可打开「本轮目录」。跨对话搜索结果按对话分组，打开结果后可逐处跳转。
- **书签与笔记** — 点击轮次、目录章节或正文标题旁的星标，保存书签和可选笔记。「书签与笔记」可按当前对话或全部对话筛选。
- **图文阅读** — 展示 Markdown、表格、代码块、LaTeX 公式和支持的 SVG 示意图。已导入的图片可点开查看。
- **保留原文入口** — ChatGPT 图片无法读取时，在对应轮次提供原分享页入口。部分示意图依赖原页面的交互组件，显示效果取决于分享数据。
- **保存阅读进度** — 网页将导入记录和阅读位置保存在当前浏览器的站点数据中。不同域名、浏览器或设备分别保存。

## 导入方式

| 来源 | 操作与说明 |
| --- | --- |
| Word `.docx` | 上传 A/B 格式文档。可使用仓库里的 Word 模板，保留独立的 `A：` 提问和 `B：` 回答标记，正文写在标记下方。复制整组即可增加轮次。 |
| ChatGPT | 粘贴 `https://chatgpt.com/share/…` 公开分享链接。遇到需要登录才能查看的图片，电脑端可尝试使用扩展。 |
| DeepSeek | 粘贴 `https://chat.deepseek.com/share/…` 公开分享链接。支持可获取的图片、搜索引用和附件。可读取的 Markdown 与文本附件支持预览，附件下载限单个 10 MB、每次导入累计 50 MB。 |

## 本地运行

在仓库根目录执行：

```powershell
python -m pip install -r requirements.txt
python server.py
```

打开 <http://127.0.0.1:8765/interface-sample.html>，点击导入文档或导入链接。本地服务只监听本机地址。若根目录有 `sample.docx`，首次打开空工作空间时可以显示示例。

## ChatGPT 图片导入

电脑端使用 [Chrome / Edge 扩展](chrome-extension)，在登录 ChatGPT 的浏览器中导入当前分享页。

1. 打开 `chrome://extensions` 或 `edge://extensions`，开启开发者模式，加载仓库中的 `chrome-extension` 文件夹。
2. 打开要导入的 ChatGPT 分享页。导入本地版时先运行 `python server.py`。导入云端版时，在同一浏览器窗口保留已登录的 [对话拾页](https://chatsetting.onrender.com) 标签页。
3. 点击扩展图标，选择「本地对话拾页」或「云端对话拾页」，然后点击「导入当前分享页」。
4. 查看导入结果，点击「打开对话拾页」。图片读取失败时，可以沿对应轮次里的链接返回原分享页。

扩展在手动点击导入时读取当前分享页。它会尝试获取图片数据，必要时读取预览区域。图片能否读取取决于登录状态和原分享页。

## 部署到 Render

1. 在 [Render 控制台](https://dashboard.render.com/) 新建 **Blueprint**，连接 GitHub 仓库，选择包含 [render.yaml](render.yaml) 的分支。
2. 为 `CHATSETTING_PASSWORD` 设置至少 16 个字符的独立密码。
3. 部署后访问分配的 HTTPS 地址，在登录框输入用户名 `owner` 和上一步设置的密码。

Render 运行 `hosted.py`。浏览器会按域名单独保存对话，换域名后可重新导入已有来源。仓库扩展的云端目标已配置为 `chatsetting.onrender.com`。

## Android

Android 版可独立导入 Word 文档和公开分享链接。ChatGPT 缺图时，可从手机相册补选已保存的图片。

在安装了 JDK 17 和 Android SDK 36 的 Windows 环境中，从仓库根目录执行：

```powershell
cd android
.\gradlew.bat :app:assembleDebug
```

生成的调试签名 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`，支持 Android 8.0（API 26）及以上。构建时会自动同步网页脚本、样式、公式资源和 Word 模板。

## 验证

```powershell
python -m unittest test_parser.py test_rendering.py
```

导入测试覆盖对话和附件解析。浏览器渲染测试使用本机的 Chrome 或 Chromium，验证导入内容的显示。

## 项目标签

| 建议的 GitHub Topic | 说明 |
| --- | --- |
| `chatgpt` | 导入 ChatGPT 公开分享对话及可读取的图片。 |
| `deepseek` | 导入 DeepSeek 分享对话、引用和附件。 |
| `conversation-reader` | 按轮次和标题查看长对话。 |
| `markdown` | 展示富文本、表格、代码、公式及支持的示意图。 |
| `docx` | 解析使用 A/B 标记的 Word 对话文档。 |
| `browser-extension` | 从浏览器当前分享页读取对话与图片。 |
| `android` | 提供可独立运行的 Android 阅读器。 |
