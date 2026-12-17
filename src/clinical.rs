use super::*;

fn diagnosis(p: &Patient) -> Option<&'static V> {
    p.data()["diagnosisOptions"]
        .as_array()?
        .iter()
        .find(|opt| opt["id"] == p.diagnosis)
}

fn number(value: &V) -> i32 {
    value.as_i64().unwrap_or_default() as i32
}

impl Game {
    pub(crate) fn clinical(
        &mut self,
        i: usize,
        kind: &str,
        choices: Vec<String>,
    ) -> Result<(), String> {
        let single = || match choices.as_slice() {
            [id] => Ok(id.as_str()),
            _ => Err("请选择一项"),
        };
        let night = self.level % 2 == 0;
        let p = &mut self.patients[i];
        let c = p.data();
        let name = p.name.clone();
        let cost = match kind {
            "physical" => {
                if p.physical {
                    return Err("已经完成查体".into());
                }
                p.physical = true;
                self.notify(format!("{name} 查体完成"));
                10
            }
            "exam" => return self.examine(i, choices),
            "diagnosis" => {
                let id = single()?;
                // 诊断更正或返院后再次开具诊断时，先撤销上一笔计分，避免同一患者重复累计。
                match p.correct {
                    Some(true) => {
                        self.stats.correct_diagnoses = (self.stats.correct_diagnoses - 1).max(0)
                    }
                    Some(false) => {
                        self.stats.wrong_diagnoses = (self.stats.wrong_diagnoses - 1).max(0)
                    }
                    None => {}
                }
                p.diagnosis = id.into();
                let correct = c["correctDiagnosisId"] == id;
                p.correct = Some(correct);
                if correct {
                    self.stats.correct_diagnoses += 1;
                } else {
                    self.stats.wrong_diagnoses += 1;
                }
                if !self.collection.contains(&p.case) {
                    self.collection.push(p.case);
                }
                5
            }
            "consult" => {
                let dept = single()?;
                let target = &diagnosis(p).ok_or("请先给出诊断")?["primaryDept"];
                if *target == self.department || dept == self.department {
                    return Err("本科无需会诊".into());
                }
                let d = departments()
                    .iter()
                    .find(|d| d["id"] == dept)
                    .ok_or("没有该会诊科室")?;
                if *target == dept {
                    self.stats.consults += 1;
                    p.consulted = true;
                    p.stabilized = true;
                    self.notify(format!(
                        "{name} 会诊成功 · {}",
                        d["name"].as_str().unwrap_or(dept)
                    ));
                } else {
                    self.stats.wrong_treatments += 1;
                    self.notify(format!("{name} 该科室无法处理此问题"));
                }
                if night {
                    25
                } else {
                    20
                }
            }
            "drug" | "device" => {
                if p.outcome == "improved" {
                    return Err("患者已完成有效治疗".into());
                }
                if kind == "drug" {
                    if choices.is_empty() || p.diagnosis.is_empty() {
                        return Err("请先诊断并选择药物".into());
                    }
                    p.drugs = choices;
                    p.drugs_confirmed = true;
                } else {
                    p.devices = choices;
                    p.devices_confirmed = true;
                }
                self.evaluate_orders(i);
                if kind == "drug" {
                    5
                } else {
                    10
                }
            }
            "surgery" => {
                if !p.critical && !p.slot.starts_with("wd-") {
                    return Err("请先收治入院".into());
                }
                let id = single()?;
                let s = surgeries()
                    .iter()
                    .find(|s| s["id"] == id)
                    .ok_or("术式不可用")?;
                let duration = number(&s["durationMin"]).max(15);
                p.surgery_id = id.into();
                // 医生只在术前准备阶段耗时，手术本身与其他患者的诊疗并行。
                p.surgery_until = self.now + 10 + duration;
                self.advance(10, false);
                if self.phase == "game" && self.patients[i].surgery_until > 0 {
                    self.patients[i].surgery_until = self.now + duration;
                    self.notify(format!("{name} 已预约手术 · 预计 {duration} 分钟后回床"));
                }
                return Ok(());
            }
            "admit" | "expedite" => {
                if kind == "expedite" && !p.slot.starts_with("op-") {
                    return Err("患者已在病房".into());
                }
                let slot = match (kind, self.free_slot(true, false)) {
                    ("admit", Some(s)) => s,
                    ("expedite", None) => {
                        let j = single()?.parse::<usize>().map_err(|_| "请选择患者")?;
                        let target = self
                            .patients
                            .get(j)
                            .filter(|p| {
                                p.status == "active"
                                    && p.slot.starts_with("wd-")
                                    && p.surgery_until == 0
                            })
                            .ok_or("无法为此患者办理出院")?;
                        let s = target.slot.clone();
                        self.discharge(j);
                        s
                    }
                    ("admit", None) => return Err("病房已满，请申请转科或加急腾床".into()),
                    _ => return Err("病房尚有空床".into()),
                };
                let p = &mut self.patients[i];
                p.slot = slot;
                p.needs_admission = true;
                p.admitted = true;
                self.notify(format!("{name} 已收治入院"));
                15
            }
            "transfer" => {
                p.status = "transferred_out".into();
                p.slot.clear();
                self.notify(format!("{name} 已申请转科"));
                15
            }
            "discharge" => {
                self.discharge(i);
                self.finish_empty_overtime();
                return Ok(());
            }
            _ => return Err("未知诊疗操作".into()),
        };
        self.advance(cost, false);
        Ok(())
    }

