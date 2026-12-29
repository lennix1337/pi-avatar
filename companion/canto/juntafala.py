import numpy as np, soundfile as sf
for n in ("neve", "ciranda"):
    sf.write(f"saida/0-fala-{n}.wav", np.concatenate([np.r_[sf.read(f"falas/{n}-{i}-happy-0.wav", dtype="float32")[0], np.zeros(9600, np.float32)] for i in range(4)]), 24000)
