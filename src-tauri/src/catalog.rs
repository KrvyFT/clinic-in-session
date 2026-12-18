use serde_json::Value as V;
use std::sync::LazyLock;

fn catalogs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/catalogs.json")).unwrap()
    });
    &DATA
}

fn drugs_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/drugs.json")).unwrap()
    });
    &DATA
}

fn exams_data() -> &'static V {
    static DATA: LazyLock<V> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/exams.json"))
            .expect("invalid psychiatry exams data")
    });
    &DATA
}

pub(crate) fn cases() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../database/psychiatry/cases.json")).unwrap()
    });
    &DATA
}

macro_rules! catalog_list {
    ($name:ident, $source:ident, $key:literal) => {
        pub(crate) fn $name() -> &'static Vec<V> {
            $source()[$key].as_array().unwrap()
        }
    };
}

catalog_list!(devices, catalogs_data, "devices");
catalog_list!(departments, catalogs_data, "departments");
catalog_list!(surgeries, catalogs_data, "surgeries");
catalog_list!(abbreviations, catalogs_data, "abbreviations");
catalog_list!(drugs, drugs_data, "items");
catalog_list!(drug_rules, drugs_data, "rules");

pub(crate) fn workup_results(c: &V) -> &V {
    &exams_data()["resultsByCase"][c["id"].as_str().unwrap_or_default()]
}

pub(crate) fn is_recommended_exam(c: &V, id: &str) -> bool {
    c["exams"]
        .as_array()
        .is_some_and(|items| items.iter().any(|e| e["id"] == id))
}

pub(crate) fn is_standardized_scale(id: &str) -> bool {
    matches!(
        id,
        "phq9" | "gad7" | "panss" | "ymrs" | "ybocs" | "mmse_moca"
    )
}

pub(crate) fn counts_as_workup(c: &V, id: &str) -> bool {
    !is_standardized_scale(id) && !is_recommended_exam(c, id) && workup_results(c)[id].is_string()
}

pub(crate) fn checks() -> &'static Vec<V> {
    static DATA: LazyLock<Vec<V>> = LazyLock::new(|| {
        let source = exams_data();
        let mut list: Vec<V> = vec![];
        for g in source["groups"].as_array().unwrap() {
            for mut item in g["options"].as_array().unwrap().clone() {
                item["category"] = match g["title"].as_str() {
                    Some("精神状态评估") => "mental_state",
                    Some("精神科常用量表与专项检查") => "psychiatry_scale",
                    _ => "general",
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
        // Optional workup only expands the order menu, never the recommended frequency.
        for exam in source["checks"].as_array().expect("missing workup checks") {
            if !list.iter().any(|item| item["id"] == exam["id"]) {
                let mut item = exam.clone();
                item["category"] = "general".into();
                list.push(item);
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
        .or_else(|| workup_results(c)[id].as_str())
        .unwrap_or("暂无检查结果")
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
