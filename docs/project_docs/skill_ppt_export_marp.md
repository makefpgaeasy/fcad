# Skill: Markdown 导出 PPTX（Marp）

## 适用场景
- 你有一个 Markdown 幻灯片文件（例如 `汇报PPT_服装定制App.md`）
- 需要在 Windows + PowerShell 环境下稳定导出 `.pptx`
- 希望绕过 PowerShell 脚本执行策略对 `npm` / `npx` 的限制

## 标准做法（推荐）
始终调用 `npx.cmd`，不要直接调用 `npx`：

```powershell
Set-Location "<你的项目目录>"
& "D:\Program Files\nodejs\npx.cmd" --yes @marp-team/marp-cli "<输入md文件>" --allow-local-files -o "<输出pptx文件>"
```

示例：

```powershell
Set-Location "d:\workspace\fcad"
& "D:\Program Files\nodejs\npx.cmd" --yes @marp-team/marp-cli "汇报PPT_服装定制App.md" --allow-local-files -o "汇报PPT_服装定制App.pptx"
```

## 为什么这样做
- 在部分 Windows 机器上，直接运行 `npx` 会触发 `npx.ps1`，被执行策略拦截
- 直接调用 `npx.cmd` 可绕过该问题
- `--allow-local-files` 允许引用本地图片/SVG 资源

## 导出前检查
1. 输入 Markdown 文件存在
2. Markdown 中引用的图片路径存在（相对路径以 md 文件位置为基准）
3. Node.js 已安装

可选检查命令：

```powershell
where.exe node
where.exe npx.cmd
```

## 常见问题与处理

### 1) 报错：禁止运行脚本（Execution Policies）
现象：`npm.ps1` 或 `npx.ps1` 被禁止
处理：改用 `npx.cmd`（本 skill 默认方案）

### 2) 报错：找不到 npx.cmd
处理：先定位真实路径，再替换命令中的路径

```powershell
where.exe npx.cmd
```

### 3) 导出后图片丢失
处理：
- 确认 md 文件内图片为正确相对路径
- 保持 `--allow-local-files`
- 尽量使用 `.png/.jpg/.svg` 等常见格式

### 4) 中文文件名可行性
- 支持中文 md 与输出文件名
- 命令中路径建议使用双引号

## 输出确认
导出成功通常会出现：
- `[ INFO ] Converting 1 markdown...`
- `[ INFO ] <输入>.md => <输出>.pptx`

## 一键模板（复制后改文件名）

```powershell
Set-Location "<workspace>"
& "D:\Program Files\nodejs\npx.cmd" --yes @marp-team/marp-cli "<deck>.md" --allow-local-files -o "<deck>.pptx"
```