    fn examine(&mut self, i: usize, choices: Vec<String>) -> Result<(), String> {
        let mut count = 0;
        // 每项检查分别取整、推进时间，交班或患者离院后停止后续检查。
        for id in choices {
            let p = &mut self.patients[i];
            if p.status != "active" || p.surgery_until > 0 {
                break;
            }
            if p.exams.iter().any(|e| e["id"] == id) {
                continue;
            }
            let check = checks()
                .iter()
                .find(|e| e["id"] == id)
                .ok_or("未知检查项目")?;
            let c = p.data();
            p.exams.push(json!({"id":id,"result":exam_result(c,&id),
                "timeCost":check["timeCost"],"displayName":check["displayName"]}));
            count += 1;
            self.advance(number(&check["timeCost"]), false);
            if self.phase != "game" {
                return Ok(());
            }
            let p = &mut self.patients[i];
            let initial = number(&c["complexityProgression"][0]);
            if p.exams.len() > 2 && initial != 0 && p.complexity > initial {
                p.complexity = initial.max(-100);
                p.face = c["faceProgression"][1]
                    .as_str()
                    .unwrap_or(&p.face)
                    .to_owned();
            }
        }
        if count > 0 {
            self.notify(format!(
                "{} · {count} 项检查结果已回",
                self.patients[i].name
            ));
        }
        Ok(())
    }

    fn evaluate_orders(&mut self, i: usize) {
        let countdown = if self.easy() { 90 } else { 70 };
        let p = &mut self.patients[i];
        let c = p.data();
        let drugs = ids(c, "correctDrugIds");
        let devices = ids(c, "correctDeviceIds");
        if (!drugs.is_empty() && !p.drugs_confirmed)
            || (!devices.is_empty() && !p.devices_confirmed)
        {
            return;
        }
        if drugs.iter().all(|d| p.drugs.contains(d))
            && devices.iter().all(|d| p.devices.contains(d))
        {
            self.stats.correct_treatments += 1;
            if p.critical {
                if !p.stabilized {
                    self.stats.stabilized += 1;
                }
                p.stabilized = true;
                p.countdown = 0;
            } else if c["canBecomeCritical"] == true {
                p.prevented = true;
                p.stabilized = true;
            }
            p.outcome = "improved".into();
            p.harmful = harmful(p);
            let decoys = ids(c, "decoyDrugIds");
            p.extras = p
                .drugs
                .iter()
                .filter(|d| !drugs.contains(d) && !decoys.contains(d) && d.as_str() != "no_drug")
                .count() as i32;
            self.stats.harmful += p.harmful;
            self.stats.extras += p.extras;
            // 沿用原版的复杂度上限，治疗成功只降低一级严重程度。
            p.severity = (p.severity - 1).max(0);
        } else {
            self.stats.wrong_treatments += 1;
            p.outcome = "worsened".into();
            p.severity = (p.severity + 1).min(5);
            p.complexity = (p.complexity - 12).max(-100);
            if p.critical {
                let cd = if p.countdown > 0 {
                    p.countdown
                } else {
                    countdown
                };
                p.countdown = cd.min((cd - 20).max(5));
            }
        }
        p.devices.clear();
        p.drugs.clear();
        p.devices_confirmed = false;
        p.drugs_confirmed = false;
        let result = if p.outcome == "improved" {
            "治疗后好转"
        } else {
            "治疗后病情加重"
        };
        self.notify(format!("{} · {result}", self.patients[i].name));
    }

