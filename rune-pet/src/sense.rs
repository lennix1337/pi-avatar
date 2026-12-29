//! What he is doing on his desktop, so that she lives there without being in his way. It knows that a key went down, never
//! which one; where the pointer and the caret are; whether something fills the screen or listens to his microphone.

use std::collections::VecDeque;

use crate::pet_state::Rect;

/// One look at the desktop.
#[derive(Clone, Copy, Debug, Default)]
pub struct Look {
    pub cursor: (i32, i32),
    /// Changes with every key, click, wheel or movement.
    pub input: u32,
    pub pressed: bool,
    /// The window he works in.
    pub front: Option<Rect>,
    pub caret: Option<Rect>,
    /// It fills the monitor: a film, a game, a presentation.
    pub full: bool,
}

/// Where she is, in desktop pixels.
#[derive(Clone, Copy, Debug, Default)]
pub struct Her {
    pub body: Rect,
    pub head: (f32, f32),
    pub scale: f32,
    /// She can be asked to move: not in his hand, not in the air.
    pub free: bool,
    /// What is under his pointer is hers too: the ball they play with.
    pub toy: bool,
}

/// What it asks of her now.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Manners {
    /// Seen through and clicked through: he wants what is behind her.
    pub glass: bool,
    /// She is over what he types or reaches for.
    pub in_the_way: bool,
    /// He is at work: nothing that catches the eye.
    pub calm: bool,
    pub hide: bool,
    /// He came after her: it is her he wants.
    pub wanted: bool,
}

/// What her brain hears about, once each time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Notice {
    Back { minutes: u32 },
    LongWork { minutes: u32 },
}

const TYPING_SEC: f64 = 1.6;
/// He used the desktop, not her, this short ago.
const BUSY_SEC: f64 = 25.0;
/// The pointer rests on her for this long when he wants what is behind.
const REACH_SEC: f64 = 0.22;
const GLASS_SEC: f64 = 1.4;
/// Coming back to her this soon after she made room is looking for her.
const CHASE_SEC: f64 = 5.0;
const WANTED_SEC: f64 = 20.0;
const CALM_SEC: f64 = 45.0;
const AWAY_MIN: f64 = 15.0;
const REST_MIN: f64 = 5.0;
const LONG_MIN: f64 = 100.0;
/// Places of the pointer kept for where not to stand: one every quarter of a second.
const TRAIL: usize = 160;

#[derive(Default)]
pub struct Sense {
    last: Option<Look>,
    keys: VecDeque<f64>,
    click: Option<(i32, i32)>,
    used_at: Option<f64>,
    /// Pointer and clicks with how much each counts.
    trail: VecDeque<(i32, i32, f32)>,
    trail_at: f64,
    over_since: Option<f64>,
    glass_until: f64,
    moved_at: Option<f64>,
    wanted_until: f64,
    active_at: Option<f64>,
    work_since: Option<f64>,
    told_long: f64,
    notices: Vec<Notice>,
}

fn inside(r: Rect, p: (i32, i32), pad: i32) -> bool {
    p.0 >= r.x - pad && p.0 <= r.right() + pad && p.1 >= r.y - pad && p.1 <= r.bottom() + pad
}

fn meet(a: Rect, b: Rect) -> bool {
    a.x < b.right() && b.x < a.right() && a.y < b.bottom() && b.y < a.bottom()
}

