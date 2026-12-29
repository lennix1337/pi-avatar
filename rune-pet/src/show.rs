//! `show` of `companion/PROTOCOL.md`: she goes to something on his screen and shows it, once, and goes on with her life.
//! Nothing is clicked, and she stands where she covers neither the thing nor what he types.

use std::sync::Arc;

use glam::Vec3;

use crate::free::Move;
use crate::pet_state::{Rect, Way};
use crate::target::{Hunt, Sight, Target};
use crate::{PetAppState, companion, protocol};

/// To find it, and to get there.
const FIND_SEC: f32 = 8.0;
const GO_SEC: f32 = 25.0;
/// She sets off again this many times when she stopped in a bad place.
const TRIES: u32 = 4;
/// The answer leaves when her hand is there.
const THERE_SEC: f32 = 0.6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Point,
    Touch,
    Peek,
    Look,
}

impl How {
    pub fn read(name: &str) -> Option<Self> {
        Some(match name {
            "point" => Self::Point,
            "touch" => Self::Touch,
            "peek" => Self::Peek,
            "look" => Self::Look,
            _ => return None,
        })
    }

    /// What she does there, before she is turned to it. `side` is the hand on the side of the thing.
    fn act(self, side: usize) -> Arc<Move> {
        // The other hand rests on her waist; to peek, the near one is on the edge she looks over.
        let waist = r#"{"frame":"hips","wrist":[0.17,0.085,0.03],"points":[-0.35,-0.55,0.75],"palm":[-0.9,-0.1,-0.3],"pole":[1,0.1,-0.35]}"#;
        let edge = r#"{"frame":"chest","wrist":[0.17,-0.02,0.24],"points":[-0.2,0.35,0.9],"palm":[0,-1,0.3],"pole":[0.9,-0.8,-0.2],"fingers":{"Index":[30,42,24],"Middle":[32,44,26],"Ring":[34,46,28],"Little":[36,48,28],"Thumb":[10,10,8],"spread":3}}"#;
        let (near, far) = if side == 0 { ("left", "right") } else { ("right", "left") };
        let keys = match self {
            Self::Point => format!(r#"{{"at":0.55,"torso":[3,0,0],"{far}":{waist}}}"#),
            Self::Touch => r#"{"at":0.6,"torso":[5,0,0],"hips":[0,-1,0]}"#.to_string(),
            Self::Peek => format!(r#"{{"at":0.6,"torso":[20,0,0],"look":[-12,0,0],"hips":[0,-13,-4],"{near}":{edge},"{far}":{edge}}},{{"at":1.5,"torso":[13,0,0],"look":[-6,0,0],"hips":[0,-7,-2]}},{{"at":2.1,"torso":[20,0,0],"look":[-12,0,0],"hips":[0,-13,-4]}}"#),
            Self::Look => r#"{"at":0.6,"torso":[7,0,0],"look":[0,0,5],"hips":[0,-1,0]}"#.to_string(),
        };
        let all = serde_json::from_str(&format!(r#"{{"seconds":3.6,"in":0.45,"out":0.55,"keys":[{keys}]}}"#)).expect("her own words");
        let hand = matches!(self, Self::Point | Self::Touch).then_some(side);
        Arc::new(Move::read(&all).expect("her own movement").shows(hand, self == Self::Touch))
    }
}

#[derive(Clone, Copy)]
enum Stage {
    Find,
    /// On her way, for the so many-th time.
    Go(u32),
    There { answered: bool },
}

pub struct Show {
    id: u64,
    how: How,
    hunt: Hunt,
    stage: Stage,
    /// Seconds in this stage.
    t: f32,
}

impl PetAppState {
    pub fn show(&mut self, id: u64, to: Target, how: How) {
        self.end_show("outro pedido");
        self.show = Some(Show { id, how, hunt: Hunt::new(to), stage: Stage::Find, t: 0.0 });
    }

    /// It ends here, whatever she was at, and she goes on from there.
    pub fn end_show(&mut self, why: &str) {
        let Some(show) = self.show.take() else { return };
        if !matches!(show.stage, Stage::There { answered: true }) {
            companion::send(protocol::did_not_line(show.id, why));
        }
        if matches!(show.stage, Stage::There { .. }) {
            self.blender.free.end();
        }
    }

    /// The middle of a place of the desktop, in the world of her body.
    fn in_her_world(&self, at: Rect) -> Vec3 {
        let v = &self.view;
        let (x, y) = (at.x as f32 + at.width as f32 * 0.5, at.y as f32 + at.height as f32 * 0.5);
        Vec3::new((x - v.canvas.x as f32 - v.stand.0) / v.k, v.lens.floor + (v.canvas.y as f32 + v.stand.1 - y) / v.k, 0.0)
    }

    /// Its middle, or to touch it the side she is on.
    fn shown(&self, thing: Rect, how: How) -> Vec3 {
        if how != How::Touch {
            return self.in_her_world(thing);
        }
        let inside = (thing.width / 2).min((6.0 * self.scale) as i32);
        let x = (self.pet.anchor().0 as i32).clamp(thing.x + inside, (thing.right() - inside).max(thing.x + inside));
        self.in_her_world(Rect { x, width: 0, ..thing })
    }

    /// A movement of her brain's own making; when it points at something, that is looked for meanwhile.
    pub fn play(&mut self, way: Arc<Move>) {
        self.end_show("outro movimento");
        self.aim = way.aim.as_ref().and_then(|a| a.to.clone()).map(Hunt::new);
        self.blender.play(way);
    }

    /// Keeps the hand of the movement in scene on what it points at.
    pub fn step_aim(&mut self, dt: f32) {
        if self.show.is_some() || self.aim.is_none() {
            return;
        }
        if !self.blender.free.is_playing() {
            self.aim = None;
            return;
        }
        let bounds = self.screen.bounds;
        let at = match self.aim.as_mut().map(|hunt| hunt.look(bounds)) {
            Some(Sight::At(rect)) => Some(self.in_her_world(rect)),
            _ => None,
        };
        self.blender.free.aim_at(at, dt);
    }

    pub fn step_show(&mut self, dt: f32) {
        let bounds = self.screen.bounds;
        let Some(show) = &mut self.show else { return };
        show.t += dt;
        let (id, how, stage, t, sight) = (show.id, show.how, show.stage, show.t, show.hunt.look(bounds));
        if self.drag_active || self.pet.snapshot().dragging || self.elsewhere || self.stream.away || self.pet.is_paused() || self.manners.in_the_way {
            return self.end_show("interrompida");
        }
        let thing = match sight {
            Sight::At(rect) => rect,
            Sight::Looking if t < FIND_SEC => return,
            _ => return self.end_show("não achei"),
        };
        let next = match stage {
            Stage::Find => Stage::Go(0),
            Stage::Go(tries) => match self.go_to(thing, how, tries, t) {
                Way::Going(more) => Stage::Go(tries + u32::from(more)),
                Way::Nowhere => return self.end_show("não consegui chegar perto"),
                Way::There => {
                    let at = self.shown(thing, how);
                    self.blender.play(how.act(usize::from(at.x < 0.0)));
                    self.blender.free.aim_at(Some(at), dt);
                    Stage::There { answered: false }
                }
            },
            Stage::There { answered } => {
                if !answered && t >= THERE_SEC {
                    companion::send(protocol::did_line(id, true));
                }
                if !self.blender.free.is_playing() {
                    // Something else took its place, or it is over.
                    return if t < THERE_SEC { self.end_show("interrompida") } else { self.show = None };
                }
                let at = self.shown(thing, how);
                self.blender.free.aim_at(Some(at), dt);
                Stage::There { answered: t >= THERE_SEC }
            }
        };
        if let Some(show) = &mut self.show {
            let on = matches!((show.stage, next), (Stage::Go(_), Stage::Go(_)) | (Stage::There { .. }, Stage::There { .. }));
            (show.stage, show.t) = (next, if on { show.t } else { 0.0 });
        }
    }

    fn go_to(&mut self, thing: Rect, how: How, tries: u32, t: f32) -> Way {
        if self.is_big() || self.is_switching() {
            // Large, she shows it from where he put her.
            return if self.is_switching() { Way::Going(false) } else { Way::There };
        }
        if self.pet.is_stepping_aside() || !self.pet.can_move() {
            return if t < GO_SEC { Way::Going(false) } else { Way::Nowhere };
        }
        let (sense, scale) = (&self.sense, self.scale as f32);
        self.pet.approach(thing, how == How::Touch, |body| !sense.covers(body, scale), tries < TRIES)
    }
}