    pub(crate) fn settle_surgery(&mut self, i: usize) {
        let countdown = if self.easy() { 90 } else { 70 };
        let p = &mut self.patients[i];
        if p.surgery_until == 0 {
            return;
        }
        let early = self.now < p.surgery_until;
        p.surgery_until = 0;
        // 原版的 107 例精神科病例均无手术指征，三种可选术式均按过度手术结算。
        self.stats.wrong_surgeries += 1;
        p.wrong_surgeries += 1;
        p.complexity = (p.complexity - 16).max(-100);
        p.severity = tier(p.complexity).max(p.severity + 1).min(5);
        p.stabilized = false;
        p.unstable = true;
        p.face = format!("F{}", p.severity);
        if p.critical {
            let cd = if p.countdown > 0 {
                p.countdown
            } else {
                countdown
            };
            p.countdown = (cd - 15).max(15);
        }
        let operation = surgeries()
            .iter()
            .find(|s| s["id"] == p.surgery_id)
            .and_then(|s| s["displayName"].as_str())
            .unwrap_or(&p.surgery_id);
        let summary = format!("{operation} 无手术指征过度手术，术后病情加重（基础分 -60）");
        let completed = format!("{:02}:{:02}", self.now / 60 % 24, self.now % 60);
        // 病历保留每次结算结果。后续预约会覆盖当前术式，旧记录仍需显示原术式和完成时刻。
        p.surgery_history.push(json!({
            "surgeryId":p.surgery_id, "displayName":operation, "summary":summary,
            "kind":"unindicated","outcome":"unindicated",
            "completedAt":completed,"earlyAtHandoff":early
        }));
        let message = format!("{} {summary}", p.name);
        self.notify(message);
        self.refresh_rating();
    }
}

fn harmful(p: &Patient) -> i32 {
    let drugs = ids(p.data(), "decoyDrugIds");
    let devices = ids(p.data(), "decoyDeviceIds");
    (p.drugs.iter().filter(|d| drugs.contains(d)).count()
        + p.devices.iter().filter(|d| devices.contains(d)).count()) as i32
}

fn treatment_score(p: &Patient) -> (i32, &'static str) {
    if p.outcome == "improved" {
        let deduction = (p.harmful * 10).min(20) + (p.extras * 3).min(9);
        return (
            (45 - deduction).max(20),
            if deduction == 0 {
                "治疗完整正确"
            } else {
                "治疗有效（含多余用药/仪器）"
            },
        );
    }
    if p.drugs_confirmed || p.devices_confirmed {
        let drugs = ids(p.data(), "correctDrugIds");
        let devices = ids(p.data(), "correctDeviceIds");
        let hits = drugs.iter().filter(|d| p.drugs.contains(d)).count()
            + devices.iter().filter(|d| p.devices.contains(d)).count();
        if hits == 0 {
            return (0, "已开立但未命中有效治疗");
        }
        let points = (25.0 * hits as f64 / (drugs.len() + devices.len()) as f64).round() as i32;
        return (
            (points - harmful(p) * 10).clamp(0, 25),
            "仅完成部分用药/仪器治疗",
        );
    }
    (
        0,
        if p.outcome == "worsened" {
            "治疗方案有误导致病情加重"
        } else {
            "未完成有效治疗"
        },
    )
}

