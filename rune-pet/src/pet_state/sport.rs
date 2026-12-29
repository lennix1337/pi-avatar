//! Her legs when she plays: a dash after the ball and a leap for it, both quicker than any walk of hers. Her hands stay
//! free for `free.rs` to put them where the ball comes.

use super::{BREATH_SEC, Cue, ForcedBehavior, GRAVITY_DIP, PetMode, PetStateMachine, Stunt, Surface};

/// Points a second, and how fast she gets there and stops.
const FASTEST: f32 = 440.0;
const HASTE: f32 = 3000.0;
/// She bends her knees this long before her feet leave the floor.
pub const BEND_SEC: f32 = 0.13;
/// And gives way this long when they are back.
const LAND_SEC: f32 = 0.5;

#[derive(Clone, Copy, Debug)]
pub(super) enum Sport {
    /// To this place, `v` pixels a second now; `t` is the moment of the running clip that goes with the ground covered.
    Dash { to: f32, v: f32, t: f32 },
    Leap { t: f32, up: f32, across: f32 },
    Land { t: f32 },
}

/// How long a dash of so many points takes.
pub fn dash_sec(points: f32) -> f32 {
    let ramp = FASTEST * FASTEST / HASTE;
    if points < ramp { 2.0 * (points / HASTE).sqrt() } else { points / FASTEST + FASTEST / HASTE }
}

/// How long she rises to get this many points up.
pub fn rise_sec(points: f32) -> f32 {
    (2.0 * points.max(0.0) / GRAVITY_DIP).sqrt()
}

impl PetStateMachine {
    /// On her feet on the floor and free to play.
    pub fn is_ready(&self) -> bool {
        self.surface == Surface::Taskbar && !self.paused && !self.dragging && self.behavior == ForcedBehavior::Auto && self.sport.is_none() && self.stunt.is_none()
            && matches!(self.mode, PetMode::Idle | PetMode::Walk | PetMode::Wave | PetMode::Cheer | PetMode::React | PetMode::Stretch)
    }

    pub fn is_seated(&self) -> bool {
        self.surface == Surface::Window && !self.airborne()
    }

    pub fn is_sporting(&self) -> bool {
        self.sport.is_some()
    }

    /// Stops what she does by herself, to stand here.
    pub fn stand_still(&mut self) {
        self.notify_user_activity();
        if self.sport.is_none() && self.mode != PetMode::Idle && self.is_ready() {
            self.enter_mode(PetMode::Idle, 2.5);
        }
    }

    /// Quick feet, until her middle is at `x`.
    pub fn dash(&mut self, x: f32) {
        let to = (x - self.avatar_w() * 0.5).clamp(self.min_x(), self.max_x());
        if let Some(Sport::Dash { to: goal, .. }) = &mut self.sport {
            *goal = to;
        } else if self.is_ready() && (to - self.x).abs() > 6.0 * self.scale as f32 {
            self.enter_mode(PetMode::Walk, 99_999.0);
            self.sport = Some(Sport::Dash { to, v: 0.0, t: 0.0 });
        }
    }

    /// Up by so many pixels, and across by so many until she is up there.
    pub fn leap(&mut self, rise: f32, across: f32) {
        let dash = matches!(self.sport, Some(Sport::Dash { .. }));
        if !dash && !self.is_ready() {
            return;
        }
        let scale = self.scale as f32;
        let sec = rise_sec(rise / scale).max(0.05);
        self.enter_mode(PetMode::Fall, 99_999.0);
        self.expression = "happy";
        self.sport = Some(Sport::Leap { t: 0.0, up: sec * GRAVITY_DIP * scale, across: across / sec });
    }

    /// These clips, one after the other, where she stands.
    pub fn act_out(&mut self, clips: &[&'static str], mirror: bool) {
        if !self.is_ready() && !matches!(self.sport, Some(Sport::Dash { .. })) {
            return;
        }
        // As from a fall: it keeps what lies on the floor over it.
        self.enter_mode(PetMode::Land, 99_999.0);
        self.stunt = Some(clips.iter().fold(Stunt::new(mirror), |s, clip| s.then(self.moves, clip)));
    }

    /// Down from her window, to play on the floor.
    pub fn come_down(&mut self) {
        if self.is_seated() && self.state_elapsed > BREATH_SEC {
            self.begin_fall(super::Cause::Hop);
        }
    }

    pub(super) fn step_sport(&mut self, dt: f32) {
        let Some(mut now) = self.sport else { return };
        let (scale, hips) = (self.scale as f32, self.hips_px());
        match &mut now {
            Sport::Dash { to, v, t } => {
                let left = *to - self.x;
                let haste = HASTE * scale;
                let wanted = (2.0 * haste * left.abs()).sqrt().min(FASTEST * scale) * left.signum();
                *v += (wanted - *v).clamp(-haste * dt, haste * dt);
                let step = if (*v * dt).abs() > left.abs() { left } else { *v * dt };
                self.x = (self.x + step).clamp(self.min_x(), self.max_x());
                self.facing = if *v < 0.0 { -1 } else { 1 };
                let (seconds, reach) = self.moves.get("walk_run").map_or((0.6, 1.4), |m| (m.seconds, m.reach().max(0.1)));
                *t += (step.abs() / (reach * hips) * seconds).max(dt * 0.35);
                if (*to - self.x).abs() < 1.0 {
                    return self.enter_mode(PetMode::Idle, 2.5);
                }
            }
            Sport::Leap { t, up, across } => {
                let before = (*t - BEND_SEC).max(0.0);
                *t += dt;
                let air = (*t - BEND_SEC).max(0.0);
                let high = |s: f32| *up * s - 0.5 * GRAVITY_DIP * scale * s * s;
                self.y = (self.taskbar_y() - high(air)).min(self.taskbar_y());
                self.x = (self.x + *across * (air - before)).clamp(self.min_x(), self.max_x());
                if air > 0.0 && high(air) <= 0.0 {
                    self.y = self.taskbar_y();
                    let lead = self.moves.get("land_soft").map_or(0.0, |m| m.lead);
                    self.enter_mode(PetMode::Land, 99_999.0);
                    now = Sport::Land { t: lead };
                }
            }
            Sport::Land { t } => {
                *t += dt;
                if *t > LAND_SEC {
                    return self.enter_mode(PetMode::Idle, 2.5);
                }
            }
        }
        self.sport = Some(now);
    }

    pub(super) fn sport_cue(&self) -> Option<Cue> {
        let (name, t, mirror) = match self.sport? {
            Sport::Dash { t, .. } => ("walk_run", t, self.facing < 0),
            Sport::Leap { t, .. } if t < BEND_SEC => ("climb_gather", 0.38 + 0.35 * t / BEND_SEC, false),
            Sport::Leap { t, up, .. } => {
                let whole = 2.0 * up / (GRAVITY_DIP * self.scale as f32);
                ("climb_hop", 0.433 * ((t - BEND_SEC) / whole.max(0.1)).clamp(0.0, 1.0), false)
            }
            Sport::Land { t } => ("land_soft", t, false),
        };
        self.moves.get_key_value(name).map(|(clip, _)| Cue { clip, t, mirror, whole: false })
    }
}
