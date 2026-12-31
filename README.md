# onenav-aes-bypass

部署的onenav被ProFreeHost的aes.js屏蔽了，原生onenav扩展连不上，就用TRAE做了一个能绕开的版本，支持Edge和Firefox。

**使用说明**
1. 安装
Edge / Chrome（未测试）：用onenav-edge；
Firefox：用onenav-firefox；
Edge / Chrome：打开 edge://extensions（Chrome 用 chrome://extensions）→ 打开「开发人员模式」→「加载解压缩的扩展」→ 选择本扩展解压后的文件夹；
Firefox：打开 about:debugging#/runtime/this-firefox →「临时载入附加组件」→ 选择文件夹里的 manifest.json；临时载入在重启浏览器后会失效；要长期使用需要打包签名，或在 Firefox Developer Edition / Nightly 里把 xpinstall.signatures.required 设为 false 后安装 xpi。

3. 收藏一个页面
点工具栏上的 OneNav 图标，或按 Ctrl + Shift + Y（可在扩展快捷键设置里改）：标题、链接、描述会自动填好，选分类 → 调整权重和公开状态 → 点「收藏到 OneNav」。
更快的做法：在网页上点右键 →「收藏到 OneNav」，直接按默认分类、默认权重和默认可见性保存，结果会弹出系统通知。
弹窗里保存成功不弹系统通知，而是在按钮下方显示「已收藏到「分类」」，按钮变成「已收藏 ✓」，稍后恢复成「再收藏一次」。

4. 快捷键没反应怎么办
先看弹窗底部显示的按键：如果显示「未设置快捷键」，说明浏览器没采用默认的 Ctrl + Shift + Y（被其他扩展或浏览器自身占用了）。
Edge / Chrome：打开 edge://extensions/shortcuts（Chrome 是 chrome://extensions/shortcuts），找到「OneNav 快捷收藏 → 打开 OneNav 快捷收藏」，点输入框按下新的组合键即可。
Firefox：Ctrl + Shift + Y 是浏览器「下载」的保留快捷键，必然被拒绝。到 about:addons → 齿轮图标 →「管理扩展快捷键」里改一个，例如 Alt + Shift + O。
重新加载扩展后如果快捷键失效，重复上面步骤重新设置一次即可。

5. 常见问题
提示"被浏览器校验（aes.js / __test）拦住"：这是 ProFreeHost / InfinityFree 这类免费主机的强制校验，不能关闭。插件会自动开一个后台标签页帮你完成校验再重试；如果仍失败，请手动打开一次站点、等页面加载完，再回来点测试，并确认浏览器没有禁用 Cookie、不在无痕窗口里。
提示 Token 不正确：去后台「系统设置 → 获取 API」重新复制。Token 与用户名绑定，换用户名后要重新获取。
分类里看不到刚建的分类：OneNav 有缓存，点弹窗里的「刷新」或设置页的「刷新分类」即可。
网站用的是自签名 HTTPS 证书：先在浏览器里手动打开一次站点并信任证书，扩展才能访问。