impl Sense {
    pub fn look(&mut self, now: f64, look: Look, her: Her) -> Manners {
        let before = self.last.replace(look).unwrap_or(look);
        let moved = look.cursor != before.cursor;
        let input = look.input != before.input;
        if input || moved {
            self.lives(now);
        }
        // Something was used and it was neither the pointer nor its button: a key.
        if input && !moved && !look.pressed && !before.pressed {
            self.keys.push_back(now);
            self.used_at = Some(now);
        }
        while self.keys.front().is_some_and(|t| now - t > 6.0) {
            self.keys.pop_front();
        }
        let on_her = her.toy || inside(her.body, look.cursor, 0);
        if look.pressed && !before.pressed && !on_her {
            self.click = Some(look.cursor);
            self.used_at = Some(now);
            self.leave(look.cursor, 8.0);
        }
        if now - self.trail_at >= 0.25 {
            self.trail_at = now;
            if moved && !on_her {
                self.leave(look.cursor, 1.0);
            }
        }

        let typing = self.typing(now);
        let busy = self.used_at.is_some_and(|t| now - t < BUSY_SEC);
        let speed = (f64::from(look.cursor.0 - before.cursor.0).hypot(f64::from(look.cursor.1 - before.cursor.1))) as f32;
        let (dx, dy) = (look.cursor.0 as f32 - her.head.0, look.cursor.1 as f32 - her.head.1);
        let on_head = dx.hypot(dy) < 34.0 * her.scale;
        // He works in the window behind her, so what is under his pointer is most likely what he is after.
        let behind = look.front.is_some_and(|w| inside(w, look.cursor, 0));
        if on_her && self.moved_at.is_some_and(|t| now - t < CHASE_SEC) && now > self.glass_until {
            self.wanted_until = now + WANTED_SEC;
        }
        let wanted = now < self.wanted_until;
        if on_her && busy && behind && !on_head && !wanted && her.free {
            // Crossing her on the way to somewhere else is nothing; slowing down is.
            if speed < 14.0 * her.scale {
                self.over_since.get_or_insert(now);
            }
        } else {
            self.over_since = None;
        }
        let reaches = self.over_since.is_some_and(|t| now - t > REACH_SEC);
        if reaches {
            self.glass_until = now + GLASS_SEC;
        }
        let glass = now < self.glass_until && !wanted;
        let covers = typing && self.field(look, her.scale).is_some_and(|f| meet(f, her.body));
        Manners {
            glass: glass || (covers && !wanted),
            in_the_way: her.free && !wanted && (glass || covers),
            calm: typing || self.keys_since(now, CALM_SEC),
            hide: look.full,
            wanted,
        }
    }

    fn keys_since(&self, now: f64, seconds: f64) -> bool {
        self.keys.back().is_some_and(|t| now - t < seconds)
    }

    fn typing(&self, now: f64) -> bool {
        self.keys_since(now, TYPING_SEC) && self.keys.iter().filter(|t| now - **t < 3.0).count() >= 3
    }

    pub fn is_typing(&self, now: f64) -> bool {
        self.typing(now)
    }

    /// Where his words go: the caret, or else where he last clicked in this window.
    fn field(&self, look: Look, scale: f32) -> Option<Rect> {
        let window = look.front?;
        let (at, tall) = match look.caret {
            Some(c) => ((c.x, c.y + c.height / 2), c.height.max(1)),
            None => (self.click.filter(|c| inside(window, *c, 0))?, 1),
        };
        let (w, h) = ((300.0 * scale) as i32, (46.0 * scale) as i32 + tall / 2);
        Some(Rect { x: at.0 - w, y: at.1 - h, width: 2 * w, height: 2 * h })
    }

    /// With her body there he would not see what he types.
    pub fn covers(&self, body: Rect, scale: f32) -> bool {
        self.last.and_then(|look| self.field(look, scale)).is_some_and(|field| meet(field, body))
    }

    fn leave(&mut self, at: (i32, i32), weight: f32) {
        if self.trail.len() == TRAIL {
            self.trail.pop_front();
        }
        self.trail.push_back((at.0, at.1, weight));
    }

