use super::*;
#[test]
fn all_exams() {
    assert_eq!((cases().len(), checks().len()), (107, 66));
    assert_eq!(
        cases()
            .iter()
            .map(|c| c["exams"].as_array().unwrap().len())
            .sum::<usize>(),
        381
    );
    assert_eq!(
        cases()
            .iter()
            .map(|c| workup_results(c).as_object().unwrap().len())
            .sum::<usize>(),
        6681
    );
    for c in cases() {
        for item in checks() {
            let id = item["id"].as_str().unwrap();
            let expected = c["exams"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .and_then(|e| e["result"].as_str())
                .or_else(|| workup_results(c)[id].as_str())
                .unwrap();
            assert_eq!(exam_result(c, id), expected);
        }
    }
}
#[test]
fn locked_requests_and_saves() {
    let mut g = Game::default();
    for (key, bad) in [
        ("mode", "endless"),
        ("difficulty", "hard"),
        ("difficulty", "hell"),
        ("department", "cardiology"),
    ] {
        let mut a = json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"easy","level":1});
        a[key] = bad.into();
        assert!(g.apply(&a).is_err());
        let mut save = serde_json::to_value(&g).unwrap();
        save[key] = bad.into();
        assert!(Game::load(&save.to_string()).is_err());
    }
}
#[test]
fn full_roundtrip() {
    let mut g = Game::default();
    g.apply(&json!({"kind":"start","mode":"campaign","department":"psychiatry","difficulty":"normal","level":1})).unwrap();
    assert_eq!(g.patients.len(), 2);
    let c = g.patients[0].data();
    let hit = c["exams"][0]["id"].clone();
    let miss = checks()
        .iter()
        .find(|e| {
            workup_results(c)[e["id"].as_str().unwrap()].is_string()
                && c["exams"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|x| x["id"] != e["id"])
        })
        .unwrap();
    let expected_extra = &workup_results(c)[miss["id"].as_str().unwrap()];
    g.apply(&json!({"kind":"exam","i":0,"choices":[hit,miss["id"]]}))
        .unwrap();
    let mut g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(g.patients[0].pending_exams.len(), 2);
    g.advance(30, true);
    let result = |id: &V| &g.patients[0].exams.iter().find(|e| &e["id"] == id).unwrap()["result"];
    assert_eq!(result(&hit), &c["exams"][0]["result"]);
    assert_eq!(result(&miss["id"]), expected_extra);
}

#[test]
fn collection_keeps_diagnosed_variants() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    for i in 0..2 {
        g.spawn(0);
        g.apply(&json!({"kind":"diagnosis","i":i,"choices":["anxiety"]}))
            .unwrap();
    }
    let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(
        g.view()["variants"]["0"],
        json!(["psy_anxiety_01", "psy_anxiety_01__v1"])
    );
    assert_eq!(g.collection, vec![0]);
}

#[test]
fn case_age_is_consistent_with_record() {
    let mut g = Game::default();
    for (i, c) in cases().iter().enumerate() {
        g.spawn(i);
        let age = g.patients[i].age;
        if let Some((prefix, _)) = c["medicalRecord"].as_str().unwrap().split_once('岁') {
            if let Ok(n) = prefix.trim_start_matches("患者").parse::<i32>() {
                assert_eq!(age, n, "{}", c["id"]);
            }
        }
    }
}

#[test]
fn overtime_handoff_settles_last_inoperable_bed() {
    let mut g = Game {
        phase: "game".into(),
        now: 1020,
        end: 1020,
        overtime: true,
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.apply(&json!({"kind":"surgery","i":0,"choices":["burr_hole_drainage"]}))
        .unwrap();
    assert_eq!(g.phase, "handoff");
    assert_eq!(g.stats.wrong_surgeries, 1);
    assert_eq!(g.unlocked, 2);
}

#[test]
fn easy_never_turns_critical_even_on_the_last_night() {
    let mut g = Game {
        difficulty: "easy".into(),
        level: 8,
        unlocked: 8,
        ..Game::default()
    };
    g.start_shift();
    assert_eq!(g.patients.len(), 3);
    assert!(g
        .patients
        .iter()
        .all(|p| !p.critical && p.data()["critical"] != true));
    g.spawn(45);
    for _ in 0..15 {
        g.advance(60, true);
        assert!(g.patients.iter().all(|p| !p.critical && p.countdown == 0));
    }
    assert_eq!(g.stats.deaths, 0);
}
#[test]
fn prescriptions_include_the_entire_psychiatry_catalog_once() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0);
    assert_eq!(g.options(&g.patients[0])["drug"], json!([]));
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
        .unwrap();
    let options = g.options(&g.patients[0]);
    let rows = options["drug"].as_array().unwrap();
    for d in drugs() {
        assert_eq!(
            rows.iter().filter(|r| r["id"] == d["id"]).count(),
            1,
            "{}",
            d["id"]
        );
    }
    assert!(rows[0]["common"] == true);
    let other = rows.iter().find(|r| r["id"] == "donepezil").unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":[other["id"]]}))
        .unwrap();
    // 该病历需要联合仪器，原版在两个医嘱均确认之后判定。
    assert!(g.patients[0].drugs_confirmed);
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.stats.wrong_treatments, 1);
    assert_eq!(g.stats.correct_treatments, 0);
    assert_eq!(g.patients[0].outcome, "worsened");
    assert!(g
        .apply(&json!({"kind":"drug","i":0,"choices":["nonexistent-drug"]}))
        .is_err());
}

