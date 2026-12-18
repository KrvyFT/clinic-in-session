use super::*;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct Entry {
    at: i32,
    patient: String,
    reason: String,
    requested: i32,
    delta: i32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Doctor {
    stress: i32,
    energy: i32,
    focus: i32,
    morale: i32,
    net: i32,
    reward_tenths: i32,
    entries: Vec<Entry>,
}

impl Default for Doctor {
    fn default() -> Self {
        Self {
            stress: 10,
            energy: 100,
            focus: 90,
            morale: 75,
            net: 0,
            reward_tenths: 0,
            entries: vec![],
        }
    }
}

pub(super) enum Activity {
    Work,
    Standby,
    Diagnosis { correct: bool },
}

impl Doctor {
    pub(super) fn exhausted(&self) -> bool {
        self.stress >= 100
    }
    pub(super) fn time_tenths(&self) -> i32 {
        12 - (self.energy.clamp(0, 100) / 20).min(4)
    }
    fn income_tenths(&self) -> i32 {
        match self.morale {
            ..=19 => 8,
            20..=39 => 9,
            40..=79 => 10,
            _ => 12,
        }
    }
    pub(super) fn effects(&self) -> V {
        let mask = match self.focus {
            ..=19 => 45,
            20..=39 => 30,
            40..=59 => 15,
            _ => 0,
        };
        json!({"mask":mask,"timeTenths":self.time_tenths(),"incomeTenths":self.income_tenths()})
    }
    fn adjust(&mut self, stress: i32, energy: i32, focus: i32, morale: i32) {
        self.stress = self.stress.saturating_add(stress).clamp(0, 100);
        self.energy = self.energy.saturating_add(energy).clamp(0, 100);
        self.focus = self.focus.saturating_add(focus).clamp(0, 100);
        self.morale = self.morale.saturating_add(morale).clamp(0, 100);
    }

    pub(super) fn elapse(&mut self, minutes: i32, activity: Activity) {
        let units = minutes.max(0) / 5;
        match activity {
            Activity::Work => self.adjust(units, -units, -units, 0),
            Activity::Standby => {
                let rest = units.max(1);
                self.adjust(-2 * rest, 2 * rest, 2 * rest, rest);
            }
            // 诊断按次结算，不能再叠加这 5 分钟的普通工作消耗。
            Activity::Diagnosis { correct } => {
                let mut rng = rand::thread_rng();
                let stress = if correct { 0 } else { rng.gen_range(5..=10) };
                let mut cost = || rng.gen_range(1..=5);
                self.adjust(stress, -cost(), -cost(), -cost());
            }
        }
    }

    pub(super) fn record(
        &mut self,
        coins: &mut i32,
        at: i32,
        patient: &str,
        reason: String,
        base: i32,
    ) {
        // 小额奖励也享受士气倍率，未满一枚的部分在同一班内累计。罚金和技能价格始终按原值。
        let requested = if base > 0 {
            let tenths = base * self.income_tenths() + self.reward_tenths;
            self.reward_tenths = tenths % 10;
            tenths / 10
        } else {
            base
        };
        let balance = coins.saturating_add(requested).max(0);
        let delta = balance - *coins;
        *coins = balance;
        self.net += delta;
        self.entries.push(Entry {
            at,
            patient: patient.to_owned(),
            reason,
            requested,
            delta,
        });
    }

    pub(super) fn exam(&mut self, coins: &mut i32, at: i32, p: &Patient, name: &str) {
        self.record(coins, at, &p.name, format!("推荐检查 · {name}"), 2);
    }

    pub(super) fn success(
        &mut self,
        coins: &mut i32,
        at: i32,
        p: &Patient,
        score: i32,
        extra: i32,
    ) {
        if !p.prior_success {
            self.record(
                coins,
                at,
                &p.name,
                format!("治疗好转 · {score} 分"),
                (score / 5).clamp(1, 20),
            );
            self.record(coins, at, &p.name, "有效用药".into(), 5);
        }
        self.excess(coins, at, p, extra);
        self.adjust(-6, 0, 3, 4);
    }

    fn excess(&mut self, coins: &mut i32, at: i32, p: &Patient, extra: i32) {
        if extra > 0 {
            self.record(
                coins,
                at,
                &p.name,
                format!("多余治疗 × {extra}"),
                -3 * extra,
            );
        }
    }

    pub(super) fn worsening(
        &mut self,
        coins: &mut i32,
        at: i32,
        p: &Patient,
        wrong_drugs: usize,
        extra_devices: i32,
    ) {
        self.adjust(10, 0, -5, -6);
        if wrong_drugs > 0 {
            self.record(coins, at, &p.name, "错药致病情恶化".into(), -8);
        }
        // 已按恶化处罚第一种错药，避免同一药物再算一次多开。
        let extra = extra_devices + wrong_drugs.saturating_sub(1) as i32;
        self.excess(coins, at, p, extra);
    }

    pub(super) fn surgery(&mut self, coins: &mut i32, at: i32, p: &Patient) {
        self.adjust(6, 0, -3, -4);
        self.record(coins, at, &p.name, "无指征手术".into(), -3);
    }
}
