//! How she covers the ground: the walks of `models/anim/pet`, each a start, a cycle, a turn and a stop.
//! The clip says how far its steps go, so the window goes as fast as her feet and a foot that is down stays put.

use std::collections::BTreeMap;

use serde::Deserialize;

use crate::props::Keys;

/// One clip of the pet as its index describes it.
#[derive(Clone, Debug, Deserialize)]
pub struct Move {
    pub seconds: f32,
    /// `[time, ahead, up]` in hip heights: the way she goes while it plays.
    #[serde(default)]
    root: Keys<3>,
    /// Where the cycle goes on after this one, in seconds.
    #[serde(default)]
    pub from: f32,
    /// A landing starts this long before she touches.
    #[serde(default)]
    pub lead: f32,
}

impl Move {
    /// Ahead and up at `t`. A cycle goes on for ever.
    pub fn root(&self, t: f32) -> [f32; 2] {
        let Some(last) = self.root.last() else { return [0.0; 2] };
        // The rest is taken from the same count of rounds: the two must not round apart where one ends.
        let rounds = if last[0] > 0.0 && t > last[0] { (t / last[0]).floor() } else { 0.0 };
        let t = t - rounds * last[0];
        let i = self.root.iter().rposition(|k| k[0] <= t).unwrap_or(0);
        let (a, b) = (self.root[i], self.root[(i + 1).min(self.root.len() - 1)]);
        let k = if b[0] > a[0] { ((t - a[0]) / (b[0] - a[0])).clamp(0.0, 1.0) } else { 0.0 };
        [1, 2].map(|c| rounds * last[c] + a[c] + (b[c] - a[c]) * k)
    }

    pub fn reach(&self) -> f32 {
        self.root.last().map_or(0.0, |k| k[1])
    }

    pub fn rise(&self) -> f32 {
        self.root.last().map_or(0.0, |k| k[2])
    }
}

pub type Moves = BTreeMap<String, Move>;

/// What the pet asks of the clips this frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cue {
    pub clip: &'static str,
    pub t: f32,
    /// Made for the right of the screen; this shows it for the left.
    pub mirror: bool,
    /// It needs her hands too: no gesture goes over it.
    pub whole: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Part {
    Start,
    Go,
    Turn,
    Stop,
}

/// The parts of one walk.
#[derive(Clone, Debug)]
struct Gait {
    name: &'static str,
    parts: [(&'static str, &'static Move); 6],
}

const ENDINGS: [&str; 6] = ["", "_start", "_start_l", "_stop", "_stop_l", "_turn"];

impl Gait {
    fn of(moves: &'static Moves, name: &str) -> Option<Self> {
        let mut parts = Vec::with_capacity(6);
        for ending in ENDINGS {
            let (key, value) = moves.get_key_value(&format!("walk_{name}{ending}"))?;
            parts.push((key.as_str(), value));
        }
        Some(Self { name: parts[0].0, parts: parts.try_into().ok()? })
    }

    fn part(&self, part: Part, left: bool) -> (&'static str, &'static Move) {
        self.parts[match (part, left) {
            (Part::Go, _) => 0,
            (Part::Start, false) => 1,
            (Part::Start, true) => 2,
            (Part::Stop, false) => 3,
            (Part::Stop, true) => 4,
            (Part::Turn, _) => 5,
        }]
    }
}

/// A walk under way.
#[derive(Clone, Debug)]
pub struct Walk {
    gait: Gait,
    part: Part,
    t: f32,
    /// Whole cycles behind her.
    rounds: f32,
    /// -1 to the left of the screen, 1 to the right.
    pub facing: i8,
    /// Ground still to cover before she stops, in hip heights.
    left: f32,
    stopping: bool,
    /// Her steps are this much longer than the clip's, for the last one to end where she wants it. Too little to be seen.
    pub stretch: f32,
}

impl Walk {
    /// `ahead` and `behind`: the room on each side, and `far` how far she means to go, all in hip heights.
    pub fn new(moves: &'static Moves, name: &str, facing: i8, far: f32, ahead: f32, behind: f32) -> Option<Self> {
        let gait = Gait::of(moves, name)?;
        let least = gait.part(Part::Start, false).1.reach().max(gait.part(Part::Start, true).1.reach()) + 0.5 * gait.parts[0].1.reach() + gait.part(Part::Stop, false).1.reach();
        let (facing, room) = if ahead >= least { (facing, ahead) } else { (-facing, behind) };
        (room >= least).then_some(Self { gait, part: Part::Start, t: 0.0, rounds: 0.0, facing, left: far, stopping: false, stretch: 1.0 })
    }

    pub fn stop(&mut self) {
        self.stopping = true;
    }

    pub fn name(&self) -> &'static str {
        self.gait.name
    }

    pub fn skates(&self) -> bool {
        self.gait.name == "walk_skate"
    }

    pub fn cue(&self) -> Cue {
        Cue { clip: self.gait.part(self.part, self.facing < 0).0, t: self.t, mirror: self.facing < 0, whole: false }
    }

    /// Ground covered in `dt`, in hip heights along the screen, and whether she is still walking. `room`: how far the
    /// edge of her floor is on the left and on the right.
    pub fn step(&mut self, dt: f32, mut room: [f32; 2]) -> (f32, bool) {
        let (mut moved, mut left_over) = (0.0, dt);
        loop {
            let (_, clip) = self.gait.part(self.part, self.facing < 0);
            // A cycle is left only where it begins: the other parts are made to meet it there.
            let end = if self.part == Part::Go { (self.rounds + 1.0) * clip.seconds } else { clip.seconds };
            let now = left_over.min(end - self.t);
            let ground = clip.root(self.t + now)[0] - clip.root(self.t)[0];
            let step = ground * f32::from(self.facing) * self.stretch;
            moved += step;
            self.left -= ground;
            room = [room[0] + step, room[1] - step];
            self.t += now;
            left_over -= now;
            if self.t < end - 1e-5 {
                return (moved, true);
            }
            let cycle = self.gait.parts[0].1;
            match self.part {
                Part::Stop => return (moved, false),
                Part::Start => (self.part, self.t, self.rounds) = (Part::Go, clip.from, 0.0),
                Part::Turn => {
                    self.facing = -self.facing;
                    (self.part, self.t, self.rounds) = (Part::Go, 0.0, 0.0);
                }
                Part::Go => {
                    self.rounds += 1.0;
                    let stop = self.gait.part(Part::Stop, self.facing < 0).1.reach();
                    let ahead = room[usize::from(self.facing > 0)];
                    if self.stopping || self.left < stop {
                        (self.part, self.t) = (Part::Stop, 0.0);
                    } else if ahead < cycle.reach() + stop {
                        (self.part, self.t) = (Part::Turn, 0.0);
                    }
                }
            }
        }
    }
}

#[test]
fn a_cycle_covers_even_ground_for_as_long_as_it_goes_on() {
    let cycle = Move { seconds: 1.2, root: vec![[0.0; 3], [1.2, 0.8415, 0.0]], from: 0.0, lead: 0.0 };
    for frame in 1..20_000 {
        let step = cycle.root(frame as f32 / 80.0)[0] - cycle.root((frame - 1) as f32 / 80.0)[0];
        assert!((step - 0.8415 / 96.0).abs() < 1e-3, "frame {frame}: {step}");
    }
}
