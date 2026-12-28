//! VRM 0.x files (most of what people have) read as VRM 1.0: the extension block is rewritten in
//! the glTF JSON and the loader goes on as usual. The geometry stays as it is; these models face
//! the other way, so the rig is turned when it is posed. Same rules as `scripts/vrm0-to-vrm1.mjs`.

use serde_json::{Map, Value, json};

fn preset(name: &str) -> Option<&'static str> {
    Some(match name.to_ascii_lowercase().as_str() {
        "neutral" => "neutral",
        "joy" => "happy",
        "angry" => "angry",
        "sorrow" => "sad",
        "fun" => "relaxed",
        // VRM 0 has no preset for it: only the name tells.
        "surprised" => "surprised",
        "a" => "aa",
        "i" => "ih",
        "u" => "ou",
        "e" => "ee",
        "o" => "oh",
        "blink" => "blink",
        _ => return None,
    })
}

fn list<'a>(v: &'a Value, path: &str) -> &'a [Value] {
    v.pointer(path).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn linear(c: f64) -> f64 {
    if c <= 0.04045 { c / 12.92 } else { ((c + 0.055) / 1.055).powf(2.4) }
}

fn rgb(v: Option<&Value>, fallback: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| linear(v.and_then(|c| c.get(i)).and_then(Value::as_f64).unwrap_or(fallback[i])))
}

/// VRM 0 vectors are in Unity's space, with Z opposite to glTF's.
fn from_unity(v: Option<&Value>) -> [f64; 3] {
    let at = |k: &str| v.and_then(|v| v.get(k)).and_then(Value::as_f64).unwrap_or(0.0);
    [at("x"), at("y"), -at("z")]
}

/// Rewrites a VRM 0.x document as 1.0. False when it is not one.
pub fn upgrade(gltf: &mut Value) -> bool {
    let Some(vrm) = gltf.pointer("/extensions/VRM").cloned() else { return false };

    let bones: Map<String, Value> = list(&vrm, "/humanoid/humanBones").iter()
        .filter_map(|b| {
            let name = b.get("bone")?.as_str()?
                .replace("ThumbProximal", "ThumbMetacarpal")
                .replace("ThumbIntermediate", "ThumbProximal");
            Some((name, json!({ "node": b.get("node")? })))
        })
        .collect();

    let nodes = list(gltf, "/nodes");
    let mut presets = Map::new();
    for group in list(&vrm, "/blendShapeMaster/blendShapeGroups") {
        let named = |key: &str| group.get(key).and_then(Value::as_str).and_then(preset);
        let Some(name) = named("presetName").or_else(|| named("name")) else { continue };
        let binds: Vec<Value> = list(group, "/binds").iter()
            .filter_map(|b| {
                let mesh = b.get("mesh")?;
                let node = nodes.iter().position(|n| n.get("mesh") == Some(mesh))?;
                Some(json!({ "node": node, "index": b.get("index")?, "weight": b.get("weight")?.as_f64()? / 100.0 }))
            })
            .collect();
        presets.insert(name.into(), json!({ "morphTargetBinds": binds }));
    }

    let mut colliders = Vec::new();
    let groups: Vec<Value> = list(&vrm, "/secondaryAnimation/colliderGroups").iter()
        .map(|g| {
            let mine: Vec<usize> = list(g, "/colliders").iter()
                .map(|c| {
                    colliders.push(json!({ "node": g["node"], "shape": { "sphere": { "offset": from_unity(c.get("offset")), "radius": c["radius"] } } }));
                    colliders.len() - 1
                })
                .collect();
            json!({ "colliders": mine })
        })
        .collect();
    let mut springs = Vec::new();
    for group in list(&vrm, "/secondaryAnimation/boneGroups") {
        for root in list(group, "/bones").iter().filter_map(Value::as_u64) {
            // Down the first child: branches keep still.
            let mut chain = vec![root];
            while let Some(next) = nodes.get(chain[chain.len() - 1] as usize)
                .and_then(|n| n.pointer("/children/0")).and_then(Value::as_u64)
                .filter(|n| !chain.contains(n))
            {
                chain.push(next);
            }
            let joints: Vec<Value> = chain.iter()
                .map(|node| json!({
                    "node": node,
                    "hitRadius": group.get("hitRadius").and_then(Value::as_f64).unwrap_or(0.0),
                    "stiffness": group.get("stiffiness").and_then(Value::as_f64).unwrap_or(1.0),
                    "gravityPower": group.get("gravityPower").and_then(Value::as_f64).unwrap_or(0.0),
                    "gravityDir": from_unity(group.get("gravityDir")),
                    "dragForce": group.get("dragForce").and_then(Value::as_f64).unwrap_or(0.5),
                }))
                .collect();
            springs.push(json!({ "name": group["comment"], "joints": joints, "colliderGroups": list(group, "/colliderGroups") }));
        }
    }

    for (i, m) in list(&vrm, "/materialProperties").iter().enumerate() {
        if m["shader"] != "VRM/MToon" {
            continue;
        }
        let Some(material) = gltf.pointer_mut(&format!("/materials/{i}")).and_then(Value::as_object_mut) else { continue };
        let number = |key: &str, fallback: f64| m.pointer(&format!("/floatProperties/{key}")).and_then(Value::as_f64).unwrap_or(fallback);
        let vector = |key: &str| m.pointer(&format!("/vectorProperties/{key}"));
        let on = |key: &str| m.pointer(&format!("/keywordMap/{key}")).and_then(Value::as_bool) == Some(true);
        // MToon 0.x to 1.0 shading range, as UniVRM and three-vrm do.
        let shift = number("_ShadeShift", 0.0);
        let toony = number("_ShadeToony", 0.9);
        let toony = toony + (1.0 - toony) * (0.5 + 0.5 * shift);
        let alpha = if on("_ALPHABLEND_ON") { "BLEND" } else if on("_ALPHATEST_ON") { "MASK" } else { "OPAQUE" };
        let [r, g, b] = rgb(vector("_Color"), [1.0; 3]);
        let opacity = vector("_Color").and_then(|c| c.get(3)).and_then(Value::as_f64).unwrap_or(1.0);
        let texture = |key: &str| m.pointer(&format!("/textureProperties/{key}")).map(|t| json!({ "index": t }));
        material.insert("alphaMode".into(), alpha.into());
        material.insert("alphaCutoff".into(), number("_Cutoff", 0.5).into());
        material.insert("pbrMetallicRoughness".into(), json!({ "baseColorFactor": [r, g, b, opacity], "baseColorTexture": texture("_MainTex") }));
        material.insert("emissiveFactor".into(), json!(rgb(vector("_EmissionColor"), [0.0; 3])));
        material.insert("emissiveTexture".into(), json!(texture("_EmissionMap")));
        material.insert("extensions".into(), json!({ "VRMC_materials_mtoon": {
            "shadeColorFactor": rgb(vector("_ShadeColor"), [0.97, 0.81, 0.86]),
            "shadingShiftFactor": -shift - (1.0 - toony),
            "shadingToonyFactor": toony,
        } }));
    }

    gltf["extensions"] = json!({
        "VRMC_vrm": { "meta": { "name": vrm.pointer("/meta/title") }, "humanoid": { "humanBones": bones }, "expressions": { "preset": presets } },
        "VRMC_springBone": { "colliders": colliders, "colliderGroups": groups, "springs": springs },
    });
    true
}