#[test]
fn one_critical_slot_includes_waiting_surgery_followup_and_return() {
    for (difficulty, enabled) in [("normal", true), ("normal", false), ("easy", true)] {
        let mut g = Game {
            difficulty: difficulty.into(),
            critical_enabled: enabled,
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(1);
        let allowed = enabled && difficulty == "normal";
        assert_eq!(g.patients[0].critical, allowed);
        g.patients[0].stabilized = true;
        g.patients[0].surgery_until = 600;
        g.spawn(45);
        g.patients[1].progression = 1.;
        g.spawn(0);
        g.patients[2].status = "discharged".into();
        g.patients[2].slot.clear();
        g.patients[2].severity = 5;
        g.patients[2].followup = 485;
        g.spawn(0);
        let p = &mut g.patients[3];
        p.status = "discharged".into();
        p.slot.clear();
        p.monitor = json!({"active":true,"dischargedAt":480,"windowMinutes":5,
        "baselineComplexity":-88,"currentComplexity":-88,
        "baselineSeverityTier":4,"currentSeverityTier":4,
        "shouldDeteriorate":true,"deteriorationRatePerMin":4,
        "returnProbability":0.5,"returnRoll":0.0});
        g.advance(5, false);
        assert_eq!(g.stats.returns, 1);
        assert_eq!(g.patients.len(), 5);
        assert!(g.patients[1..]
            .iter()
            .all(|p| !p.critical && p.countdown == 0));
        g.patients[0].status = "waiting".into();
        g.patients[0].slot.clear();
        g.patients[0].surgery_until = 0;
        g.advance(5, false);
        assert!(!g.patients[1].critical);
    }
}

#[test]
fn old_saves_cannot_restore_two_critical_patients() {
    let mut g = Game {
        phase: "game".into(),
        critical_enabled: true,
        ..Game::default()
    };
    g.spawn(1);
    g.spawn(4);
    g.patients[1].critical = true;
    g.patients[1].countdown = 70;
    for (difficulty, expected) in [("easy", 0), ("normal", 1)] {
        g.difficulty = difficulty.into();
        let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
        assert_eq!(
            restored.patients.iter().filter(|p| p.critical).count(),
            expected
        );
        assert!(restored
            .patients
            .iter()
            .all(|p| p.critical || p.countdown == 0));
    }
}

#[test]
fn shift_critical_limits_across_day_and_night() {
    for difficulty in ["easy", "normal"] {
        let mut seen = 0;
        for n in 0..1000 {
            let mut g = Game {
                difficulty: difficulty.into(),
                level: n % 8 + 1,
                unlocked: 8,
                ..Game::default()
            };
            g.start_shift();
            let mut peak = 0;
            while g.phase == "game" {
                let count = g
                    .patients
                    .iter()
                    .filter(|p| p.critical && matches!(p.status.as_str(), "active" | "waiting"))
                    .count();
                peak = peak.max(count);
                assert!(count <= usize::from(!g.easy() && g.critical_enabled));
                // 用固定步长推进，让可能恶化的病例达到阈值，不依赖玩家治疗选择。
                g.advance(15, false);
            }
            if g.easy() {
                assert!(g.patients.iter().all(|p| !p.critical));
            }
            if peak > 0 {
                seen += 1;
            }
        }
        eprintln!("{difficulty}: {seen} / 1000 shifts had a critical patient");
    }
}

#[test]
fn later_line_switch_requires_case_evidence_and_only_one_alternative_scores() {
    let case = cases()
        .iter()
        .position(|c| c["id"] == "ext_psychiatry_9694f079")
        .unwrap();
    for (choices, physical, credited, extras, wrong) in [
        (vec!["quetiapine"], false, 0, 0, 1),
        (vec!["quetiapine"], true, 1, 0, 0),
        (vec!["olanzapine"], true, 1, 0, 0),
        (vec!["quetiapine", "olanzapine"], true, 1, 1, 0),
        (vec!["clozapine"], true, 0, 0, 1),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(case);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["schizophrenia"]}))
            .unwrap();
        if physical {
            g.apply(&json!({"kind":"physical","i":0})).unwrap();
        }
        g.apply(&json!({"kind":"drug","i":0,"choices":choices}))
            .unwrap();
        assert_eq!(
            g.stats.correct_treatments, credited,
            "{choices:?}, physical: {physical}"
        );
        assert_eq!(g.stats.extras, extras);
        assert_eq!(g.stats.wrong_treatments, wrong);
        if credited == 1 {
            g.apply(&json!({"kind":"discharge","i":0})).unwrap();
            let report = g.patients[0].report.to_string();
            assert!(report.contains(if extras == 0 {
                "治疗完整正确"
            } else {
                "含多余用药"
            }));
        }
    }
}

