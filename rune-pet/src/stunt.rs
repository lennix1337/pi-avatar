//! Onto a window, off it and down to the floor: which clips of `models/anim/pet`, in which order, and how far each
//! one takes her. All lengths are in hip heights, up is positive.

use std::collections::VecDeque;

use crate::gait::{Cue, Move, Moves};
use crate::ice::{Act, Follow, LEAD, Piece, Shape};

/// A leap to start a climb is at least this high, and so many rounds are enough for anybody to watch.
const FIRST_LEAP: f32 = 0.34;
const ROUNDS: f32 = 7.0;
/// From her middle to the side of the window she holds on to.
pub const HOLD: f32 = 0.188;
/// A side that begins higher than this over her floor is out of reach.
pub const GAP: f32 = 2.2;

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
    mirror: bool,
}

impl Beat {
    /// Ahead and up at `t`. A clip that was made going straight up still has to take her aside when its size says so.
    fn at(&self, t: f32) -> [f32; 2] {
        let [ahead, up] = self.way.root(t);
        if self.size.is_none() || self.way.reach().abs() > 1e-3 {
            return [ahead, up];
        }
        let k = ((t - self.from) / (self.to - self.from).max(1e-3)).clamp(0.0, 1.0);
        [k * k * (3.0 - 2.0 * k), up]
    }
}

/// A row of clips, one after the other.
#[derive(Clone, Debug)]
pub struct Stunt {
    beats: VecDeque<Beat>,
    t: f32,
    mirror: bool,
}

impl Stunt {
    pub fn new(mirror: bool) -> Self {
        Self { beats: VecDeque::new(), t: 0.0, mirror }
    }

