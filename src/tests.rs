use super::*;
#[test]
fn all_exams() {
    assert_eq!((cases().len(), checks().len()), (107, 27));
    for c in cases() {
        for item in checks() {
            let id = item["id"].as_str().unwrap();
            let expected = c["exams"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .map_or("未见异常", |e| e["result"].as_str().unwrap());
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
            exam_result(c, e["id"].as_str().unwrap()) == "未见异常"
                && c["exams"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .all(|x| x["id"] != e["id"])
        })
        .unwrap();
    g.apply(&json!({"kind":"exam","i":0,"choices":[hit,miss["id"]]}))
        .unwrap();
    let g = Game::load(&serde_json::to_string(&g).unwrap()).unwrap();
    assert_eq!(g.patients[0].exams[0]["result"], c["exams"][0]["result"]);
    assert_eq!(g.patients[0].exams[1]["result"], "未见异常");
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
    for d in primary() {
        assert_eq!(
            rows.iter().filter(|r| r["id"] == d["id"]).count(),
            1,
            "{}",
            d["id"]
        );
    }
    assert!(rows[0]["common"] == true);
    let other = rows.iter().find(|r| r["common"] == false).unwrap();
    g.apply(&json!({"kind":"drug","i":0,"choices":[other["id"]]}))
        .unwrap();
    // 该病历需要联合仪器，原版在两个医嘱均确认之后判定。
    assert!(g.patients[0].drugs_confirmed);
    g.apply(&json!({"kind":"device","i":0,"choices":["bp_monitor"]}))
        .unwrap();
    assert_eq!(g.stats.wrong_treatments, 1);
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
