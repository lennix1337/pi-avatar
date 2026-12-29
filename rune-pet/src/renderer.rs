//! Rune `Compositor<PetAppState>` GPU 3D VRM renderer using Rune's own `wgpu::Device` and `Queue`.
//! Features:
//! - 2x supersampling + 4x MSAA on 100%-150% DPI screens (zero pixelation), downsampled with a 4-tap filter
//! - Linear-light sRGB mipmaps + 8x anisotropic filtering for crisp HD textures
//! - Rune SDF + Parley UI overlay composited cleanly over the 3D VRM (`LoadOp::Load`) for speech bubbles & sparkles
//! - Live pose-aware `AvatarHitMask` publication for per-avatar click-through (zero GPU readback)

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Instant;

use bytemuck::{Pod, Zeroable};
use glam::{Mat4, Vec3};
use rune::compose::{Compositor, DeviceKey, Frame};
use wgpu::util::DeviceExt;

use crate::PetAppState;
use crate::conversation::FEATURES;
use crate::hit_mask::AvatarHitMask;
use crate::pacing::{FpsSummary, FpsTracker};
use crate::pet_state::{PET_WINDOW_HEIGHT, PET_WINDOW_WIDTH};
use crate::poses::FACE_HAS_FEATURES;
use crate::props::{PropVertex, Shapes};
use crate::stream::Lens;
use crate::vrm::{PackedTexture, MAX_SKIN_JOINTS, RigFrame, VrmModel, VrmVertex};

const MSAA_SAMPLES: u32 = 4;

pub const CAMERA_FOV_DEG: f32 = 32.0;
pub const CAMERA_Y: f32 = 1.02;
pub const CAMERA_Z: f32 = 3.85;

pub fn pet_camera_view_proj(aspect: f32) -> Mat4 {
    let proj = Mat4::perspective_rh(CAMERA_FOV_DEG.to_radians(), aspect, 0.1, 30.0);
    let view = Mat4::look_at_rh(
        Vec3::new(0.0, CAMERA_Y, CAMERA_Z),
        Vec3::new(0.0, CAMERA_Y, 0.0),
        Vec3::Y,
    );
    proj * view
}

