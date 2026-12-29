//! GPU memory that goes back when it is not used. wgpu hands out pieces of blocks that double in size
//! (8, 16, 32, 64 MB) and are kept while anything lives in them: the first change of clothes left 64 MB
//! behind for good. Each picture and each mesh of hers has a place of its own instead, the size it needs.

use wgpu::{BufferDescriptor, BufferUsages, Device, Queue, TextureDescriptor};

#[cfg(windows)]
mod own {
    use wgpu::hal::api::Dx12;
    use windows::Win32::Graphics::Direct3D12::*;
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT, DXGI_FORMAT_BC7_UNORM_SRGB, DXGI_FORMAT_UNKNOWN, DXGI_SAMPLE_DESC};

    fn resource(device: &wgpu::Device, dimension: D3D12_RESOURCE_DIMENSION, format: DXGI_FORMAT, layout: D3D12_TEXTURE_LAYOUT, size: (u64, u32), levels: u32) -> Option<ID3D12Resource> {
        let heap = D3D12_HEAP_PROPERTIES { Type: D3D12_HEAP_TYPE_DEFAULT, ..Default::default() };
        let what = D3D12_RESOURCE_DESC {
            Dimension: dimension,
            Width: size.0,
            Height: size.1,
            DepthOrArraySize: 1,
            MipLevels: levels as u16,
            Format: format,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Layout: layout,
            ..Default::default()
        };
        let mut made = None;
        // SAFETY: plain creation on the live device; the descriptions outlive the call.
        unsafe {
            let device = device.as_hal::<Dx12>()?;
            device.raw_device().CreateCommittedResource(&heap, D3D12_HEAP_FLAG_NONE, &what, D3D12_RESOURCE_STATE_COMMON, None, &mut made).ok()?;
        }
        made
    }

    pub fn buffer(device: &wgpu::Device, desc: &wgpu::BufferDescriptor) -> Option<wgpu::Buffer> {
        let raw = resource(device, D3D12_RESOURCE_DIMENSION_BUFFER, DXGI_FORMAT_UNKNOWN, D3D12_TEXTURE_LAYOUT_ROW_MAJOR, (desc.size, 1), 1)?;
        // SAFETY: made just above, on this device, as `desc` says; the system hands it over zeroed.
        unsafe { Some(device.create_buffer_from_hal::<Dx12>(wgpu::hal::dx12::Device::buffer_from_raw(raw, desc.size), desc)) }
    }

    /// Only for the format of her pictures.
    pub fn texture(device: &wgpu::Device, desc: &wgpu::TextureDescriptor) -> Option<wgpu::Texture> {
        assert_eq!(desc.format, wgpu::TextureFormat::Bc7RgbaUnormSrgb);
        let raw = resource(device, D3D12_RESOURCE_DIMENSION_TEXTURE2D, DXGI_FORMAT_BC7_UNORM_SRGB, D3D12_TEXTURE_LAYOUT_UNKNOWN, (desc.size.width as u64, desc.size.height), desc.mip_level_count)?;
        // SAFETY: as above.
        unsafe {
            let made = wgpu::hal::dx12::Device::texture_from_raw(raw, desc.format, desc.dimension, desc.size, desc.mip_level_count, desc.sample_count);
            Some(device.create_texture_from_hal::<Dx12>(made, desc, wgpu::TextureUses::UNINITIALIZED))
        }
    }
}

#[cfg(not(windows))]
mod own {
    pub fn buffer(_: &wgpu::Device, _: &wgpu::BufferDescriptor) -> Option<wgpu::Buffer> {
        None
    }

    pub fn texture(_: &wgpu::Device, _: &wgpu::TextureDescriptor) -> Option<wgpu::Texture> {
        None
    }
}

pub fn texture(device: &Device, desc: &TextureDescriptor) -> wgpu::Texture {
    own::texture(device, desc).unwrap_or_else(|| device.create_texture(desc))
}

pub fn buffer(device: &Device, queue: &Queue, label: &str, contents: &[u8], usage: BufferUsages) -> wgpu::Buffer {
    let desc = BufferDescriptor { label: Some(label), size: (contents.len() as u64).next_multiple_of(4), usage: usage | BufferUsages::COPY_DST, mapped_at_creation: false };
    let made = own::buffer(device, &desc).unwrap_or_else(|| device.create_buffer(&desc));
    queue.write_buffer(&made, 0, contents);
    made
}
