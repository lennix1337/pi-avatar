//! Onto a window, off it and down to the floor: which clips of `models/anim/pet`, in which order, and how far each
//! one takes her. All lengths are in hip heights, up is positive.

use std::collections::VecDeque;

use crate::gait::{Cue, Move, Moves};

/// Highest leap to an edge she does without climbing the rest.
const LEAP: f32 = 2.3;
/// A leap to start a climb is at least this high, and so many rounds are enough for anybody to watch.
const FIRST_LEAP: f32 = 0.34;
const ROUNDS: f32 = 7.0;

#[derive(Clone, Copy, Debug)]
struct Beat {
    clip: &'static str,
    way: &'static Move,
    /// Where in the clip it begins and ends; past one round for a cycle.
    from: f32,
    to: f32,
    /// Clip seconds in one second.
    pace: f32,
    /// For a clip that is made to fit: ahead and up.
    size: Option<[f32; 2]>,
}

/// A row of clips, one after the other.
#[derive(Clone, Debug)]
pub struct Stunt {
    beats: VecDeque<Beat>,
    t: f32,
    mirror: bool,
    /// Off the floor: what she holds on to takes her along.
    pub holds: bool,
}

impl Stunt {
    pub fn new(mirror: bool) -> Self {
        Self { beats: VecDeque::new(), t: 0.0, mirror, holds: false }
    }

    fn add(&mut self, moves: &'static Moves, name: &str, rounds: f32, size: Option<[f32; 2]>, pace: f32) {
        // A clip that is not there is left out: she goes on with the next one.
        if let Some((clip, way)) = moves.get_key_value(name) {
            let beat = Beat { clip, way, from: 0.0, to: way.seconds * rounds, pace, size };
            if self.beats.is_empty() {
                self.t = beat.from;
            }
            self.beats.push_back(beat);
        }
    }

    pub fn then(mut self, moves: &'static Moves, name: &str) -> Self {
        self.add(moves, name, 1.0, None, 1.0);
        self
    }

    /// From this moment of the last clip on.
    pub fn from(mut self, t: f32) -> Self {
        if let Some(beat) = self.beats.back_mut() {
            beat.from = t.min(beat.to);
        }
        if self.beats.len() == 1 {
            self.t = self.beats[0].from;
        }
        self
    }

    /// Through the air to a place this far ahead and up: the higher, the longer it takes.
    fn leap(mut self, moves: &'static Moves, name: &str, ahead: f32, up: f32) -> Self {
        self.add(moves, name, 1.0, Some([ahead, up]), 1.0 / (up.abs().max(0.1) / 0.7).sqrt().clamp(0.8, 1.8));
        self
    }

    pub fn cue(&self) -> Option<Cue> {
        self.beats.front().map(|b| Cue { clip: b.clip, t: self.t, mirror: self.mirror, whole: true })
    }

    /// The window moved before she took off: the leap goes to where it is now.
    pub fn aim(&mut self, by: [f32; 2]) {
        if let Some(size) = self.beats.iter_mut().find_map(|b| b.size.as_mut()) {
            *size = [size[0] + by[0], size[1] + by[1]];
        }
    }

    /// How far it took her in `dt`: across the screen and up; and whether there is more.
    pub fn step(&mut self, dt: f32) -> ([f32; 2], bool) {
        let (mut moved, mut left) = ([0.0; 2], dt);
        while let Some(beat) = self.beats.front().copied() {
            let now = (left * beat.pace).min(beat.to - self.t);
            let (a, b) = (beat.way.root(self.t), beat.way.root(self.t + now));
            for i in 0..2 {
                moved[i] += (b[i] - a[i]) * beat.size.map_or(if i == 0 && self.mirror { -1.0 } else { 1.0 }, |s| s[i]);
            }
            self.t += now;
            left -= now / beat.pace;
            if self.t < beat.to - 1e-5 {
                return (moved, true);
            }
            self.beats.pop_front();
            self.holds = true;
            self.t = self.beats.front().map_or(0.0, |b| b.from);
        }
        (moved, false)
    }
}

