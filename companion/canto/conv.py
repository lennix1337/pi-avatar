# Lê os pesos só como tensores (weights_only) e regrava em safetensors de 16 bits.
import sys, torch
from safetensors.torch import save_file
ck = torch.load(sys.argv[1], map_location="cpu", weights_only=True, mmap=True)
print({k: type(v).__name__ for k, v in ck.items()})
sd = ck["state_dict"]
print(len(sd), {str(v.dtype) for v in sd.values()}, [k for k in sd if "interval" in k])
save_file({k: (v.half() if v.is_floating_point() else v).contiguous().clone() for k, v in sd.items()}, sys.argv[2])
