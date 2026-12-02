# 文案与事实（三版共用）

三张介绍图只从这里取文案和数值。可以省略，不能改写数值，不能加内容。每项的核实方式见 `product-facts.md`。

## 主文案

| 项 | 内容 |
|---|---|
| 名字 | `local-computer-mcp` |
| 主标题 | 让 Gemini 读写你电脑上的文件、跑终端命令 |
| 场景句 | Gemini 网页版现在能直接改你本地的项目了。 |
| 英文一句话 | A small MCP server that gives Gemini file access and a terminal on your computer. |
| 平台 | Linux · macOS · Windows · Node 22.12+ |
| 许可证 | Apache-2.0 |

## 能力分组

| 前缀 | 中文 | 工具数 |
|---|---|---|
| `fs_*` | 读写文件 | 11 |
| `search_*` | 全文搜索 | 3 |
| `shell_*` | 执行命令 | 5 |
| `process_*` | 查看和结束进程 | 2 |
| `system_info` | 环境诊断 | 1 |

合计 22。22 个工具名：

```
fs_copy  fs_create_directory  fs_delete  fs_edit_blocks  fs_list
fs_move  fs_read_media  fs_read_text  fs_stat  fs_tree  fs_write_file
search_more  search_start  search_stop
shell_kill  shell_list  shell_read  shell_start  shell_write
process_list  process_kill
system_info
```

## doctor 检查项

真实输出是 JSON，共 9 项。图上按「检查项 / 状态 / 值」重新排版时，值只能用下表右列。

| 检查项 | 状态 | 可上图的值 |
|---|---|---|
| platform | ok | linux x64 |
| node | ok | v24.18.0 |
| root:home | ok | ~ · rw |
| ripgrep | ok | PATH |
| shell | ok | zsh 5.9 |
| cloudflared | ok | 已安装 |
| auth | ok | oauth · remote ready |
| oauth | ok | metadata 200 |
| storage | ok | 可写 |

不上图的：`/home/...` 下的任何路径、作者本人的域名、linuxbrew 下 rg 的路径。

## 连接方式

Gemini 网页版 → HTTPS（`mcp.example.com`）→ `cloudflared tunnel` → `http://127.0.0.1:8787/mcp`（Streamable HTTP）→ `local-computer-mcp`，以你的系统用户身份运行。

`mcp.example.com` 是 `docs/RUNNING.md` 里的示例域名。端口 8787 和端点路径 `/mcp` 也来自同一份文档。

## 不放的东西

<<<<<<< HEAD
star 数、用户评价、下载量、logo 墙（都没有）；Gemini 和 Cloudflare 的 logo、Gemini 的界面截图；竞品 A、竞品 B 等其他产品的名字。

## 第三方事实

Gemini 网页版的地址是 `gemini.google.com`。核实方式：2026-12-02 `curl -L https://gemini.google.com`，域名解析并重定向到该地址；本机网络未能完成 HTTPS 握手（http 000），内容未抓取。图上只以地址栏文字出现，不画 Gemini 界面。
