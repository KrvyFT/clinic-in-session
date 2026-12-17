use super::*;

fn choice(row: &V, hint: bool) -> V {
    json!({"id":row["id"],"displayName":row["displayName"],"hint":hint,"description":row["description"].as_str().unwrap_or("")})
}

impl Game {
    pub(crate) fn options(&self, p: &Patient) -> V {
        let c = p.data();
        let show = self.settings["hintsEnabled"] == true || self.tutorial;
        let mut diagnoses: Vec<_> = c["diagnosisOptions"].as_array().unwrap().iter().collect();
        diagnoses.sort_by_key(|o| o["correct"] != true);
        diagnoses.truncate(if self.easy() { 3 } else { 4 });
        let diagnosis:Vec<_>=diagnoses.iter().map(|o|{
 let dept=departments().iter().find(|d|d["id"]==o["primaryDept"]).map(|d|&d["name"]).unwrap_or(&o["primaryDept"]);
 json!({"id":o["id"],"displayName":o["label"],"description":dept,"primaryDept":o["primaryDept"],"hint":show&&o["correct"]==true})
 }).collect();
        // 同一 id 在不同病历中可能指向不同的诊断，以诊断文本汇总可开立的药品。
        let mut drug = Vec::new();
        if let Some(selected) = diagnoses
            .iter()
            .find(|o| p.status == "active" && o["id"] == p.diagnosis)
        {
            let correct = ids(c, "correctDrugIds");
            for row in cases() {
                if !row["diagnosisOptions"].as_array().unwrap().iter().any(|o| {
                    o["id"] == row["correctDiagnosisId"] && o["label"] == selected["label"]
                }) {
                    continue;
                }
                for id in ids(row, "correctDrugIds") {
                    if drug.iter().any(|d: &V| d["id"] == id) {
                        continue;
                    }
                    if let Some(d) = drugs().iter().find(|d| d["id"] == id) {
                        drug.push(choice(
                            d,
                            show && p.correct == Some(true) && correct.contains(&id),
                        ));
                    }
                }
            }
            // 同诊断可额外包含病历引用的补充药，其他组仅收录精神科药品库。
            let common: std::collections::HashSet<_> = drug
                .iter_mut()
                .map(|row| {
                    row["common"] = true.into();
                    row["id"].as_str().unwrap().to_owned()
                })
                .collect();
            for row in primary() {
                if !common.contains(row["id"].as_str().unwrap()) {
                    let mut item = choice(row, false);
                    item["common"] = false.into();
                    drug.push(item);
                }
            }
        }
        let needed = ids(c, "correctDeviceIds");
        let mut device: Vec<_> = needed
            .iter()
            .filter_map(|id| devices().iter().find(|d| d["id"] == *id))
            .map(|d| choice(d, show))
            .collect();
        device.extend(
            devices()
                .iter()
                .filter(|d| !needed.iter().any(|id| d["id"] == *id))
                .take(5.min(6usize.saturating_sub(device.len())))
                .map(|d| choice(d, false)),
        );
        let mut surgery: Vec<_> = surgeries().iter().map(|s| choice(s, false)).collect();
        let hash = c["baseCaseId"]
            .as_str()
            .unwrap_or("")
            .bytes()
            .fold(0usize, |a, b| (a * 31 + b as usize) % 997);
        surgery.rotate_left(hash % 3);
        let authored = c["exams"].as_array().unwrap();
        let explicit = authored.iter().any(|e| e["recommended"] == true);
        let mut exam = checks().clone();
        for e in &mut exam {
            e["hint"] = V::Bool(
                show && authored.iter().any(|a| {
                    a["id"] == e["id"]
                        && a["recommended"] != false
                        && (!explicit || a["recommended"] == true)
                }),
            );
            e["minutes"] = self.minutes(e["timeCost"].as_i64().unwrap() as i32).into();
        }
        exam.sort_by_key(|v| v["hint"] != true);
        json!({ "diagnosis":diagnosis,"drug":drug,"device":device,"surgery":surgery,"exam":exam })
    }
    pub fn view(&self) -> V {
        let mut state = serde_json::to_value(self).unwrap();
        state["cases"] = json!(cases());
        state["departments"] = json!(departments());
        state["drugs"] = json!(drugs());
        state["devices"] = json!(devices());
        state["surgeries"] = json!(surgeries());
        state["checks"] = json!(checks());
        state["abbreviations"] = json!(abbreviations());
        state["options"] = V::Array(self.patients.iter().map(|p| self.options(p)).collect());
        let mut tips = Vec::new();
        for p in &self.patients {
            let tip = &p.data()["handoffTip"];
            if tip.is_string() && !tips.contains(tip) {
                tips.push(tip.clone());
            }
            if tips.len() == 3 {
                break;
            }
        }
        state["tips"] = V::Array(tips);
        state
    }
}