pub fn window_view_proj() -> Mat4 {
    pet_camera_view_proj(PET_WINDOW_WIDTH / PET_WINDOW_HEIGHT)
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct FrameUniforms {
    view_proj: [[f32; 4]; 4],
    srgb_encode: u32,
    /// For her ice: where she stands on the desktop, in metres, and the time.
    ice: [f32; 3],
    /// While she changes her clothes: how high the frost is, 1 when there is one, and the time.
    frost: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct MaterialUniforms {
    base_color: [f32; 4],
    shade_color: [f32; 4],
    emissive: [f32; 4],
    shading_toony: f32,
    shading_shift: f32,
    has_emissive_tex: u32,
    alpha_cutoff: f32,
}

pub struct RenderMetrics {
    pub started_at: Instant,
    pub total_frames: u64,
    pub tracker: FpsTracker,
    pub frames: Vec<String>,
}

impl RenderMetrics {
    pub fn new(warmup_sec: f64) -> Self {
        Self {
            started_at: Instant::now(),
            total_frames: 0,
            tracker: FpsTracker::new(warmup_sec),
            frames: Vec::new(),
        }
    }

    pub fn record(&mut self) {
        self.total_frames += 1;
        let t = self.started_at.elapsed().as_secs_f64();
        self.tracker.record_frame(t);
    }

    pub fn summary(&self) -> FpsSummary {
        self.tracker.summary()
    }
}

struct GpuPrimitive {
    vertex_buffer: wgpu::Buffer,
    index_buffer: wgpu::Buffer,
    index_count: u32,
    material_index: usize,
    has_morphs: bool,
}

struct GpuMesh {
    node_index: usize,
    skin_index: usize,
    primitives: Vec<GpuPrimitive>,
}

struct SupersampleBlit {
    pipeline: wgpu::RenderPipeline,
    bgl: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    /// Used fraction of the source, and how present she is.
    uniform: wgpu::Buffer,
}

struct Targets {
    out_size: (u32, u32),
    supersampled: bool,
    msaa_view: wgpu::TextureView,
    depth_view: wgpu::TextureView,
    resolve_view: wgpu::TextureView,
    blit_bg: wgpu::BindGroup,
}

/// Where the frost is drawn before she is: as wide as the edge she sits on, and low.
struct Strip {
    size: (u32, u32),
    msaa_view: wgpu::TextureView,
    resolve_view: wgpu::TextureView,
    frame: wgpu::Buffer,
    frame_bg: wgpu::BindGroup,
    window: wgpu::Buffer,
    blit_bg: wgpu::BindGroup,
}

struct GpuState {
    device_key: DeviceKey,
    format: wgpu::TextureFormat,
    pipeline: wgpu::RenderPipeline,
    blend_pipeline: wgpu::RenderPipeline,
    prop_pipelines: [wgpu::RenderPipeline; 2],
    frost_pipeline: wgpu::RenderPipeline,
    prop_vertices: wgpu::Buffer,
    /// Only while there is frost.
    strip: Option<Strip>,
    far_pipeline: wgpu::RenderPipeline,
    /// The camera for the whole canvas, for what flies about it.
    far_frame: wgpu::Buffer,
    far_bg: wgpu::BindGroup,
    blit: SupersampleBlit,
    targets: Targets,
    frame_uniform_buf: wgpu::Buffer,
    layouts: [wgpu::BindGroupLayout; 2],
    body: Dressed,
    /// What she is taking off, while the frost climbs.
    before: Option<Before>,
}

/// One model on the GPU.
struct Dressed {
    skin_buffers: Vec<wgpu::Buffer>,
    skin_bind_groups: Vec<wgpu::BindGroup>,
    material_bind_groups: Vec<wgpu::BindGroup>,
    meshes: Vec<GpuMesh>,
    /// The pictures her clothes share, by their place in the file of her body.
    shared: HashMap<usize, wgpu::TextureView>,
}

struct Before {
    model: VrmModel,
    body: Dressed,
    frame: RigFrame,
    morph_sig: [u32; MORPH_NAMES.len()],
}

/// Clothes that she does not have on yet.
struct Folded {
    name: String,
    path: PathBuf,
    model: VrmModel,
    body: Dressed,
}

pub struct VrmCompositor {
    vrm_path: PathBuf,
    model: VrmModel,
    gpu: Option<GpuState>,
    /// The outfit that is drawn, by its name.
    wears: Option<String>,
    /// The next one: on its way to the GPU, on a thread of its own, and ready to go on.
    coming: Arc<Mutex<Option<Folded>>>,
    folded: Option<Folded>,
    rig_frame: RigFrame,
    skin_raw_scratch: Vec<[[f32; 4]; 4]>,
    morph_scratch: Vec<VrmVertex>,
    shapes: Shapes,
    prop_scratch: Vec<PropVertex>,
    last_morph_sig: [u32; MORPH_NAMES.len()],
    wants_draw: bool,
    last_frame: Instant,
    metrics: Arc<Mutex<RenderMetrics>>,
    hit_mask: Arc<Mutex<AvatarHitMask>>,
}

/// A character ready to take the place of the current one.
pub struct NextModel {
    pub path: PathBuf,
    pub model: Box<VrmModel>,
}

impl VrmCompositor {
    pub fn new(
        vrm_path: PathBuf,
        model: VrmModel,
        shapes: Shapes,
        metrics: Arc<Mutex<RenderMetrics>>,
        hit_mask: Arc<Mutex<AvatarHitMask>>,
    ) -> Self {
        FACE_HAS_FEATURES.store(model.has_features(), Ordering::Relaxed);
        Self {
            shapes,
            prop_scratch: Vec::new(),
            vrm_path,
            model,
            gpu: None,
            wears: None,
            coming: Arc::default(),
            folded: None,
            rig_frame: RigFrame::default(),
            skin_raw_scratch: vec![Mat4::IDENTITY.to_cols_array_2d(); MAX_SKIN_JOINTS],
            morph_scratch: Vec::new(),
            last_morph_sig: [u32::MAX; MORPH_NAMES.len()],
            wants_draw: true,
            last_frame: Instant::now(),
            metrics,
            hit_mask,
        }
    }

    /// New clothes go to the GPU while she is drawn as she is; when she turns, both are there until the frost has passed.
    fn change_clothes(&mut self, f: &mut Frame<'_, PetAppState>) {
        let Some(gpu) = &mut self.gpu else { return };
        let wardrobe = &mut f.rt.state.wardrobe;
        let worn = self.wears.get_or_insert_with(|| {
            wardrobe.there = Arc::new(gpu.body.shared.keys().copied().collect());
            crate::wardrobe::name_of(&self.vrm_path)
        });
        if let Some((name, next)) = wardrobe.take() {
            let (device, queue, layouts, frame, there) = (f.device.clone(), f.queue.clone(), gpu.layouts.clone(), gpu.frame_uniform_buf.clone(), gpu.body.shared.clone());
            // Of its own, so that what arrives for a GPU that is gone goes nowhere.
            self.coming = Arc::default();
            let (coming, NextModel { path, mut model }) = (self.coming.clone(), next);
            let send = move || {
                let body = dress(&device, &queue, &layouts, &frame, &mut model, &there);
                *coming.lock().unwrap_or_else(|e| e.into_inner()) = Some(Folded { name, path, model: *model, body });
            };
            if rune::is_headless() {
                send();
            } else {
                let _ = std::thread::Builder::new().name("clothes".into()).spawn(send);
            }
        }
        if let Some(there) = self.coming.lock().unwrap_or_else(|e| e.into_inner()).take() {
            self.folded = Some(there);
            wardrobe.arrived();
        }
        self.folded.take_if(|f| !wardrobe.expects(&f.name));
        let frost = wardrobe.frost().is_some();
        if wardrobe.on() != worn.as_str()
            && let Some(Folded { name, path, model, body }) = self.folded.take_if(|f| f.name == wardrobe.on())
        {
            (*worn, self.vrm_path) = (name, path);
            let (model, body) = (std::mem::replace(&mut self.model, model), std::mem::replace(&mut gpu.body, body));
            let frame = std::mem::take(&mut self.rig_frame);
            let morph_sig = std::mem::replace(&mut self.last_morph_sig, [u32::MAX; MORPH_NAMES.len()]);
            wardrobe.there = Arc::new(gpu.body.shared.keys().copied().collect());
            // The new cloth hangs before it is seen; her hair goes on swinging.
            let pose = f.rt.state.evaluate_frame_pose();
            self.model.evaluate_live_frame(&pose, 0.0, Vec3::ZERO, &mut self.rig_frame);
            self.model.keep_swinging(&mut self.rig_frame, &model, &frame);
            gpu.before = Some(Before { model, body, frame, morph_sig });
        }
        if !frost {
            gpu.before = None;
        }
    }

    fn ensure_gpu(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        key: DeviceKey,
        format: wgpu::TextureFormat,
        size: (u32, u32),
        exact: bool,
    ) {
        if let Some(gpu) = &mut self.gpu
            && gpu.device_key == key
            && gpu.format == format
        {
            // While she grows or shrinks the targets only grow, so they are not remade every frame.
            let (w, h) = gpu.targets.out_size;
            let small = w < size.0 || h < size.1;
            if small || (exact && (w, h) != size) {
                // In strides: what grows a little will grow more.
                let size = if exact { size } else { (w.max(size.0.next_multiple_of(128)), h.max(size.1.next_multiple_of(256))) };
                gpu.targets = create_targets(device, format, size, &gpu.blit);
            }
            return;
        }

        // What was on its way was for the GPU before this one.
        (self.coming, self.folded) = (Arc::default(), None);
        // Reload textures & static geometry from disk only if recovering from a lost GPU device.
        if !self.model.has_textures()
            && let Ok(mut reloaded) = VrmModel::load(&self.vrm_path)
        {
            reloaded.fit_to_window(window_view_proj());
            self.model = reloaded;
        }

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vrm-mtoon-shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("vrm.wgsl").into()),
        });

        let frame_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("vrm-frame-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let mat_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("vrm-mat-bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("vrm-pipeline-layout"),
            bind_group_layouts: &[Some(&frame_bgl), Some(&mat_bgl)],
            immediate_size: 0,
        });

        let vertex_layout = wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<VrmVertex>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &[
                wgpu::VertexAttribute {
                    offset: 0,
                    shader_location: 0,
                    format: wgpu::VertexFormat::Float32x3,
                },
                wgpu::VertexAttribute {
                    offset: 12,
                    shader_location: 1,
                    format: wgpu::VertexFormat::Float32x3,
                },
                wgpu::VertexAttribute {
                    offset: 24,
                    shader_location: 2,
                    format: wgpu::VertexFormat::Float32x2,
                },
                wgpu::VertexAttribute {
                    offset: 32,
                    shader_location: 3,
                    format: wgpu::VertexFormat::Uint32x4,
                },
                wgpu::VertexAttribute {
                    offset: 48,
                    shader_location: 4,
                    format: wgpu::VertexFormat::Float32x4,
                },
            ],
        };

        let make_pipeline = |label, entry, blend: Option<wgpu::BlendState>| device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(label),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[Some(vertex_layout.clone())],
            },
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                strip_index_format: None,
                front_face: wgpu::FrontFace::Ccw,
                cull_mode: None,
                unclipped_depth: false,
                polygon_mode: wgpu::PolygonMode::Fill,
                conservative: false,
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(blend.is_none()),
                depth_compare: Some(wgpu::CompareFunction::LessEqual),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState {
                count: MSAA_SAMPLES,
                mask: !0,
                alpha_to_coverage_enabled: false,
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format,
                    blend,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        let pipeline = make_pipeline("vrm-pipeline", "fs_main", None);
        let blend_pipeline = make_pipeline("vrm-blend-pipeline", "fs_blend", Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING));

        let prop_shader = device.create_shader_module(wgpu::include_wgsl!("props.wgsl"));
        // The last one has no depth: nothing is in front of the frost on its strip.
        // And what flies over the desktop has soft borders of its own: it goes straight on the canvas.
        let [hidden_props, open_props, frost_pipeline, far_pipeline] = [(Some(wgpu::CompareFunction::LessEqual), MSAA_SAMPLES), (Some(wgpu::CompareFunction::Always), MSAA_SAMPLES), (None, MSAA_SAMPLES), (None, 1)].map(|(compare, samples)| device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("prop-pipeline"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &prop_shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<PropVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x4, 2 => Float32],
                })],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: compare.map(|compare| wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(false),
                depth_compare: Some(compare),
                stencil: wgpu::StencilState::default(),
                bias: wgpu::DepthBiasState::default(),
            }),
            multisample: wgpu::MultisampleState { count: samples, mask: !0, alpha_to_coverage_enabled: false },
            fragment: Some(wgpu::FragmentState {
                module: &prop_shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        }));
        let prop_pipelines = [hidden_props, open_props];
        let prop_vertices = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("prop-vertices"),
            size: (MAX_PROP_VERTICES * std::mem::size_of::<PropVertex>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let blit = create_blit_pipeline(device, format);

        let frame_uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("vrm-frame-uniform"),
            contents: bytemuck::bytes_of(&FrameUniforms {
                view_proj: Mat4::IDENTITY.to_cols_array_2d(),
                srgb_encode: 0,
                ice: [0.0; 3],
                frost: [0.0; 4],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });

        let layouts = [frame_bgl, mat_bgl];
        let body = dress(device, queue, &layouts, &frame_uniform_buf, &mut self.model, &HashMap::new());
        let far_frame = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("far-frame"),
            size: std::mem::size_of::<FrameUniforms>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let far_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("far-frame-bg"),
            layout: &layouts[0],
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: far_frame.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: body.skin_buffers[0].as_entire_binding() },
            ],
        });
        let targets = create_targets(device, format, size, &blit);

        self.gpu = Some(GpuState {
            device_key: key,
            format,
            pipeline,
            blend_pipeline,
            prop_pipelines,
            frost_pipeline,
            prop_vertices,
            strip: None,
            far_pipeline,
            far_frame,
            far_bg,
            blit,
            targets,
            frame_uniform_buf,
            layouts,
            body,
            before: None,
        });
        self.last_morph_sig = [u32::MAX; MORPH_NAMES.len()];
    }
}

