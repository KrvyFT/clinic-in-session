# 桌面操作接口

页面统一调用 `window.__TAURI__.core.invoke('action', {a})`，例如开始普通精神科闯关。

```js
const a = {kind:'start',mode:'campaign',department:'psychiatry',difficulty:'normal',level:1}
const state = await window.__TAURI__.core.invoke('action', {a})
```

Rust 在当前状态副本上执行，写入独立存档成功后才替换会话状态。失败时 Promise 返回错误，页面不应自行推算分数或推进时间。

| kind | 其他字段 | 用途 |
| --- | --- | --- |
| view | 无 | 读取快照，不改进度 |
| start | mode、department、difficulty、level | 开始已解锁的班次 |
| next、retry | 无 | 交班后继续或重试 |
| standby | minutes | 待命，页面提供 15 或 30 分钟 |
| finish | 无 | 提前离岗，不解锁进度 |
| settings | settings 对象 | 更新偏好 |
| tutorial | enabled 布尔值 | 临时教程 |
| reset | 无 | 清除试玩进度和偏好 |
| physical、admit、transfer、discharge | i | 查体、收治、转科、离院 |
| exam、diagnosis、drug、device、consult、surgery | i、choices | 依次传入所选项目的字符串 ID |
| expedite | i、choices | 门诊患者下标和待腾床患者下标，后者为字符串数组 |

返回值由 src-tauri/src/options.rs 的 view 生成。phase 为 menu、game、handoff 或 fail。patients 数组下标在本班内稳定，作为操作参数 i。患者的 case 字段是 cases 中的下标，options[i] 包含可选诊疗项目。exams 保存已经完成的结果，原始候选不带其他患者的结果。页面只在已完成项目上显示结果。