// 只有门诊计算完整度，病房另计病情不稳出院的扣分。
fn completeness(p: &Patient) -> V {
    let c = p.data();
    let physical = if p.physical { 10 } else { 0 };
    let exams = c["exams"].as_array().unwrap();
    let missing: Vec<_> = exams
        .iter()
        .filter(|e| !p.exams.iter().any(|done| done["id"] == e["id"]))
        .filter_map(|e| e["displayName"].as_str().or(e["id"].as_str()))
        .collect();
    let total = exams.len();
    let hits = total - missing.len();
    let exam_score = if total == 0 {
        20
    } else {
        (20. * hits as f64 / total as f64).round() as i32
    };
    let mut details = if total == 0 {
        "本病例无必做检查".into()
    } else {
        format!("完成 {hits}/{total} 项推荐检查")
    };
    if !missing.is_empty() {
        details.push_str(&format!("（遗漏：{}）", missing.join("、")));
    }
    let label = diagnosis(p)
        .and_then(|o| o["label"].as_str())
        .unwrap_or(&p.diagnosis);
    let (dx, dx_status) = match p.correct {
        Some(true) => (25, format!("正确（{label}）")),
        Some(false) => (0, format!("诊断有误（{label}）")),
        None => (0, "未开具诊断".into()),
    };
    let (tx, tx_status) = treatment_score(p);
    let mut penalties = Vec::new();
    if p.critical && !p.stabilized {
        penalties.push(json!({"reason":"危重患者未稳定即结束诊断","points":30}));
    } else if p.critical {
        penalties.push(json!({"reason":"危重患者稳定后未收治入院","points":15}));
    } else if p.needs_admission {
        if p.outcome != "improved" || !p.stabilized {
            penalties.push(json!({"reason":"需住院患者未收治入院","points":25}));
        } else {
            penalties.push(json!({"reason":"建议收治入院却直接离院","points":15}));
        }
    }
    if !p.consulted
        && c["diagnosisOptions"]
            .as_array()
            .unwrap()
            .iter()
            .any(|d| d["correct"] == true && d["primaryDept"] != c["department"])
    {
        penalties.push(json!({"reason":"跨科病例未完成会诊","points":15}));
    }
    let base = tx + dx + exam_score + physical;
    let penalty: i32 = penalties.iter().map(|p| number(&p["points"])).sum();
    let score = (base - penalty).clamp(0, 100);
    let (grade, level, rating, points) = match score {
        90.. => ("优秀", "excellent", 8, 40),
        75.. => ("良好", "good", 4, 20),
        60.. => ("基本完整", "pass", 0, 0),
        40.. => ("存在遗漏", "warn", -6, -30),
        _ => ("严重遗漏", "danger", -12, -60),
    };
    json!({"patientName":p.name,"caseTitle":c["title"],"totalScore":score,"baseScore":base,
        "penaltyTotal":penalty,"grade":grade,"gradeLevel":level,"ratingDelta":rating,"scoreDelta":points,
        "breakdown":[
            {"key":"treatment","label":"用药 / 仪器治疗","score":tx,"max":45,"detail":tx_status},
            {"key":"diagnosis","label":"临床诊断","score":dx,"max":25,"detail":dx_status},
            {"key":"exams","label":"辅助检查","score":exam_score,"max":20,"detail":details},
            {"key":"physical","label":"体格检查","score":physical,"max":10,"detail":if p.physical {"已完成查体"}else{"未进行查体"}}
        ],"penalties":penalties})
}

fn unstable_face(p: &Patient) -> bool {
    matches!(p.face.as_str(), "F3" | "F4" | "F5" | "F6" | "F7") || (p.face == "F8" && !p.stabilized)
}

