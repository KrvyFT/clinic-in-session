# 桌面操作接口

页面统一调用 `window.__TAURI__.core.invoke('action', {a})`，例如开始普通精神科闯关。

```js
const a = {kind:'start',mode:'campaign',department:'psychiatry',difficulty:'normal',level:1} // easy | normal | hard | hell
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
| reset | 无 | 清除试玩进度、金币、技能和偏好 |
| upgrade | skill | 值班时购买一级 insight、intuition 或 proficiency |
| insight | i | 为当前接诊患者使用已经学习的洞察 |
| physical、admit、transfer、discharge | i | 查体、收治、转科、离院 |
| exam、diagnosis、drug、device、consult、surgery | i、choices | 依次传入所选项目的字符串 ID |
| expedite | i、choices | 门诊患者下标和待腾床患者下标，后者为字符串数组 |

返回值由 src-tauri/src/options.rs 的 view 生成。phase 为 menu、game、handoff 或 fail。patients 数组下标在本班内稳定，作为操作参数 i。患者的 case 字段是 cases 中的下标，options[i] 包含可选诊疗项目。exams 保存已经完成的结果，原始候选不带其他患者的结果。页面只在已完成项目上显示结果。

## 医生状态和收益

- `coins` 是当前档案的全局余额。开新班、切换难度、重试、交班和重新加载都保留，重置存档时清零。旧存档缺少这个字段会从 0 开始，不追溯发奖。
- `doctor` 只保存本班状态。压力 `stress`、精力 `energy`、专注 `focus` 和士气 `morale` 的范围均为 0–100，初始值分别为 10、100、90、75。压力越低越好，其余三项越高越好。每次有效提交诊断（包括更正和再次提交）时，精力、专注和士气分别独立随机扣 1–5 点。误诊时压力随机增加 5–10 点，正确诊断不增加压力。诊断耗时 5 分钟，不叠加普通工作消耗。其他工作和待命按实际经过的游戏时间结算，治疗结果另行调整状态。压力到 100 立即失败，快照中的 `failureReason` 为 `stress`，危重死亡失败为 `deaths`。
- `doctor.entries` 以发生顺序记录时间 `at`、患者 `patient`、事由 `reason`、应收支 `requested` 和实际变动 `delta`。余额不足时只扣至 0，`doctor.net` 汇总实际变动。检查按原推荐项目 ID 在结果回报时发奖，治疗按首次好转时的诊疗评分和完整方案发奖，复诊会继承已获奖记录。
- 每实际待命 5 分钟压力降低 2，精力和专注各恢复 2，士气恢复 1。恢复按时间顺序处理，检查在结果回报时领取奖励。士气为 0–19、20–39、40–79、80–100 时，正收益分别乘 0.8、0.9、1、1.2。小数部分在本班内按十分之一金币累计，罚金和技能费用不变。
- 精力按 0、20、40、60、80 分档，检查耗时分别乘 1.2、1.1、1、0.9、0.8。再乘难度和熟练系数，四舍五入到整分钟，最低 1 分钟。使用 `options[i].exam[].minutes` 显示新开检查的时长，待回报项目按开单时的 `dueAt` 显示。
- 专注低于 60、40、20 时，病历约有 15%、30%、45% 的文字被遮挡。遮挡只影响值班界面，原始病例数据和评分依据保持不变。

## 技能

值班左下角「医生状态」打开「技能升级」。`skills` 是各项技能等级，旧存档默认为 0，技能跨班次、难度与重试保留。下一级费用从 `skillCosts[skill][当前等级]` 读取，首级 20 金币，每级递增 10。Rust 在同一次操作中检查等级上限和余额、扣款并升级。

| 技能 | 等级上限 | 玩法 |
|---|---:|---|
| 洞察 insight | 10 | 学习后在患者病历旁使用，每级清除约 10% 的遮挡。1、5、10 级最多摘录 1、2、3 项尚未开具的病例检查原文。仅提供线索，不计为已查，不发奖。每次接诊同级限用一次，升级后可再用。 |
| 直觉 intuition | 5 | 检查和正确诊断后的用药分别有 60%、70%、80%、85%、90% 的机会触发。触发时最多给出 6、5、4、3、2 项候选，只有一项线索，其余为干扰项。没有可用干扰项时不高光。每位患者的线索固定，联合方案只提示一种药，完成该检查后不轮换下一项。标记字段 `intuition` 与教学提示 `hint` 独立。 |
| 熟练 proficiency | 10 | 每级使新开检查的耗时再减少 3%，满级减少 30%。 |

规则位于 `src-tauri/src/doctor.rs` 和 `src-tauri/src/skills.rs`。面板、病历遮挡和技能操作位于 `frontend/dialogs.js` 和 `frontend/skills.js`。