    fn add(&mut self, moves: &'static Moves, name: &str, rounds: f32, size: Option<[f32; 2]>, pace: f32) {
        // A clip that is not there is left out: she goes on with the next one.
        if let Some((clip, way)) = moves.get_key_value(name) {
            let beat = Beat { clip, way, from: 0.0, to: way.seconds * rounds, pace, size, mirror: self.mirror };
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

    /// The other way round from the rest.
    fn flipped(mut self, mirror: bool) -> Self {
        if let Some(beat) = self.beats.back_mut() {
            beat.mirror = mirror;
        }
        self
    }

    /// In so many seconds.
    fn within(mut self, seconds: f32) -> Self {
        if let Some(beat) = self.beats.back_mut() {
            beat.pace = (beat.to - beat.from) / seconds;
        }
        self
    }

    /// Seconds from now to its end.
    pub fn lasts(&self) -> f32 {
        self.beats.iter().map(|b| (b.to - b.from) / b.pace).sum()
    }

    pub fn cue(&self) -> Option<Cue> {
        self.beats.front().map(|b| Cue { clip: b.clip, t: self.t, mirror: b.mirror, whole: true })
    }

    /// The window moved before her last leap: it goes to where the window is now. False when no leap is left, and what
    /// she holds on to takes her along.
    pub fn aim(&mut self, by: [f32; 2]) -> bool {
        let Some(size) = self.beats.iter_mut().skip(1).rev().find_map(|b| b.size.as_mut()) else { return false };
        *size = [size[0] + by[0], size[1] + by[1]];
        true
    }

    /// How far it took her in `dt`: across the screen and up; and whether there is more.
    pub fn step(&mut self, dt: f32) -> ([f32; 2], bool) {
        let (mut moved, mut left) = ([0.0; 2], dt);
        while let Some(beat) = self.beats.front().copied() {
            let now = (left * beat.pace).min(beat.to - self.t);
            let (a, b) = (beat.at(self.t), beat.at(self.t + now));
            for i in 0..2 {
                moved[i] += (b[i] - a[i]) * beat.size.map_or(if i == 0 && beat.mirror { -1.0 } else { 1.0 }, |s| s[i]);
            }
            self.t += now;
            left -= now / beat.pace;
            if self.t < beat.to - 1e-5 {
                return (moved, true);
            }
            self.beats.pop_front();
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

/// High enough to climb a side.
pub fn has_side(moves: &Moves, rise: f32) -> bool {
    moves.get("side_over").is_some_and(|m| rise - m.rise() > FIRST_LEAP)
}

/// The ways up to a seat this much higher than where she sits on the floor's own level, from under it.
pub fn climbs(rise: f32) -> Vec<(&'static str, f32)> {
    let mut out = Vec::new();
    if rise < 0.75 {
        out.push(("hop", 3.0));
    }
    if (0.1..2.0).contains(&rise) {
        out.push(("twirl", 2.0));
    }
    out
}

/// Up to a window: `ahead` and `rise` from where she stands to where she will sit, or `ahead` to the side she climbs, which
/// begins `gap` over her floor.
pub fn climb(moves: &'static Moves, how: &str, ahead: f32, rise: f32, gap: f32, mirror: bool) -> Stunt {
    let stunt = Stunt::new(mirror);
    let lead = moves.get("perch_land").map_or(0.0, |m| m.lead);
    let round = moves.get("side_wall").map_or(1.0, Move::rise).max(0.1);
    let over = moves.get("side_over").map_or(0.0, Move::rise);
    match how {
        "hop" => stunt.then(moves, "climb_perch").leap(moves, "climb_hop", ahead, rise).then(moves, "perch_land").from(lead),
        "twirl" => stunt.then(moves, "climb_gather").leap(moves, "climb_twirl", ahead, rise).then(moves, "perch_land").from(lead),
        _ => {
            let up = rise - over;
            let rounds = ((up - FIRST_LEAP.max(gap)) / round).floor().clamp(0.0, ROUNDS);
            let pace = 1.0 + 0.05 * rounds;
            let mut stunt = stunt.then(moves, "side_ready").leap(moves, "side_leap", ahead, up - rounds * round);
            let before = if how == "slip" { (rounds * 0.6).ceil() } else { rounds };
            if before > 0.0 {
                stunt.add(moves, "side_wall", before, None, pace);
            }
            if how == "slip" {
                stunt.add(moves, "side_slip", 1.0, None, 1.0);
                if rounds > before {
                    stunt.add(moves, "side_wall", rounds - before, None, pace);
                }
            }
            stunt.then(moves, "side_over")
        }
    }
}

/// Off the desktop: gathered, unless she sits, and up with a turn. And when her feet leave it.
pub fn depart(moves: &'static Moves, seated: bool, mirror: bool) -> (Stunt, f32) {
    let mut stunt = Stunt::new(mirror);
    if !seated {
        stunt.add(moves, "climb_gather", 1.0, None, 1.7);
    }
    let up = stunt.lasts();
    (stunt.leap(moves, "climb_twirl", 0.0, 2.2), up)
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
        Cause::Hop if drop < 3.6 => &[("air_drop", 3.0), ("air_glide", 2.0)],
        Cause::Hop => &[("air_flip", 4.0), ("air_glide", 3.0), ("air_drop", 1.0)],
        _ if drop < 2.0 => &[("air_drop", 2.0), ("air_flail", 1.0)],
        _ => &[("air_flail", 4.0), ("air_back", 1.5)],
    }
}

/// How she comes down from that.
pub fn landings(air: &str, drop: f32) -> &'static [(&'static str, f32)] {
    match air {
        "air_glide" => &[("land_soft", 1.0)],
        "air_flip" => &[("land_hero", 3.0), ("land_crouch", 1.0)],
        "air_back" => &[("land_sit", 1.0)],
        "air_flail" => &[("land_sit", 2.0), ("land_crouch", 2.0), ("land_stumble", 1.0)],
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

// -------------------------------------------------------------------------------- with ice

/// A stunt and the ice that goes with it, whose places are in hip heights from where she begins, up positive.
pub type Magic = (Stunt, Vec<Piece>);

/// The last leap, from the ice to the edge she sits on.
const LAST: f32 = 0.92;
/// A soldier's back, bent over on the floor.
const BACK: f32 = 0.96;

/// The ways up with ice.
pub fn ice_climbs(rise: f32) -> Vec<(&'static str, f32)> {
    let mut out = Vec::new();
    if rise > 1.5 {
        out.push(("pillar", 2.0));
    }
    if (1.4..7.0).contains(&rise) {
        out.push(("steps", 2.0));
    }
    if rise > LAST + BACK + 0.7 {
        out.push(("soldiers", 4.0));
    }
    out
}

pub fn ice_climb(moves: &'static Moves, how: &str, ahead: f32, rise: f32, mirror: bool) -> Magic {
    let (up, mut ice) = (rise - LAST, Vec::new());
    let mut stunt = Stunt::new(mirror).then(moves, "ice_call");
    // It answers while her hand is still going up.
    let called = stunt.lasts();
    if how == "pillar" {
        ice.push(Piece::new(Shape::Pillar, (0.0, 0.0), called - 0.12, 0.0).follows(Follow::Rise));
        stunt.add(moves, "ice_rise", 1.0, Some([0.0, up]), 1.0);
        stunt = stunt.within((up / 2.4).clamp(1.3, 3.6));
        ice[0].until = stunt.lasts() - called + 0.12 + 1.0;
    } else {
        let soldiers = how == "soldiers";
        let first = if soldiers { BACK } else { (up / (up / 0.66).ceil()).min(up) };
        let more = if soldiers { ((up - first) / 1.2).ceil().clamp(1.0, 6.0) } else { (up / 0.66).ceil().min(10.0) - 1.0 };
        let each = if more > 0.0 { (up - first) / more } else { 0.0 };
        let (mut x, mut y) = (0.0, 0.0);
        for i in 0..=more as usize {
            let side = if (i % 2 == 0) == mirror { -1.0 } else { 1.0 };
            let goal = (ahead * (i + 1) as f32 / (more + 1.0) + side * if soldiers { 0.3 } else { 0.26 }, y + if i == 0 { first } else { each });
            stunt.add(moves, "ice_hop", 1.0, Some([goal.0 - x, goal.1 - y]), 1.0);
            stunt = stunt.flipped((i % 2 == 1) != mirror).within(0.5 + 0.12 * (goal.1 - y).min(1.4));
            (x, y) = goal;
            // Her foot comes down on it at the end of this hop.
            let touch = stunt.lasts();
            let soldier = |act, met: f32, lasts: f32| Piece::new(Shape::Soldier { act, met }, (x, if act == Act::Step { 0.0 } else { y }), touch - met, met + lasts).mirrored(side > 0.0);
            ice.push(match (soldiers, i) {
                (true, 0) => soldier(Act::Step, 0.75, 1.5),
                // He is light and dust again before he reaches the floor.
                (true, _) => soldier(Act::Leap, 0.6, ((0.49 + 12.0 * (y * 0.92 - 0.75).max(0.1)).sqrt() - 0.7).clamp(1.5, 6.6) / 6.0),
                _ => Piece::new(Shape::Step, (x, y), touch - 0.34, 0.34 + 0.75),
            });
        }
        let lead = moves.get("perch_land").map_or(0.0, |m| m.lead);
        return (stunt.leap(moves, "climb_twirl", ahead - x, rise - y).then(moves, "perch_land").from(lead), ice);
    }
    let lead = moves.get("perch_land").map_or(0.0, |m| m.lead);
    (stunt.leap(moves, "climb_twirl", ahead, rise - up).then(moves, "perch_land").from(lead), ice)
}

/// Help on the way down.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Help {
    /// Two soldiers catch her.
    Caught,
    Snow,
    Shield,
    Spirits,
    Ramp,
}

pub fn ice_falls(drop: f32, cause: Cause, hard: bool, room: f32) -> Vec<(Help, f32)> {
    let mut out = Vec::new();
    if cause == Cause::Hop && drop > 1.4 && room > ramp_ahead(drop) + ramp_run(drop) + 0.3 {
        out.push((Help::Ramp, 4.0));
    }
    if drop > 1.4 {
        out.push((Help::Spirits, 1.5));
    }
    if cause != Cause::Hop && drop > 1.6 {
        out.extend([(Help::Caught, 3.0), (Help::Snow, 2.0)]);
    }
    if cause != Cause::Hop && (hard || drop > 4.0) {
        out.push((Help::Shield, if hard { 6.0 } else { 2.0 }));
    }
    out
}

fn ramp_ahead(drop: f32) -> f32 {
    (drop * 1.5).clamp(2.2, 7.0)
}

/// How far she still slides on the floor: at the speed the ramp gives her.
fn ramp_run(drop: f32) -> f32 {
    ramp_ahead(drop) * 0.3
}

/// Off the edge and down a ramp that grows ahead of her skates.
pub fn ramp(moves: &'static Moves, drop: f32, mirror: bool) -> Magic {
    let (side, ahead) = (if mirror { -1.0 } else { 1.0 }, ramp_ahead(drop));
    let mut stunt = Stunt::new(mirror).then(moves, "off_hop");
    let (begin, off) = (stunt.lasts(), moves.get("off_hop").map_or(0.0, Move::rise));
    let seconds = (0.8 + 0.24 * drop).clamp(1.2, 2.6);
    stunt.add(moves, "ice_slide", 1.0, Some([side * ahead, drop + off]), 1.0);
    stunt = stunt.within(seconds);
    // The brake begins at the speed the slide ends with: 1.6 of its length a second, and it halves on the way.
    let brake = 1.0 * ramp_run(drop) / (0.8 * ahead / seconds);
    stunt.add(moves, "ice_brake", 1.0, Some([side * ramp_run(drop), 0.0]), 1.0);
    stunt = stunt.within(brake * 1.3);
    let count = (ahead.hypot(drop) / 0.15).ceil().min(60.0) as usize;
    let ice = (0..=count).map(|i| {
        let u = i as f32 / count as f32;
        // When she is there, and the ground under her.
        let (t, y) = (begin + seconds * u.powf(1.0 / 1.6), off - (drop + off) * (1.0 - (1.0 - u).powf(1.6)));
        let slope = -(drop + off) * 1.6 * (1.0 - u).powf(0.6) / ahead;
        let place = Piece::new(Shape::Slab { slope: slope.atan() }, (side * ahead * u, y), t - LEAD, LEAD + 0.6).mirrored(mirror);
        Piece { tall: (drop + y).max(0.0), seed: i as u32, ..place }
    }).collect();
    (stunt, ice)
}