/// Sends a model to the GPU: its textures one at a time, but for those that are `there`, then its meshes. It can run away from the thread that draws.
fn dress(device: &wgpu::Device, queue: &wgpu::Queue, layouts: &[wgpu::BindGroupLayout; 2], frame_uniform_buf: &wgpu::Buffer, model: &mut VrmModel, there: &HashMap<usize, wgpu::TextureView>) -> Dressed {
    let identity_skin: Vec<[[f32; 4]; 4]> =
        vec![Mat4::IDENTITY.to_cols_array_2d(); MAX_SKIN_JOINTS];
    let mut skin_buffers = Vec::with_capacity(model.skins.len().max(1));
    let mut skin_bind_groups = Vec::with_capacity(model.skins.len().max(1));
    for s_idx in 0..model.skins.len().max(1) {
        let buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(&format!("vrm-skin-{s_idx}")),
            contents: bytemuck::cast_slice(&identity_skin),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(&format!("vrm-skin-bg-{s_idx}")),
            layout: &layouts[0],
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: frame_uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: buf.as_entire_binding(),
                },
            ],
        });
        skin_buffers.push(buf);
        skin_bind_groups.push(bg);
    }

    let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("vrm-sampler"),
        address_mode_u: wgpu::AddressMode::Repeat,
        address_mode_v: wgpu::AddressMode::Repeat,
        address_mode_w: wgpu::AddressMode::Repeat,
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::MipmapFilterMode::Linear,
        anisotropy_clamp: 8,
        ..Default::default()
    });

    // One thing at a time: what carries it over is used again for the next, instead of growing to hold them all.
    let carried = || {
        queue.submit([]);
        let _ = device.poll(wgpu::PollType::wait_indefinitely());
    };
    let fallback_white = upload_texture(device, queue, &PackedTexture::plain([255; 4]));
    let fallback_black = upload_texture(device, queue, &PackedTexture::plain([0, 0, 0, 255]));

    let mut gpu_tex_views: HashMap<usize, wgpu::TextureView> = model.shared.iter().filter_map(|(i, place)| Some((*i, there.get(place)?.clone()))).collect();
    for (tex_idx, tex) in model.take_textures() {
        gpu_tex_views.insert(tex_idx, upload_texture(device, queue, &tex));
        carried();
    }

    let mut material_bind_groups = Vec::with_capacity(model.materials.len());
    for (m_idx, mat) in model.materials.iter().enumerate() {
        let base_view = mat
            .base_color_texture
            .and_then(|id| gpu_tex_views.get(&id))
            .unwrap_or(&fallback_white);
        let emissive_view = mat
            .emissive_texture
            .and_then(|id| gpu_tex_views.get(&id))
            .unwrap_or(&fallback_black);

        let mat_u = MaterialUniforms {
            base_color: mat.base_color_factor,
            shade_color: [
                mat.shade_color_factor[0],
                mat.shade_color_factor[1],
                mat.shade_color_factor[2],
                1.0,
            ],
            emissive: [
                mat.emissive_factor[0],
                mat.emissive_factor[1],
                mat.emissive_factor[2],
                1.0,
            ],
            shading_toony: mat.shading_toony_factor,
            shading_shift: mat.shading_shift_factor,
            has_emissive_tex: u32::from(mat.emissive_texture.is_some()),
            alpha_cutoff: mat.alpha_cutoff,
        };
        let mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some(&format!("vrm-mat-{m_idx}")),
            contents: bytemuck::bytes_of(&mat_u),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some(&format!("vrm-mat-bg-{m_idx}")),
            layout: &layouts[1],
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: mat_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(base_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(emissive_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });
        material_bind_groups.push(bg);
    }

    let mut gpu_meshes = Vec::with_capacity(model.meshes.len());
    for mesh in &mut model.meshes {
        let mut gpu_prims = Vec::with_capacity(mesh.primitives.len());
        for prim in &mut mesh.primitives {
            let has_morphs = !prim.morph_targets.is_empty();
            let vertex_buffer = crate::heap::buffer(device, queue, &format!("vrm-vb-{}", mesh.name), bytemuck::cast_slice(&prim.vertices), wgpu::BufferUsages::VERTEX);
            let index_buffer = crate::heap::buffer(device, queue, &format!("vrm-ib-{}", mesh.name), bytemuck::cast_slice(&prim.indices), wgpu::BufferUsages::INDEX);
            let index_count = prim.indices.len() as u32;
            prim.indices = Vec::new();
            if !has_morphs {
                prim.vertices = Vec::new();
            }
            carried();
            gpu_prims.push(GpuPrimitive {
                vertex_buffer,
                index_buffer,
                index_count,
                material_index: prim.material_index,
                has_morphs,
            });
        }
        gpu_meshes.push(GpuMesh {
            node_index: mesh.node_index,
            skin_index: mesh.skin_index.unwrap_or(0),
            primitives: gpu_prims,
        });
    }
    let shared = model.shared.iter().filter_map(|(i, place)| Some((*place, gpu_tex_views.get(i)?.clone()))).collect();
    Dressed { skin_buffers, skin_bind_groups, material_bind_groups, meshes: gpu_meshes, shared }
}

