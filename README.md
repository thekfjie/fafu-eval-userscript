# fafu-eval-userscript

福建农林大学正方教务系统（`jwgl.fafu.edu.cn`）教学质量评价辅助油猴脚本。

- **在线校园工具（免装插件）**：[https://auto.kfjie.me/share/school](https://auto.kfjie.me/share/school)
- **一键安装（国内直连镜像）**：[fafu-eval.user.js](https://auto.kfjie.me/share/static/fafu-eval.user.js)
- **一键安装（GitHub Raw）**：[fafu-eval.user.js](https://raw.githubusercontent.com/thekfjie/fafu-eval-userscript/main/fafu-eval.user.js)

用于在浏览器内自动填写评教表单并逐门保存，避免重复手动勾选；全部保存完成后停止，最终提交仍由用户自行确认。

## 悬浮窗预览

![评教助手 v3.8 悬浮窗预览](./assets/preview.png)

## 功能说明

- 自动穿透页面中的 `frame` / `iframe`，严格限定在当前评教表单（`pjkc`）内定位评分项、保存按钮（`Button1`）与最终提交按钮（`Button2`）。
- 按表格 + 教师列分组填写，每组随机选择 1 项为「良好」（或「满意」），其余选「优秀」，满足正方系统不能全选同一档位的校验规则。
- 严格等待真实的表单回发与 iframe 重载完成，自动兼容「保存后系统自动切下一门」与「保存后停留当前页」两种模式，并遵循正方 `TextBox1` 冷却时间与保存按钮禁用解锁状态。
- 仅在自动运行期间非阻塞捕获评教页服务端 `alert()` 提示：若返回拒收或校验失败提示，立刻停留在当前课程并展示教务原话，不跳过失败课程。
- 支持「跳过已有评分的课程」、独立标签页直开 `xsjxpj.aspx` 跨刷新续跑、以及随时一键停止。
- 面板采用 Shadow DOM 完全隔离正方旧版页面样式，登录页自动隐藏，非评教页自动收起为右下角胶囊，进入评教页自动展开并支持拖动。
- 仅执行单门「保存」，不触发教务系统的最终「提交」按钮。

## 安装

需要先在浏览器安装用户脚本管理器（Chrome / Edge / Firefox 均可）：

- [Tampermonkey](https://www.tampermonkey.net/)
- [ScriptCat](https://docs.scriptcat.org/)
- [Violentmonkey](https://violentmonkey.github.io/)

安装扩展后任选一种方式导入脚本：

1. **推荐（国内直连）**：点击 [fafu-eval.user.js（镜像直连）](https://auto.kfjie.me/share/static/fafu-eval.user.js) 直接呼出脚本管理器安装。
2. **GitHub Raw**：点击 [fafu-eval.user.js（Raw）](https://raw.githubusercontent.com/thekfjie/fafu-eval-userscript/main/fafu-eval.user.js)。
3. **手动复制**：打开本仓库 [fafu-eval.user.js](./fafu-eval.user.js) 原文，在脚本管理器中新建脚本并粘贴保存。
4. **免装插件网页版**：直接访问 [https://auto.kfjie.me/share/school](https://auto.kfjie.me/share/school) 使用在线校园工具。

## 使用方法

1. 登录正方教务系统，在菜单中进入「教学质量评价」表单页。
2. 右下角悬浮面板自动展开并提示「已检测到评教页面」，按需勾选「跳过已有评分的课程」后点击「开始自动评教」。
3. 脚本会从当前选中课程开始依次填写、保存并推进至最后一门。
4. 全部保存完成后，自行复核各门课程评分并点击教务页面中的最终「提交」。

## 权限与隐私说明

| 项目 | 说明 |
| --- | --- |
| 生效域名 | 仅 `http://jwgl.fafu.edu.cn/*` 与 `https://jwgl.fafu.edu.cn/*` |
| 扩展权限 | `@grant none`，不申请跨域请求（`GM_xmlhttpRequest`）等特权 API |
| 网络行为 | 脚本本身不发起任何外部请求，仅模拟点击教务页面原有的保存与切课控件 |
| 本地存储 | 仅在 `jwgl.fafu.edu.cn` 的 `localStorage` 中写入进度键 `zfpj_auto_state_v38`，完成或停止后自动清除 |

全部逻辑位于单文件 [fafu-eval.user.js](./fafu-eval.user.js)，可直接审阅。

## 常见问题

- **进入主页后找不到大面板**：非评教页默认自动收起在右下角小胶囊「评教助手」，点开教务菜单中的「教学质量评价」后会自动展开，也可手动点击胶囊展开。
- **需要修改间隔参数**：可直接编辑脚本顶部 `CONFIG` 中的各阶段延时参数。

## License

[MIT](./LICENSE)
