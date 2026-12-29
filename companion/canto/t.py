import pickle, numpy as np
for n in ("neve","ciranda"):
    c=pickle.load(open(f"saida/{n}-boas_v5.pkl","rb"))
    for k in ("f0","sp","ap","amp","tom"): print(n,k,np.isnan(c[k]).sum(), np.nanmin(c[k]), np.nanmax(c[k]))
    k=np.where(np.isnan(c["sp"]).any(1))[0]; print(k[:5]*.005,k[-5:]*.005)
    for i,e in enumerate(c["ev"]):
        t=int((e[3]+.1)*200); print(e[1], int(c["voz"][t]), round(20*np.log10(c["amp"][t]),1), round(10*np.log10(c["sp"][t].sum()),1), c["ap"][t][:40].mean().round(2), end=" | ")