/// Expressions whose weights reshape the face mesh: emotions, blink and lip-sync visemes.
const MORPH_NAMES: [&str; 13 + FEATURES.len()] = {
    const BASE: [&str; 13] = ["happy", "angry", "sad", "relaxed", "surprised", "blink", "blinkLeft", "blinkRight", "aa", "ih", "ou", "ee", "oh"];
    let mut all = [""; 13 + FEATURES.len()];
    let mut i = 0;
    while i < all.len() {
        all[i] = if i < BASE.len() { BASE[i] } else { FEATURES[i - BASE.len()] };
        i += 1;
    }
    all
};
/// Room for the triangles of what she holds: the busiest clip uses a third of it.
const MAX_PROP_VERTICES: usize = 24_000;

impl Compositor<PetAppState> for VrmCompositor {
    /// Every GPU that runs Direct3D 12 reads these blocks.
    fn features(&self) -> wgpu::Features {
        wgpu::Features::TEXTURE_COMPRESSION_BC
    }

    fn render(&mut self, f: &mut Frame<'_, PetAppState>) {
        let began = Instant::now();
        let key = f.device_key();
        let srgb_encode = u32::from(f.srgb_blend());
        if let Some(next) = f.rt.state.take_model() {
            // The one before goes with its GPU memory.
            self.gpu = None;
            self.model = *next.model;
            FACE_HAS_FEATURES.store(self.model.has_features(), Ordering::Relaxed);
            self.vrm_path = next.path;
            self.rig_frame = RigFrame::default();
            (self.wears, self.folded) = (None, None);
        }
        // The view is in desktop pixels; a headless capture may be drawn at another scale.
        let view = f.rt.state.view();
        let ratio = f.size.1 as f32 / view.canvas.height.max(1) as f32;
        let view = view.scaled(ratio, f.size);
        let (rx, ry, rw, rh) = view.region();
        let reserve = (
            (view.reserve.0 * ratio).ceil().clamp(rw, f.size.0 as f32) as u32,
            (view.reserve.1 * ratio).ceil().clamp(rh, f.size.1 as f32) as u32,
        );
        self.ensure_gpu(f.device, f.queue, key, f.format, reserve, !f.rt.state.is_gliding() && !f.rt.state.ice_moves());

        self.change_clothes(f);

        let pose_eval = f.rt.state.evaluate_frame_pose();
        self.wants_draw = f.rt.state.should_render();

        let aspect = rw / rh;
        let view_proj_mat = view.view_proj();
        let view_proj = view_proj_mat.to_cols_array_2d();

        let dt = self.last_frame.elapsed().as_secs_f32();
        self.last_frame = Instant::now();
        let drift = f.rt.state.take_drift();
        if let Some((at, push)) = f.rt.state.take_puff() {
            self.rig_frame.blow(at, push);
        }
        for (pose, drift) in f.rt.state.take_film() {
            self.model.evaluate_live_frame(&pose, 1.0 / 60.0, drift, &mut self.rig_frame);
            if let Some(before) = self.gpu.as_mut().and_then(|g| g.before.as_mut()) {
                before.model.evaluate_live_frame(&pose, 1.0 / 60.0, drift, &mut before.frame);
            }
        }
        self.model.evaluate_live_frame(&pose_eval, dt, drift, &mut self.rig_frame);
        if let Some(before) = self.gpu.as_mut().and_then(|g| g.before.as_mut()) {
            before.model.evaluate_live_frame(&pose_eval, dt, drift, &mut before.frame);
        }

        // Publish pose-aware silhouette hit mask for per-avatar click-through & gaze head center.
        // Its radii were tuned on the small window, 2.2 m tall.
        let zoom = Lens::small().height * view.k / rh;
        let bubble_rect = f.rt.state.bubble_rect();
        let mask = AvatarHitMask::from_world_bones(&self.rig_frame.hit_bones, view_proj_mat, aspect, zoom, bubble_rect);
        if let Ok(mut guard) = self.hit_mask.lock() {
            *guard = mask;
        }

        // What she holds, in two groups: what her body may hide and what is always in front.
        self.prop_scratch.clear();
        let mut hidden = 0;
        for over in [false, true] {
            for shown in pose_eval.props.iter().filter(|s| s.prop.over == over) {
                if let Some(bone) = self.model.bone_frame(&self.rig_frame, &shown.prop.bone) {
                    self.shapes.draw(shown, bone, &mut self.prop_scratch);
                }
            }
            if !over {
                for (cloud, t, weight) in &pose_eval.clouds {
                    if let Some(bone) = self.model.bone_frame(&self.rig_frame, &cloud.bone) {
                        crate::ice::cloud(cloud, *t, *weight, bone, &mut self.prop_scratch);
                    }
                }
                f.rt.state.draw_ice(|bone| self.model.bone_frame(&self.rig_frame, bone), &mut self.prop_scratch);
                f.rt.state.draw_crew(|bone| self.model.bone_frame(&self.rig_frame, bone), &mut self.prop_scratch);
                f.rt.state.wardrobe.draw(&mut self.prop_scratch);
                hidden = self.prop_scratch.len().min(MAX_PROP_VERTICES);
            }
        }
        let all_props = self.prop_scratch.len().min(MAX_PROP_VERTICES);
        let frost = f.rt.state.draw_frost(&mut self.prop_scratch).and_then(|part| view.pixels(part));
        let frosted = self.prop_scratch.len().min(MAX_PROP_VERTICES);
        if f.rt.state.draws_far() {
            f.rt.state.draw_far(&mut self.prop_scratch);
        }
        self.prop_scratch.truncate(MAX_PROP_VERTICES);
        let all_vertices = self.prop_scratch.len();

        let gpu = self.gpu.as_mut().unwrap();
        match frost {
            None => gpu.strip = None,
            Some((_, _, w, h)) if gpu.strip.as_ref().is_none_or(|s| s.size != (w as u32, h as u32)) => {
                gpu.strip = Some(create_strip(f.device, gpu, (w as u32, h as u32)));
            }
            _ => {}
        }
        if all_vertices > 0 {
            f.write_buffer(&gpu.prop_vertices, 0, bytemuck::cast_slice(&self.prop_scratch));
        }
        let frame_u = FrameUniforms {
            view_proj,
            srgb_encode,
            ice: f.rt.state.ice_grain(),
            frost: match (&gpu.before, f.rt.state.wardrobe.frost()) {
                (Some(_), Some(line)) => [line, 1.0, self.metrics.lock().map_or(0.0, |m| m.started_at.elapsed().as_secs_f32() % 600.0), 0.0],
                _ => [0.0; 4],
            },
        };
        f.write_buffer(&gpu.frame_uniform_buf, 0, bytemuck::bytes_of(&frame_u));

        // Update morphed face vertices only when expression or blink weights actually changed.
        let mut morph_sig = [0u32; MORPH_NAMES.len()];
        for (i, name) in MORPH_NAMES.iter().enumerate() {
            let w = pose_eval.expressions.get(*name).copied().unwrap_or(0.0);
            morph_sig[i] = (w.clamp(0.0, 1.5) * 1000.0).round() as u32;
        }
        let worn = (&self.model, &gpu.body, &self.rig_frame, &mut self.last_morph_sig);
        for (model, body, frame, last) in std::iter::once(worn).chain(gpu.before.as_mut().map(|b| (&b.model, &b.body, &b.frame, &mut b.morph_sig))) {
            for (skin_mats, buf) in frame.skins.iter().zip(&body.skin_buffers) {
                self.skin_raw_scratch.clear();
                self.skin_raw_scratch.extend(skin_mats.iter().map(|m| m.to_cols_array_2d()));
                f.write_buffer(buf, 0, bytemuck::cast_slice(&self.skin_raw_scratch));
            }
            if morph_sig == *last {
                continue;
            }
            *last = morph_sig;
            let weights: HashMap<&str, f32> = MORPH_NAMES.iter().filter_map(|name| Some((*name, *pose_eval.expressions.get(*name)?))).filter(|w| w.1 > 1e-4).collect();
            for (gpu_mesh, model_mesh) in body.meshes.iter().zip(&model.meshes) {
                for (gpu_prim, model_prim) in gpu_mesh.primitives.iter().zip(&model_mesh.primitives).filter(|p| p.0.has_morphs) {
                    model.apply_morphs(gpu_mesh.node_index, model_prim, &weights, &mut self.morph_scratch);
                    f.write_buffer(&gpu_prim.vertex_buffer, 0, bytemuck::cast_slice(&self.morph_scratch));
                }
            }
        }
        let gpu = &*gpu;

        // Pass 1: 3D VRM render pass (4x MSAA, 2x supersampled when she is not too large), in a
        // corner of targets that may be larger than she is right now.
        let factor = if gpu.targets.supersampled { 2.0 } else { 1.0 };
        let (tw, th) = gpu.targets.out_size;
        {
            let mut pass = f.encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("vrm-main-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &gpu.targets.msaa_view,
                    depth_slice: None,
                    resolve_target: Some(&gpu.targets.resolve_view),
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Discard,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &gpu.targets.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            pass.set_viewport(0.0, 0.0, rw * factor, rh * factor, 0.0, 1.0);
            // Everything solid first, then the see-through parts in the model's own order.
            let worn = std::iter::once((&self.model, &gpu.body)).chain(gpu.before.as_ref().map(|b| (&b.model, &b.body)));
            for (pipeline, blend) in [(&gpu.pipeline, false), (&gpu.blend_pipeline, true)] {
                pass.set_pipeline(pipeline);
                for (old, (model, body)) in (0u32..).zip(worn.clone()) {
                    for gpu_mesh in &body.meshes {
                        let skin_bg = &body.skin_bind_groups[gpu_mesh.skin_index];
                        pass.set_bind_group(0, skin_bg, &[]);
                        for prim in &gpu_mesh.primitives {
                            if model.materials.get(prim.material_index).is_some_and(|m| m.blend) != blend {
                                continue;
                            }
                            if let Some(mat_bg) = body.material_bind_groups.get(prim.material_index) {
                                pass.set_bind_group(1, mat_bg, &[]);
                                pass.set_vertex_buffer(0, prim.vertex_buffer.slice(..));
                                pass.set_index_buffer(prim.index_buffer.slice(..), wgpu::IndexFormat::Uint32);
                                pass.draw_indexed(0..prim.index_count, 0, old..old + 1);
                            }
                        }
                    }
                }
            }
            if all_props > 0 && let Some(bind_group) = gpu.body.skin_bind_groups.first() {
                pass.set_bind_group(0, bind_group, &[]);
                pass.set_vertex_buffer(0, gpu.prop_vertices.slice(..));
                for (pipeline, range) in gpu.prop_pipelines.iter().zip([0..hidden as u32, hidden as u32..all_props as u32]) {
                    pass.set_pipeline(pipeline);
                    pass.draw(range, 0..1);
                }
            }
        }

        if let (Some(strip), Some(part)) = (&gpu.strip, frost) {
            let frame = FrameUniforms { view_proj: view.view_proj_of(part).to_cols_array_2d(), ..frame_u };
            f.write_buffer(&strip.frame, 0, bytemuck::bytes_of(&frame));
            f.write_buffer(&strip.window, 0, bytemuck::cast_slice(&[1.0f32, 1.0, view.presence * f.rt.state.veil(), 0.0]));
            let mut pass = f.encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("frost-pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &strip.msaa_view,
                    depth_slice: None,
                    resolve_target: Some(&strip.resolve_view),
                    ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Discard },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            if let Some(material) = gpu.body.material_bind_groups.first() {
                pass.set_pipeline(&gpu.frost_pipeline);
                pass.set_bind_group(0, &strip.frame_bg, &[]);
                pass.set_bind_group(1, material, &[]);
                pass.set_vertex_buffer(0, gpu.prop_vertices.slice(..));
                pass.draw(all_props as u32..frosted as u32, 0..1);
            }
        }

        // Pass 1b: down to her place on the canvas, over the frost.
        let window = [rw / tw as f32, rh / th as f32, view.presence * f.rt.state.veil(), if gpu.targets.supersampled { 0.5f32 } else { 0.0 }];
        f.write_buffer(&gpu.blit.uniform, 0, bytemuck::cast_slice(&window));
        let whole = (0.0, 0.0, f.size.0 as f32, f.size.1 as f32);
        if all_vertices > frosted {
            let frame = FrameUniforms { view_proj: view.view_proj_of(whole).to_cols_array_2d(), ..frame_u };
            f.write_buffer(&gpu.far_frame, 0, bytemuck::bytes_of(&frame));
        }
        {
            let mut pass = f.encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("vrm-supersample-blit"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: f.target,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&gpu.blit.pipeline);
            if let (Some(strip), Some((x, y, w, h))) = (&gpu.strip, frost) {
                pass.set_bind_group(0, &strip.blit_bg, &[]);
                pass.set_viewport(x, y, w, h, 0.0, 1.0);
                pass.draw(0..3, 0..1);
            }
            pass.set_bind_group(0, &gpu.targets.blit_bg, &[]);
            pass.set_viewport(rx, ry, rw, rh, 0.0, 1.0);
            pass.draw(0..3, 0..1);
            if let (true, Some(material)) = (all_vertices > frosted, gpu.body.material_bind_groups.first()) {
                pass.set_pipeline(&gpu.far_pipeline);
                pass.set_bind_group(0, &gpu.far_bg, &[]);
                pass.set_bind_group(1, material, &[]);
                pass.set_viewport(whole.0, whole.1, whole.2, whole.3, 0.0, 1.0);
                pass.set_vertex_buffer(0, gpu.prop_vertices.slice(..));
                pass.draw(frosted as u32..all_vertices as u32, 0..1);
            }
        }

        // Pass 2: Composite Rune's crisp SDF + Parley UI overlay (speech bubble & sparkles) on top.
        if !f.rt.instances.is_empty() {
            f.ui.set_fade_stops(f.rt.fade_stops());
            f.ui.prepare(
                f.device,
                f.queue,
                &mut f.rt.text.atlas,
                &f.rt.instances,
                f.size,
            );
            f.ui.draw_target_range_with(
                f.encoder,
                f.target,
                f.format,
                wgpu::LoadOp::Load,
                0..f.rt.instances.len() as u32,
                &mut |_, _| {},
            );
        }

        if let Ok(mut m) = self.metrics.lock() {
            m.record();
            if f.rt.state.logs_frames() {
                let (at, cost) = (m.started_at.elapsed().as_secs_f64(), began.elapsed().as_secs_f32() * 1000.0);
                m.frames.push(f.rt.state.frame_line(at, dt, cost));
            }
        }
    }

    fn release_gpu(&mut self) {
        self.gpu = None;
    }

    fn animating(&self) -> bool {
        // Paced explicitly by `FramePacer` via `Tx::wake_after` (~60 FPS) so DX12 never spins uncapped.
        false
    }

    fn draws_own(&self) -> bool {
        self.wants_draw
    }
}

fn create_blit_pipeline(device: &wgpu::Device, format: wgpu::TextureFormat) -> SupersampleBlit {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("vrm-blit-shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("blit.wgsl").into()),
    });
    let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("vrm-blit-bgl"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Texture {
                    sample_type: wgpu::TextureSampleType::Float { filterable: true },
                    view_dimension: wgpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                count: None,
            },
            wgpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
        ],
    });
    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("vrm-blit-layout"),
        bind_group_layouts: &[Some(&bgl)],
        immediate_size: 0,
    });
    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("vrm-blit-pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_blit"),
            compilation_options: Default::default(),
            buffers: &[],
        },
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_blit"),
            compilation_options: Default::default(),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
                write_mask: wgpu::ColorWrites::ALL,
            })],
        }),
        multiview_mask: None,
        cache: None,
    });
    let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("vrm-blit-sampler"),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        ..Default::default()
    });
    SupersampleBlit {
        pipeline,
        bgl,
        sampler,
        uniform: device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("vrm-blit-window"),
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        }),
    }
}

