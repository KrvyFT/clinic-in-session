use serde_json::Value as V;
use std::sync::LazyLock;

macro_rules! dataset {
    ($name:ident,$path:literal) => {
        pub(crate) fn $name() -> &'static Vec<V> {
            static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
                serde_json::from_str(include_str!(concat!("../database/", $path, ".json"))).unwrap()
            });
            &DATA
        }
    };
}
dataset!(cases, "精神科病历");
dataset!(devices, "仪器");
dataset!(departments, "科室");
dataset!(surgeries, "手术");
dataset!(abbreviations, "缩写");
dataset!(primary, "精神科用药");
dataset!(extra, "补充药品");
pub(crate) fn drugs() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> =
        LazyLock::new(|| primary().iter().chain(extra()).cloned().collect());
    &DATA
}
pub(crate) fn checks() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        let source: V =
            serde_json::from_str(include_str!("../database/精神科检查选项.json")).unwrap();
        let mut list: Vec<V> = vec![];
        for g in source["groups"].as_array().unwrap() {
            for mut item in g["options"].as_array().unwrap().clone() {
                item["category"] = if g["title"] == "精神状态评估" {
                    "mental_state"
                } else {
                    "general"
                }
                .into();
                list.push(item);
            }
        }
        // 补足病历独有的项目。检查目录只带名称和耗时，绝不跨患者复用结果。
        for c in cases() {
            for e in c["exams"].as_array().unwrap() {
                if !list.iter().any(|o| o["id"] == e["id"]) {
                    list.push(serde_json::json!({"id":e["id"],"displayName":e["displayName"],"timeCost":e["timeCost"],"category":"general"}));
                }
            }
        }
        for item in &mut list {
            let frequency = cases()
                .iter()
                .filter(|c| {
                    c["exams"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|e| e["id"] == item["id"])
                })
                .count();
            item["frequency"] = frequency.into();
        }
        list.sort_by_key(|v| std::cmp::Reverse(v["frequency"].as_u64()));
        list
    });
    &DATA
}
pub(crate) fn exam_result(c: &V, id: &str) -> String {
    c["exams"]
        .as_array()
        .and_then(|a| a.iter().find(|e| e["id"] == id))
        .and_then(|e| e["result"].as_str())
        .unwrap_or("未见异常")
        .into()
}
pub(crate) fn ids(c: &V, key: &str) -> Vec<String> {
    c[key]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str().map(str::to_owned))
        .collect()
}