#[test]
fn all_case_alternatives_are_valid_and_scored_by_tier() {
    let known: std::collections::HashSet<&str> =
        drugs().iter().filter_map(|d| d["id"].as_str()).collect();
    let mut with_alternatives = 0;
    for (idx, c) in cases().iter().enumerate() {
        let decoys = ids(c, "decoyDrugIds");
        let eff = ids(c, "effectiveDrugIds");
        let sec = ids(c, "secondaryDrugIds");
        for id in eff.iter().chain(&sec) {
            assert!(
                known.contains(id.as_str()),
                "unknown drug {id} in {}",
                c["id"]
            );
            assert!(!decoys.contains(id), "decoy conflict {id} in {}", c["id"]);
        }
        let has_alt = !eff.is_empty()
            || !sec.is_empty()
            || c["effectiveRegimens"]
                .as_array()
                .is_some_and(|a| !a.is_empty());
        if has_alt {
            with_alternatives += 1;
        }
        // 逐例实际走 Game::apply 验证非一线/次选药均可触发得分。
        let try_plan = |choices: Vec<String>, expected_tx: i32| {
            let mut g = Game {
                phase: "game".into(),
                now: 480,
                end: 1020,
                ..Game::default()
            };
            g.spawn(idx);
            g.apply(&json!({"kind":"diagnosis","i":0,"choices":[c["correctDiagnosisId"]]}))
                .unwrap();
            if c["id"] == "ext_psychiatry_9694f079" {
                g.apply(&json!({"kind":"physical","i":0})).unwrap();
            }
            g.apply(&json!({"kind":"drug","i":0,"choices":choices}))
                .unwrap();
            if !ids(c, "correctDeviceIds").is_empty() {
                g.apply(&json!({"kind":"device","i":0,"choices":c["correctDeviceIds"]}))
                    .unwrap();
            }
            assert_eq!(g.patients[0].outcome, "improved", "{}", c["id"]);
            g.patients[0].slot = "op-01".into();
            g.apply(&json!({"kind":"discharge","i":0})).unwrap();
            assert_eq!(
                g.patients[0].report["breakdown"][0]["score"], expected_tx,
                "{}",
                c["id"]
            );
        };
        if let Some(d) = eff.first() {
            try_plan(vec![d.clone()], 45);
        }
        if let Some(d) = sec.first() {
            try_plan(vec![d.clone()], 35);
        }
    }
    // 除智力障碍外，其余 106 例均有可用的非一线/次选药物。
    assert_eq!(with_alternatives, 106);

    // 病例 0（焦虑障碍）：effective（escitalopram）与一线同分 45；secondary（buspirone）低 10 分 = 35。
    for (drug, expected_tx, expected_tier) in [
        ("escitalopram", 45, "effective"),
        ("buspirone", 35, "secondary"),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(0);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
            .unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":[drug]}))
            .unwrap();
        g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
            .unwrap();
        assert_eq!(g.patients[0].outcome, "improved");
        assert_eq!(g.patients[0].treatment_tier, expected_tier);
        g.apply(&json!({"kind":"discharge","i":0})).unwrap();
        assert_eq!(g.patients[0].report["breakdown"][0]["score"], expected_tx);
    }

    // 禁忌/不可用药物统一按治疗有误/病情加重扣分
    for (idx, dx, drug) in [
        (5, "bipolar_mania", "sertraline"),
        (87, "severe_depression", "amitriptyline"),
        (42, "dx_d022_0", "bupropion"),
    ] {
        let mut g = Game {
            phase: "game".into(),
            now: 480,
            end: 1020,
            ..Game::default()
        };
        g.spawn(idx);
        g.apply(&json!({"kind":"diagnosis","i":0,"choices":[dx]}))
            .unwrap();
        g.apply(&json!({"kind":"drug","i":0,"choices":[drug]}))
            .unwrap();
        assert_eq!(g.patients[0].outcome, "worsened");
        assert_eq!(g.stats.wrong_treatments, 1);
    }
}