fn create_targets(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    out_size: (u32, u32),
    blit: &SupersampleBlit,
) -> Targets {
    let ow = out_size.0.max(1);
    let oh = out_size.1.max(1);
    // 2x supersampling smooths the cut-out edges of the hair, which MSAA does not see. Past this
    // width (the big mode over about 55% of a 1440p screen) the pixels are small enough.
    let supersampled = ow < 2000;
    let render_size = if supersampled { (ow * 2, oh * 2) } else { (ow, oh) };

    let msaa_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("vrm-msaa-color"),
        size: wgpu::Extent3d {
            width: render_size.0,
            height: render_size.1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: MSAA_SAMPLES,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let depth_tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("vrm-msaa-depth"),
        size: wgpu::Extent3d {
            width: render_size.0,
            height: render_size.1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: MSAA_SAMPLES,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });

    let resolve_view = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("vrm-resolve"),
        size: wgpu::Extent3d {
            width: render_size.0,
            height: render_size.1,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    }).create_view(&Default::default());
    let blit_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("vrm-blit-bg"),
        layout: &blit.bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&resolve_view) },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&blit.sampler) },
            wgpu::BindGroupEntry { binding: 2, resource: blit.uniform.as_entire_binding() },
        ],
    });

    Targets {
        out_size,
        supersampled,
        msaa_view: msaa_tex.create_view(&Default::default()),
        depth_view: depth_tex.create_view(&Default::default()),
        resolve_view,
        blit_bg,
    }
}