    /// The best place for her to stand: `at(x)` is where her body would be. None when it is no better than here.
    pub fn room(&self, here: f32, from: f32, to: f32, scale: f32, at: impl Fn(f32) -> Rect) -> Option<f32> {
        let look = self.last?;
        let field = self.field(look, scale);
        let cost = |x: f32| {
            let body = at(x);
            let trail: f32 = self.trail.iter().filter(|p| inside(body, (p.0, p.1), (24.0 * scale) as i32)).map(|p| p.2).sum();
            let near = if inside(body, look.cursor, (60.0 * scale) as i32) { 60.0 } else { 0.0 };
            trail + near + if field.is_some_and(|f| meet(f, body)) { 200.0 } else { 0.0 } + (x - here).abs() / scale * 0.012
        };
        let step = 36.0 * scale;
        let best = (0..=((to - from) / step) as usize).map(|i| from + i as f32 * step).min_by(|a, b| cost(*a).total_cmp(&cost(*b)))?;
        (cost(best) + 8.0 < cost(here)).then_some(best)
    }


    pub fn made_room(&mut self, now: f64) {
        self.moved_at = Some(now);
        self.over_since = None;
    }

    /// He is here: how long he was away, how long he has been at it.
    fn lives(&mut self, now: f64) {
        let gone = self.active_at.map_or(0.0, |t| now - t) / 60.0;
        self.active_at = Some(now);
        if gone >= AWAY_MIN {
            self.notices.push(Notice::Back { minutes: gone as u32 });
        }
        if gone >= REST_MIN || self.work_since.is_none() {
            (self.work_since, self.told_long) = (Some(now), now);
        }
        if (now - self.told_long) / 60.0 >= LONG_MIN {
            self.told_long = now;
            self.notices.push(Notice::LongWork { minutes: ((now - self.work_since.unwrap_or(now)) / 60.0) as u32 });
        }
    }

    pub fn notices(&mut self) -> Vec<Notice> {
        std::mem::take(&mut self.notices)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HER: Her = Her { body: Rect { x: 500, y: 800, width: 100, height: 200 }, head: (550.0, 830.0), scale: 1.0, free: true, toy: false };
    const FRONT: Option<Rect> = Some(Rect { x: 0, y: 0, width: 1920, height: 1000 });

    /// He clicks a field, then types `keys` letters, ten a second.
    fn types(s: &mut Sense, field: (i32, i32), keys: u32) -> Manners {
        let look = Look { cursor: field, input: 1, front: FRONT, ..Look::default() };
        s.look(0.0, look, HER);
        s.look(0.05, Look { pressed: true, input: 2, ..look }, HER);
        s.look(0.1, Look { input: 3, ..look }, HER);
        (0..keys).fold(Manners::default(), |_, i| s.look(0.2 + f64::from(i) * 0.1, Look { input: 4 + i, ..look }, HER))
    }

    #[test]
    fn she_makes_room_for_what_he_types_and_only_for_that() {
        let mut s = Sense::default();
        assert!(types(&mut s, (300, 900), 8).in_the_way, "the field goes behind her");
        let to = s.room(500.0, 0.0, 1800.0, 1.0, |x| Rect { x: x as i32, ..HER.body }).expect("there is room elsewhere");
        assert!(to >= 600.0, "{to}");
        let far = types(&mut Sense::default(), (300, 200), 8);
        assert!(!far.in_the_way && far.calm);
    }

    #[test]
    fn a_pointer_that_stops_on_her_goes_through_while_he_works_and_a_chase_is_for_her() {
        let mut s = Sense::default();
        types(&mut s, (300, 200), 8);
        let over = Look { cursor: (550, 950), input: 50, front: FRONT, ..Look::default() };
        let m = (0..20).fold(Manners::default(), |_, i| s.look(2.0 + f64::from(i) * 0.02, over, HER));
        assert!(m.glass && m.in_the_way);
        s.made_room(2.5);
        let moved = Her { body: Rect { x: 900, ..HER.body }, head: (950.0, 830.0), ..HER };
        s.look(4.5, Look { cursor: (700, 950), ..over }, moved);
        let m = s.look(4.6, Look { cursor: (950, 950), ..over }, moved);
        assert!(m.wanted && !m.glass, "he came after her");
        // At rest he may touch her at once.
        let m = (0..60).fold(Manners::default(), |_, i| s.look(90.0 + f64::from(i) * 0.02, over, HER));
        assert!(!m.glass);
    }
}