#[test]
fn concurrent_exam_and_rescue_overtime_settle_independently() {
    // 场景 1：检查返诊患者先离院，不中断仍在进行的危重抢救。
    let mut g = Game {
        phase: "game".into(),
        now: 1015,
        end: 1020,
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(0); // 在检患者
    g.spawn(1); // 危重患者
    g.patients[1].countdown = 120;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]}))
        .unwrap();
    g.advance(5, false); // 到达 1020，同时触发 exam_overtime 与 overtime
    assert!(g.exam_overtime && g.overtime);
    assert!(g.apply(&json!({"kind":"standby","minutes":15})).is_err());

    // 检查完成后患者 0 返回并离院，此时不应提前交班，因患者 1 仍在抢救
    g.advance(20, false);
    assert_eq!(g.patients[0].status, "active");
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert!(!g.exam_overtime);
    assert!(g.overtime);
    assert_eq!(g.phase, "game");

    // 场景 2：抢救到达 60 分钟上限结算，但不踢走仍在续诊的检查患者
    let mut g = Game {
        phase: "game".into(),
        now: 1015,
        end: 1020,
        critical_enabled: true,
        next_arrival: 2000,
        ..Game::default()
    };
    g.spawn(0);
    g.spawn(1);
    g.patients[1].countdown = 200;
    g.apply(&json!({"kind":"exam","i":0,"choices":["tsh"]}))
        .unwrap();
    g.advance(5, false);
    g.advance(60, false); // 到 1080 结算抢救加班
    assert!(!g.overtime);
    assert!(g.overtime_settled);
    assert_eq!(g.stats.unstable_prognosis, 1);
    assert!(g.exam_overtime);
    assert_eq!(g.phase, "game");
    // 抢救结算后纯检查延时允许待命
    assert!(g.apply(&json!({"kind":"standby","minutes":15})).is_ok());
    // 检查患者离院后正常交班
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.phase, "handoff");
}

#[test]
fn diagnosis_options_are_deterministically_shuffled() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    let mut not_first = 0;
    for i in 0..20 {
        g.spawn(i);
        let p = &g.patients[i];
        let a = g.options(p)["diagnosis"].as_array().unwrap().clone();
        let b = g.options(p)["diagnosis"].as_array().unwrap().clone();
        assert_eq!(a, b, "same patient must keep identical order");
        if a[0]["id"] != p.data()["correctDiagnosisId"] {
            not_first += 1;
        }
    }
    assert!(not_first > 0, "correct diagnosis must not always be first");
}

#[test]
fn changing_diagnosis_clears_pending_orders_and_wrong_dx_reduces_reward() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0); // psy_anxiety_01，需要 bp_monitor
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["anxiety"]}))
        .unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]}))
        .unwrap();
    assert!(g.patients[0].drugs_confirmed);
    // 改诊断应清空未结算医嘱
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["hyperthyroid"]}))
        .unwrap();
    assert!(!g.patients[0].drugs_confirmed);
    assert!(g.patients[0].drugs.is_empty());

    // 在错误诊断下开出有效药 + 仪器：好转但奖励折减
    g.apply(&json!({"kind":"drug","i":0,"choices":["sertraline"]}))
        .unwrap();
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.patients[0].outcome, "improved");
    assert!(g.patients[0].treated_wrong_dx);
    assert_eq!(g.stats.correct_treatments, 0);
    g.apply(&json!({"kind":"discharge","i":0})).unwrap();
    assert_eq!(g.patients[0].report["breakdown"][0]["score"], 30);
}

#[test]
fn partial_regimen_reports_incomplete_without_worsening() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(1); // psy_delirium_01，需要 ns_iv + ceftriaxone
    g.patients[0].critical = false;
    g.apply(&json!({"kind":"diagnosis","i":0,"choices":["delirium"]}))
        .unwrap();
    let before_complexity = g.patients[0].complexity;
    g.apply(&json!({"kind":"drug","i":0,"choices":["ns_iv"]}))
        .unwrap();
    g.apply(
        &json!({"kind":"device","i":0,"choices":["monitor_multi","oxygen_therapy","glucometer"]}),
    )
    .unwrap();
    assert_eq!(g.patients[0].outcome, "partial");
    assert_eq!(g.stats.wrong_treatments, 0);
    assert_eq!(g.patients[0].complexity, before_complexity);
}

#[test]
fn load_recovers_examining_patient_without_pending_exams() {
    let mut g = Game {
        phase: "game".into(),
        now: 480,
        end: 1020,
        ..Game::default()
    };
    g.spawn(0);
    g.patients[0].status = "examining".into();
    g.patients[0].slot.clear();
    g.patients[0].pending_exams.clear();
    let restored = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(restored.patients[0].status, "waiting");
    assert!(restored.patients[0].exam_returning);
}