fn create_strip(device: &wgpu::Device, gpu: &GpuState, size: (u32, u32)) -> Strip {
    let view = |label, sample_count, usage| {
        device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d { width: size.0, height: size.1, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count,
            dimension: wgpu::TextureDimension::D2,
            format: gpu.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | usage,
            view_formats: &[],
        }).create_view(&Default::default())
    };
    let (msaa_view, resolve_view) = (view("frost-msaa", MSAA_SAMPLES, wgpu::TextureUsages::empty()), view("frost", 1, wgpu::TextureUsages::TEXTURE_BINDING));
    let uniform = |label, size| device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
    let (frame, window) = (uniform("frost-frame", std::mem::size_of::<FrameUniforms>() as u64), uniform("frost-window", 16));
    let frame_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("frost-frame-bg"),
        layout: &gpu.frost_pipeline.get_bind_group_layout(0),
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: frame.as_entire_binding() },
            wgpu::BindGroupEntry { binding: 1, resource: gpu.body.skin_buffers[0].as_entire_binding() },
        ],
    });
    let blit_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("frost-blit-bg"),
        layout: &gpu.blit.bgl,
        entries: &[
            wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&resolve_view) },
            wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Sampler(&gpu.blit.sampler) },
            wgpu::BindGroupEntry { binding: 2, resource: window.as_entire_binding() },
        ],
    });
    Strip { size, msaa_view, resolve_view, frame, frame_bg, window, blit_bg }
}

/// `texture` is ready for the GPU: every level, in blocks.
fn upload_texture(device: &wgpu::Device, queue: &wgpu::Queue, texture: &PackedTexture) -> wgpu::TextureView {
    let whole = |v: u32, level: usize| (v >> level).max(1).next_multiple_of(4);
    let made = crate::heap::texture(device, &wgpu::TextureDescriptor {
        label: Some("vrm-tex"),
        size: wgpu::Extent3d { width: texture.width, height: texture.height, depth_or_array_layers: 1 },
        mip_level_count: texture.levels.len() as u32,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Bc7RgbaUnormSrgb,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    for (level, blocks) in texture.levels.iter().enumerate() {
        let (width, height) = (whole(texture.width, level), whole(texture.height, level));
        queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture: &made, mip_level: level as u32, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            blocks,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height / 4) },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
    }
    made.create_view(&Default::default())
}
