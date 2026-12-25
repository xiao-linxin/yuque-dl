# yuque-dl

语雀知识库下载为本地markdown

![header](https://socialify.git.ci/gxr404/yuque-dl/image?description=1&descriptionEditable=%E8%AF%AD%E9%9B%80%E7%9F%A5%E8%AF%86%E5%BA%93%E4%B8%8B%E8%BD%BD&issues=1&logo=https%3A%2F%2Fraw.githubusercontent.com%2Fgxr404%2Fyuque-dl%2Fmain%2Fdocs%2Fassets%2Flogo.png&name=1&pattern=Circuit%20Board&pulls=1&stargazers=1&theme=Light)

## Prerequisite

- Node.js 18.4 or later

## Install

```bash
npm i -g yuque-dl
```

## Usage

```bash
$ yuque-dl --help

  Usage:
    $ yuque-dl <url>

  Commands:
    <url>                语雀知识库url
    batch <...urls>      批量下载多个知识库
    user                 下载当前账号的所有知识库
    doc <...urls>        下载单个或多个文档
    server <serverPath>  启动web服务

  For more info, run any command with the `--help` flag:
    $ yuque-dl --help
    $ yuque-dl doc --help
    $ yuque-dl server --help

  Options:
    -d, --distDir <dir>                  下载的目录
                                          └─ eg: -d download (默认值: download)
    -i, --ignoreImg                      忽略图片不下载 (默认值: false)
    --ignoreAttachments [fileExtension]  忽略附件, 可选带上忽略的附件文件后缀(多种后缀逗号分割)
                                          └─ eg: --ignoreAttachments mp4,pdf // 忽略后缀名mp4,pdf的附件
                                          └─ eg: --ignoreAttachments // 忽略所有附件 (默认值: false)
    -k, --key <key>                      语雀的cookie key， 默认是 "_yuque_session"， 在某些企业版本中 key 不一样
    -t, --token <token>                  语雀的cookie key 对应的值
    -p, --password <password>            公开密码访问的知识库/文档密码
    --toc                                是否输出文档toc目录 (默认值: false)
    --incremental                        开启增量下载[初次下载加不加该参数没区别] (默认值: false)
    --convertMarkdownVideoLinks          转化markdown视频链接为video标签 (默认值: false)
    --hideFooter                         是否禁用页脚显示[更新时间、原文地址...] (默认值: false)
    -h, --help                           显示帮助信息
    -v, --version                        显示当前版本
```

### Start

下载整个知识库

```bash
# url 为对应需要的知识库地址
yuque-dl "https://www.yuque.com/yuque/thyzgp"
```

下载知识库中指定文档

```bash
# 下载单个文档
yuque-dl doc "https://www.yuque.com/yuque/thyzgp/repository"

# 下载多个文档
yuque-dl doc "https://www.yuque.com/yuque/thyzgp/repository" "https://www.yuque.com/yuque/thyzgp/gbdfpb"
```

### 多知识库下载

下载当前账号的所有知识库

```bash
# 需要提供登录token，自动枚举并下载所有知识库
yuque-dl user -t "your_yuque_session_token"

# 指定输出目录
yuque-dl user -t "token" -d ./my-yuque-backup
```

> 必须带 -t 指定token


批量下载多个知识库

```bash
# 指定多个知识库URL批量下载
yuque-dl batch "https://www.yuque.com/yuque/eaghk3" "https://www.yuque.com/yuque/rdglqp"

# 搭配其他选项
yuque-dl batch "url1" "url2" -t "token" -d ./backup --hideFooter
```

## Example

![demo](https://github.com/gxr404/yuque-dl/assets/17134256/98fbbc81-91d4-47f8-9316-eb0ef060d6be)

## 其他场景

### 私有知识库

通过别人私有知识库 分享的链接，需使用`-t`添加token才能下载

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t "abcd..."
```

[token的获取请看](./docs/GET_TOEKN.md)

### 企业私有服务

企业服务有自己的域名(黄色语雀logo)，非`yuque.com`结尾, 如`https://yuque.antfin.com/r/zone`

这种情况 token的key不唯一, 不一定是为`_yuque_session` 需用户使用 `-k` 指定 token的key,`-t` 指定 token的值。

至于`key`具体是什么只能靠用户自己在 `浏览器Devtools-> Application -> Cookies` 里找了🤔

### 公开密码访问的知识库

> [!WARNING]
> 下载"公开密码访问的知识库" 前提是需要知道别人设置的密码，输入密码后拿cookie进行下载，**无法做到破解密码**, 请须知

![public_pwd](https://github.com/gxr404/yuque-dl/assets/17134256/b546a9a3-68f0-4f76-b450-6b16f464db5d)

现有两种方式下载公开密码访问的知识库

#### 通过密码

```bash
yuque-dl "url" -p "知识库密码"

# 下载需要密码的单篇分享文档
yuque-dl doc "文档url" -p "文档密码"
```

#### 通过cookie

⚠️ 通过`cookie`公开密码访问的知识库两种情况:

- 已经登录语雀，访问需要密码的知识库 输入密码后使用`_yuque_session`这个cookie

    ```bash
    yuque-dl "url" -t "_yuque_session的值"
    ```

- 未登录语雀，访问需要密码的知识库 输入密码后需要使用`verified_books`/`verified_docs`这个cookie

    ```bash
    yuque-dl "url" -k "verified_books" -t "verified_books的值"
    ```

## 内置启动web服务可快速预览

使用[`vitepress`](https://vitepress.dev/)快速启动一个web服务提供可预览下载的内容

```bash
yuque-dl server ./download/知识库/

➜  Local:   http://localhost:5173/
➜  Network: use --host to expose
```

![server](https://github.com/gxr404/yuque-dl/assets/17134256/6d3a06cd-20b1-4eca-ae75-d9a90614336f)

### 团队目录（多知识库）预览

当目录下按团队组织、包含多个知识库子目录（每个子目录都有 `index.md`）时，可直接对团队根目录启动一个服务，跨知识库的相对内链会走同一个 VitePress 应用，跳转无需切换端口：

```bash
yuque-dl server ./download/产研中心/ --port 5173
```

- 根索引包含团队汇总标记（如 `语雀团队空间` 或 `## 知识库`）时自动识别为团队模式，也可通过 `--team` 强制指定
- 侧边栏按知识库切换：根页面显示知识库列表，进入某个知识库后显示该知识库的分组/文档目录；文档量较大的知识库会自动精简为分组入口（通过各分组 `index.md` 浏览文档）
- 团队模式下默认关闭本地全文搜索（数据量大），需要时可加 `--search` 开启
- 使用 `--force` 可强制重新生成 `.vitepress` 配置（配置版本变化时也会自动重建）

### 静态全文搜索（Pagefind）

`server` 支持在团队/单知识库目录中启用静态全文搜索。先构建索引，再启动服务即可自动启用自定义搜索弹窗（无需额外参数）：

```bash
# 为整个团队/知识库构建索引（默认输出到 <root>/public/_search）
yuque-dl search-index ./download/产研中心/

# 也可以只索引部分知识库（POC/增量重建时）
yuque-dl search-index ./download/产研中心/ --books 信息安全,研发项目

# 启动服务，检测到 public/_search/manifest.json 时自动启用搜索
yuque-dl server ./download/产研中心/ --port 5173
```

- 搜索索引为纯静态文件（`pagefind/`、`quick-nav.json`、`text/`），本地 dev 与后续静态托管（OSS/COS+CDN）均可直接使用
- 中文检索使用自建 bigram 切词（索引端与查询端规则一致），支持精确短语匹配与关键词拆分回退
- 弹窗交互对齐语雀：`Ctrl+J` / `Ctrl+K` 打开，空查询显示知识库列表与最近更新，输入关键词显示标题/摘要高亮、知识库与分组路径、更新时间，支持知识库范围过滤、`>` 命令模式、键盘上下选择/回车跳转
- 索引数据位于 `public/_search/`，Vite 开发监听已忽略该目录，避免大量索引文件拖慢服务
- 静态部署时 VitePress 构建会自动把 `public/` 拷贝到产物目录，索引随站点一起发布；注意索引片段包含正文摘要，需与站点使用同一套访问鉴权

### 语雀风格阅读主题

`server` 启动时会自动生成并加载语雀风格的自定义主题（`search-theme/`）：

- **左侧目录**：260px 白色侧栏，顶部知识库名/切换菜单、搜索框（`Ctrl + J`）、首页/目录入口；目录数据由 `public/_catalog/` 按知识库懒加载，完整展示分组与文档层级，自动展开当前文档所在路径，选中项高亮加粗，支持折叠/展开
- **Markdown 排版**：标题 36px、正文 15px/1.74、H3 20px、表格 `#e7e9e8` 细边框、代码块/行内代码/引用/列表/图片圆角等按语雀阅读页参数复刻
- **右侧大纲**：与语雀一致的“大纲”栏，提取 H2–H6 标题、滚动联动高亮左侧竖线、点击平滑滚动；顶部按钮可隐藏/显示大纲，无标题的文档自动隐藏；预览时自动隐藏 `--toc` 生成的顶部目录块，避免与大纲重复
- **电子表格**：识别导出的 Sheet 表格并渲染为语雀式电子表格视图（工具栏、粘性行列头、Sheet 标签切换、单元格/区域选择、计数与缩放状态栏）
- **附件卡片**：识别“附件: 文件名”链接并渲染为语雀式附件卡片；图片/PDF 直接内嵌预览，Axure `.rp` 自动提取内嵌页面缩略图做静态预览，并修复 `.rp` 链接被追加 `.html` 的问题（完整 Axure 交互需语雀在线预览或 Axure 打开）
- 目录数据在每次生成 `.vitepress/config.mjs` 时自动写入 `public/_catalog/`（`manifest.json` + 各知识库目录 JSON），修改文档后可用 `--force` 重建

## Feature

- [x] 支持下载中断继续
- [x] 支持图片下载本地
- [x] 支持下载分享私有的知识库
- [x] 支持转换表格类型的文档 (ps: 表格内插入图表暂不支持)
- [x] 添加toc目录功能
- [x] 添加测试
- [x] 添加附件下载
- [x] 支持下载单个或多个指定文档
- [x] 支持一键下载当前账号的所有知识库
- [x] 支持批量下载多个指定知识库
- [ ] 支持其他文档类型？🤔
- [ ] 直接打包成可执行文件 🤔

## 常见错误

1. 由于token可能含有 特殊字符导致参数识别错误

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t "-a123"
yuque-dl [ERROR]: Unknown option `-1`
```

解决方案

```bash
yuque-dl "https://www.yuque.com/yuque/thyzgp" -t="-a123"
```

2. 附件下载失败，需设置登录token

附件文件下载需要用户登录token，即使是完全公开的知识库，下载附件也可能需要

完全公开的知识库未登录的情况下查看附件:

![attachments](https://github.com/user-attachments/assets/6e764abf-0da6-4fb8-ab96-7d027830b291)

## Tips

由于网络波动下载失败的，重新运行即可，已下载的进度不会受到影响
