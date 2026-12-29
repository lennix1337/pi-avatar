"""SingMOS-Pro (MIT): estimativa de naturalidade de canto, 1 a 5. Serve para comparar rotas, não como veredito.
Os pesos entram no Wav2Vec2 do transformers, sem o s3prl nem o segundo pickle que ele baixaria."""
import sys, os, re, torch, soundfile as sf, librosa
from safetensors.torch import load_file, save_file
from transformers import Wav2Vec2Config, Wav2Vec2Model
torch.set_num_threads(2)
A, B = "modelos/singmos.pth", "modelos/singmos.safetensors"
if not os.path.exists(B):
    s = torch.load(A, map_location="cpu", weights_only=True); s = s.get("state_dict", s)
    save_file({k: v.half().contiguous().clone() for k, v in s.items() if "quantizer" not in k}, B); os.remove(A)
s = {k: v.float() for k, v in load_file(B).items()}
P = "ssl_model.ssl_model.upstream.model."
def nome(k):
    k = k[len(P):]
    k = re.sub(r"feature_extractor\.conv_layers\.(\d)\.0\.", r"feature_extractor.conv_layers.\1.conv.", k)
    k = re.sub(r"feature_extractor\.conv_layers\.(\d)\.2\.1\.", r"feature_extractor.conv_layers.\1.layer_norm.", k)
    k = k.replace("post_extract_proj", "feature_projection.projection").replace("mask_emb", "masked_spec_embed")
    if k.startswith("layer_norm."): k = "feature_projection." + k
    k = k.replace("self_attn_layer_norm", "@").replace("self_attn.", "attention.").replace("@", "layer_norm")
    k = k.replace("fc1", "feed_forward.intermediate_dense").replace("fc2", "feed_forward.output_dense").replace("pos_conv.0", "pos_conv_embed.conv")
    return k.replace("pos_conv_embed.conv.weight_g", "pos_conv_embed.conv.parametrizations.weight.original0").replace("pos_conv_embed.conv.weight_v", "pos_conv_embed.conv.parametrizations.weight.original1")
m = Wav2Vec2Model(Wav2Vec2Config.from_json_file("modelos/w2v/config.json")).eval()
r = m.load_state_dict({nome(k): v for k, v in s.items() if k.startswith(P)}, strict=False)
assert not r.missing_keys, r.missing_keys[:5]
print("sobras", [k for k in r.unexpected_keys])


@torch.no_grad()
def nota(x):
    x = torch.from_numpy(x)[None]; x = torch.nn.functional.layer_norm(x, x.shape)
    h = m(x).last_hidden_state; h = torch.cat([h, s["domain_emb.weight"][1][None, None].expand(1, h.shape[1], -1)], -1)
    z = torch.relu(h @ s["decoder.net.0.weight"].T + s["decoder.net.0.bias"]) @ s["decoder.net.3.weight"].T + s["decoder.net.3.bias"]
    return float((torch.tanh(z) * 2 + 3).mean())


for f in sys.argv[1:]:
    x, sr = sf.read(f, dtype="float32"); x = librosa.resample(x, orig_sr=sr, target_sr=16000); x, _ = librosa.effects.trim(x, top_db=35)
    print(f.split("/")[-1], "SingMOS", round(nota(x), 2), flush=True)