impl Game {
    fn discharge(&mut self, i: usize) {
        let before = self.rating;
        self.refresh_score();
        let raw = self.raw_rating();
        let score = self.score;
        let easy = self.easy();
        let p = &mut self.patients[i];
        let op = p.slot.starts_with("op-");
        let unstable =
            unstable_face(p) || (op && ((p.critical && !p.stabilized) || p.outcome != "improved"));
        let previous_score = number(&p.report["scoreDelta"]);
        let previous_rating = number(&p.report["ratingDelta"]);
        let mut adjustment = 0;
        let mut base_delta = 0;
        let mut summary = format!("{} 已出院", p.name);
        if op {
            // 返院后以本次完整度替换上次奖惩，避免重复得分。
            p.report = completeness(p);
            p.report["patientId"] = json!(i);
            adjustment = number(&p.report["ratingDelta"]) - previous_rating;
            base_delta = number(&p.report["scoreDelta"]) - previous_score;
            self.stats.completeness_rating += adjustment;
            self.stats.completeness_score += base_delta;
            self.stats.finished += 1;
            summary = format!(
                "{} 诊断完整性 {} 分（{}）",
                p.name,
                p.report["totalScore"],
                p.report["grade"].as_str().unwrap()
            );
        } else if unstable {
            self.stats.unstable_discharges += 1;
            base_delta = -30;
        }
        p.monitor = create_monitor(p, self.now, easy, op);
        p.status = "discharged".into();
        p.slot.clear();
        p.followup_done = false;
        p.followup = 0;
        let start = if self.level % 2 == 0 { 1020 } else { 480 };
        let earliest = ((start + self.end) / 2).max(self.now + 5);
        let latest = self.end - 30;
        let mut rng = rand::thread_rng();
        if !self.overtime && earliest < latest && rng.gen_bool(if unstable { 0.15 } else { 0.05 }) {
            p.followup = rng.gen_range(earliest..latest);
        }
        self.refresh_rating();
        let net = self.rating - before;
        let raw_delta = self.raw_rating() - raw;
        let score_net = self.score - score;
        let receipt = json!({
            "ratingBefore":before,"rawBefore":raw,"scoreBefore":score,"previousRating":previous_rating,
            "previousScore":previous_score,"ratingAfter":self.rating,"ratingNet":net,"scoreAfter":self.score,
            "scoreNet":score_net,"loadDelta":raw_delta-adjustment,"adjustment":net-raw_delta,
            "baseDelta":base_delta,"multiplier":(self.multiplier()*10000.).round()/10000.,
            "monitoring":self.patients[i].monitor["shouldDeteriorate"],"windowMinutes":5
        });
        self.patients[i].report["receipt"] = receipt;
        self.notify(format!(
            "{summary} · 当班净变化 {net:+} · 总分 {score_net:+}"
        ));
    }
}

fn create_monitor(p: &Patient, now: i32, easy: bool, op: bool) -> V {
    let resolved = p.outcome == "improved";
    let critical = p.critical && !p.stabilized;
    let worsened = p.outcome == "worsened" || p.wrong_surgeries > 0;
    let unmet = p.needs_admission && op && !p.stabilized;
    let potential = p.data()["canBecomeCritical"] == true && !p.prevented;
    let mut risk: f64 = 0.;
    if critical {
        risk += 3.5;
    }
    if worsened {
        risk += 2.8;
    }
    if !resolved {
        risk += 2.2;
    }
    risk += match p.correct {
        None => 1.,
        Some(false) => 1.4,
        Some(true) => 0.,
    };
    if unmet {
        risk += 1.6;
    }
    if potential && !p.stabilized {
        risk += 1.;
    }
    if (unstable_face(p) || p.severity >= 3) && !resolved && !p.stabilized {
        risk += 1.;
    }
    let safe = resolved && p.correct == Some(true) && !critical && !unmet && !worsened;
    let rate = if safe {
        0.
    } else {
        (risk * if easy { 75. } else { 100. }).round() / 100.
    };
    let chance = if rate == 0. {
        0.
    } else if critical || worsened {
        0.6
    } else if unmet || (!resolved && p.correct != Some(true)) {
        0.55
    } else if !resolved {
        0.45
    } else {
        0.3
    };
    json!({
        "active":true,"source":if op {"finish_diagnosis"}else{"discharge"},
        "dischargedAt":now,"windowMinutes":5,"elapsedMinutes":0,
        "baselineComplexity":p.complexity,"baselineSeverityTier":p.severity,"baselineCritical":p.critical,
        "currentComplexity":p.complexity,"currentSeverityTier":p.severity,"currentCritical":p.critical,
        "canBecomeCritical":potential,"stabilizedAtDischarge":p.stabilized,
        "shouldDeteriorate":rate>0.,"deteriorationRatePerMin":rate,"returnProbability":chance,
        "returnRolled":false,"returnRoll":null,"deterioratedWithoutReturn":false,
        "triggered":false,"triggerReason":null
    })
}