/// One of `all` by weight, and seldom the last one again.
pub fn choose(all: &[(&'static str, f32)], last: &str, dice: f32) -> &'static str {
    let weight = |w: &(&'static str, f32)| if w.0 == last && all.len() > 1 { 0.0 } else { w.1 };
    let mut at = dice * all.iter().map(weight).sum::<f32>();
    all.iter().find(|w| {
        at -= weight(w);
        weight(w) > 0.0 && at <= 0.0
    }).unwrap_or(&all[0]).0
}

/// The ways up to a seat this much higher than where she sits on the floor's own level.
pub fn climbs(rise: f32) -> Vec<(&'static str, f32)> {
    let hang = rise - 0.988;
    let mut out = Vec::new();
    if rise < 0.75 {
        out.push(("hop", 3.0));
    }
    if (0.1..2.0).contains(&rise) {
        out.push(("twirl", 2.0));
    }
    if (0.15..LEAP).contains(&hang) {
        out.push(("leap", 2.0));
    }
    if hang > FIRST_LEAP + 0.57 {
        out.extend([("wall", 3.0), ("slip", 1.5)]);
    }
    if out.is_empty() {
        out.push(("hop", 1.0));
    }
    out
}

/// Up to a window: `ahead` and `rise` from where she stands to where she will sit.
pub fn climb(moves: &'static Moves, how: &str, ahead: f32, rise: f32, mirror: bool) -> Stunt {
    let stunt = Stunt::new(mirror);
    let lead = moves.get("perch_land").map_or(0.0, |m| m.lead);
    let round = moves.get("climb_wall").map_or(1.0, Move::rise).max(0.1);
    let over = moves.get("climb_over").map_or(0.0, Move::rise);
    match how {
        "hop" => stunt.then(moves, "climb_perch").leap(moves, "climb_hop", ahead, rise).then(moves, "perch_land").from(lead),
        "twirl" => stunt.then(moves, "climb_gather").leap(moves, "climb_twirl", ahead, rise).then(moves, "perch_land").from(lead),
        "leap" => stunt.then(moves, "climb_ready").leap(moves, "climb_leap", ahead, rise - over).then(moves, "climb_over"),
        _ => {
            let up = rise - over;
            let rounds = ((up - FIRST_LEAP) / round).floor().clamp(0.0, ROUNDS);
            let mut stunt = stunt.then(moves, "climb_ready").leap(moves, "climb_leap", ahead, up - rounds * round);
            let before = if how == "slip" { (rounds * 0.6).ceil() } else { rounds };
            if before > 0.0 {
                stunt.add(moves, "climb_wall", before, None, 1.0);
            }
            if how == "slip" {
                stunt.add(moves, "climb_slip", 1.0, None, 1.0);
                if rounds > before {
                    stunt.add(moves, "climb_wall", rounds - before, None, 1.0);
                }
            }
            stunt.then(moves, "climb_over")
        }
    }
}

/// Why she is in the air.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cause {
    /// She pushed herself off.
    Hop,
    /// The window went away.
    Gone,
    /// He let go of her.
    Dropped,
}

/// How she falls `drop` hip heights.
pub fn falls(drop: f32, cause: Cause) -> &'static [(&'static str, f32)] {
    match cause {
        _ if drop < 0.7 => &[("air_drop", 1.0)],
        Cause::Hop if drop < 2.0 => &[("air_drop", 3.0), ("air_glide", 2.0)],
        Cause::Hop => &[("air_glide", 4.0), ("air_drop", 2.0), ("air_flail", 1.0)],
        _ if drop < 2.0 => &[("air_drop", 2.0), ("air_back", 2.0), ("air_flail", 1.0)],
        _ => &[("air_flail", 3.0), ("air_back", 2.0), ("air_glide", 1.0)],
    }
}

/// How she comes down from that.
pub fn landings(air: &str, drop: f32) -> &'static [(&'static str, f32)] {
    match air {
        "air_glide" => &[("land_soft", 1.0)],
        "air_back" => &[("land_sit", 1.0)],
        "air_flail" => &[("land_sit", 2.0), ("land_stumble", 2.0), ("land_crouch", 1.0)],
        _ if drop < 1.2 => &[("land_soft", 1.0)],
        _ => &[("land_crouch", 3.0), ("land_soft", 1.0), ("land_stumble", 1.0)],
    }
}

/// Everything from the moment her feet touch: `dice` says whether she tidies herself or looks back up.
pub fn land(moves: &'static Moves, how: &str, cause: Cause, mirror: bool, dice: f32) -> Stunt {
    let lead = moves.get(how).map_or(0.0, |m| m.lead);
    let mut stunt = Stunt::new(mirror).then(moves, how).from(lead);
    if how == "land_sit" {
        stunt = stunt.then(moves, "rise_sit");
    }
    match (how, cause) {
        ("land_sit" | "land_crouch" | "land_stumble", _) if dice < 0.45 => stunt.then(moves, "dust_off"),
        (_, Cause::Gone) if dice < 0.8 => stunt.then(moves, "look_up"),
        ("land_sit" | "land_stumble", Cause::Dropped) if dice < 0.75 => stunt.then(moves, "look_up"),
        _ => stunt,
    }
}