impl Game {
    pub(crate) fn monitor_triggered(&mut self, i: usize, delta: i32) -> bool {
        let m = &mut self.patients[i].monitor;
        if m["active"] != true || m["triggered"] == true || delta <= 0 {
            return false;
        }
        let elapsed = number(&m["elapsedMinutes"]);
        let window = number(&m["windowMinutes"]);
        let step = delta.min((window - elapsed).max(0));
        m["elapsedMinutes"] = json!(elapsed + step);
        if elapsed + step >= window {
            m["active"] = false.into();
        }
        if m["shouldDeteriorate"] != true || step == 0 {
            return false;
        }
        let drop = m["deteriorationRatePerMin"].as_f64().unwrap_or(0.) * step as f64;
        let accumulated =
            ((m["accumulatedDrop"].as_f64().unwrap_or(0.) + drop) * 100.).round() / 100.;
        m["accumulatedDrop"] = json!(accumulated);
        // 与 JS Math.round 一致，负半数向正无穷取整。
        let complexity =
            ((number(&m["currentComplexity"]) as f64 - drop + 0.5).floor() as i32).max(-100);
        let mut severity = number(&m["currentSeverityTier"]).max(tier(complexity));
        if m["canBecomeCritical"] == true && complexity <= -85 {
            severity = 5;
            m["currentCritical"] = true.into();
        }
        m["currentComplexity"] = json!(complexity);
        m["currentSeverityTier"] = json!(severity);
        let loss = (number(&m["baselineComplexity"]) - complexity).max(accumulated.round() as i32);
        let critical = if m["baselineCritical"] == true {
            m["stabilizedAtDischarge"] != true && loss >= 5
        } else {
            m["currentCritical"] == true
        };
        let reason = if critical {
            "危重病情迅速恶化"
        } else if loss >= 10 {
            "离院后短时间内病情急剧下滑"
        } else if severity > number(&m["baselineSeverityTier"]) && loss >= 6 {
            "离院后病情分级加重"
        } else if complexity <= -70 && loss >= 4 {
            "离院后病情跌破警戒线"
        } else {
            return false;
        };
        // 即使本次未返院也结束监测，避免短时操作增加抽取机会。
        let chance = m["returnProbability"]
            .as_f64()
            .unwrap_or(0.6)
            .clamp(0., 0.6);
        let roll = m["returnRoll"]
            .as_f64()
            .unwrap_or_else(|| rand::thread_rng().gen());
        m["returnRoll"] = json!(roll);
        m["returnRolled"] = true.into();
        m["active"] = false.into();
        if roll < chance {
            m["triggered"] = true.into();
            m["triggerReason"] = reason.into();
            true
        } else {
            m["deterioratedWithoutReturn"] = true.into();
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> Game {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            level: 1,
            next_arrival: 2000,
            ..Game::default()
        };
        g.patients.push(Patient {
            case: 0,
            name: "患者甲".into(),
            slot: "op-01".into(),
            status: "active".into(),
            complexity: -24,
            severity: 1,
            face: "F2".into(),
            spawn: 480,
            ..Patient::default()
        });
        g
    }

    fn act(g: &mut Game, kind: &str, choices: &[&str]) {
        g.clinical(0, kind, choices.iter().map(|s| s.to_string()).collect())
            .unwrap();
    }

    #[test]
    fn clinical_corrected_diagnosis_and_combination() {
        let mut g = game();
        act(&mut g, "diagnosis", &["hyperthyroid"]);
        act(&mut g, "consult", &["endocrinology"]);
        assert_eq!(g.stats.consults, 1);
        act(&mut g, "diagnosis", &["anxiety"]);
        assert_eq!((g.stats.correct_diagnoses, g.stats.wrong_diagnoses), (1, 0));
        assert_eq!(g.collection, vec![0]);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        assert_eq!(g.stats.correct_treatments, 0);
        assert_eq!(completeness(&g.patients[0])["totalScore"], 42);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(g.stats.correct_treatments, 1);
        assert!(g.clinical(0, "device", vec![]).is_err());
        assert_eq!(g.now, 525);
    }

    #[test]
    fn clinical_wrong_then_retry() {
        let mut g = game();
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "device", &["bp_monitor"]);
        act(&mut g, "drug", &["sertraline"]);
        assert_eq!(g.stats.wrong_treatments, 1);
        assert_eq!(g.patients[0].complexity, -36);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        assert_eq!(g.stats.correct_treatments, 0);
        act(&mut g, "device", &["bp_monitor"]);
        assert_eq!(g.stats.correct_treatments, 1);
        assert_eq!(g.patients[0].outcome, "improved");
    }

    #[test]
    fn clinical_batch_stops_at_handoff() {
        let mut g = game();
        g.now = g.end - 5;
        act(&mut g, "exam", &["psych_mood", "ecg"]);
        assert_eq!(g.phase, "handoff");
        assert_eq!(g.patients[0].exams.len(), 1);
        assert_eq!(g.patients[0].exams[0]["result"], "未见异常");
    }

    #[test]
    fn clinical_discharge_replaces_prior_grade() {
        let mut g = game();
        act(&mut g, "discharge", &[]);
        assert_eq!(
            (g.stats.completeness_rating, g.stats.completeness_score),
            (-12, -60)
        );
        let p = &mut g.patients[0];
        p.status = "active".into();
        p.slot = "op-01".into();
        p.monitor = V::Null;
        act(&mut g, "physical", &[]);
        act(&mut g, "exam", &["ecg", "tsh", "glu", "cbc", "cmp"]);
        act(&mut g, "diagnosis", &["anxiety"]);
        act(&mut g, "drug", &["sertraline", "lorazepam"]);
        act(&mut g, "device", &["bp_monitor"]);
        act(&mut g, "discharge", &[]);
        let p = &g.patients[0];
        assert_eq!(p.report["totalScore"], 100);
        assert_eq!(p.report["receipt"]["baseDelta"], 100);
        assert_eq!(
            (g.stats.completeness_rating, g.stats.completeness_score),
            (8, 40)
        );
        assert_eq!(p.monitor["shouldDeteriorate"], false);
    }

    #[test]
    fn clinical_monitor_rolls_once() {
        let mut g = game();
        act(&mut g, "discharge", &[]);
        assert_eq!(g.patients[0].monitor["returnProbability"], 0.55);
        g.patients[0].monitor["returnRoll"] = json!(0.54);
        assert!(!g.monitor_triggered(0, 2));
        assert!(g.monitor_triggered(0, 3));
        assert_eq!(g.patients[0].monitor["currentComplexity"], -40);
        assert!(!g.monitor_triggered(0, 5));
    }

    #[test]
    fn clinical_every_case_can_be_treated_through_the_action_api() {
        for difficulty in ["easy", "normal"] {
            for (case, c) in cases().iter().enumerate() {
                let mut g = game();
                g.difficulty = difficulty.into();
                g.patients.clear();
                g.spawn(case);
                g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
                    .unwrap();
                g.apply(&json!({"kind":"drug","i":0,"choices":c["correctDrugIds"]}))
                    .unwrap();
                if !ids(c, "correctDeviceIds").is_empty() {
                    g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
                        .unwrap();
                }
                let p = &g.patients[0];
                assert_eq!(p.correct, Some(true), "{}", c["id"]);
                assert_eq!(p.outcome, "improved", "{}", c["id"]);
                assert!(!p.critical || p.stabilized);
                assert_eq!(g.stats.correct_treatments, 1);
            }
        }
    }

    #[test]
    fn surgery_history_retains_completed_and_handoff_operations() {
        let mut g = game();
        act(&mut g, "admit", &[]);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        g.advance(40, false);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        g.finish(true);
        let history = &g.patients[0].surgery_history;
        assert_eq!(history.len(), 2);
        assert_eq!(history[0]["completedAt"], "09:00");
        assert_eq!(history[0]["earlyAtHandoff"], false);
        assert_eq!(history[0]["kind"], "unindicated");
        assert_eq!(history[1]["completedAt"], "09:15");
        assert_eq!(history[1]["earlyAtHandoff"], true);
        assert!(history[1]["summary"].as_str().unwrap().contains("-60"));
    }

    #[test]
    fn clinical_ward_surgery_settles_only_once() {
        let mut g = game();
        g.patients[0].complexity = -35;
        g.patients[0].severity = 2;
        act(&mut g, "admit", &[]);
        act(&mut g, "surgery", &["burr_hole_drainage"]);
        assert_eq!(g.patients[0].surgery_until, 540);
        g.settle_surgery(0);
        g.settle_surgery(0);
        assert_eq!(g.stats.wrong_surgeries, 1);
        assert_eq!(g.patients[0].complexity, -51);
        act(&mut g, "discharge", &[]);
        assert_eq!(g.stats.unstable_discharges, 1);
        assert_eq!(g.stats.finished, 0);
    }
}
