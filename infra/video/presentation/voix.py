# Piste voix : découpe la prise en phrases, repose des silences choisis, écrit le calage de chaque mot.
# Avant : ffmpeg -i voix/tony.mp3 -af atempo=1.04 -ac 1 -ar 48000 voix/tony.wav
import json, numpy as np, wave
SR=48000
VIT=1.04   # la prise est accélérée de 4 % (hauteur de voix inchangée) pour tenir en une minute
w=wave.open('voix/tony.wav'); x=np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype(np.float32)/32768
mots=json.load(open('voix/mots.json',encoding='utf-8')); mots=mots if isinstance(mots,list) else mots['words']
hop=240; fr=np.lib.stride_tricks.sliding_window_view(np.pad(x,(480,480)),960)[::hop]; db=20*np.log10(np.sqrt((fr**2).mean(1))+1e-9)
T=lambda i:i*hop/SR
BEAT=0.6   # 100 battements par minute
# (nom, début et fin approx. dans la prise d'origine, silence avant, début de scène voulu : None = la phrase suit la précédente)
S=[('s01',0.05,3.90,.30,None),('s02',3.95,5.35,.23,None),('s03',5.45,6.50,.34,None),
('s04',6.70,8.45,0,6.0),('s05',8.50,11.60,.24,None),('s06',11.65,12.45,.30,None),
('s07',12.60,15.95,0,11.4),('s08',15.98,17.95,.30,None),('s09',17.98,19.90,.30,None),
('t1',20.05,22.60,0,18.6),('t2',22.65,26.05,.36,None),('t3',26.10,27.45,.36,None),
('p1',27.55,29.90,0,25.8),('p2',29.95,31.05,.40,None),('p3',31.08,33.75,.66,None),
('s10',33.85,36.65,0,32.4),('s11',36.70,38.25,.24,None),('s12',38.30,39.70,.26,None),
('s13',39.80,40.86,0,38.4),('s14',40.88,42.85,.16,None),
('s15',42.92,43.85,0,41.4),('s16',43.88,45.00,.36,None),('s17',45.03,46.55,.50,None),('s18',46.58,47.68,.42,None),('s19',47.72,48.40,1.02,None),('s20',48.42,49.12,.26,None),
('s21',49.15,50.35,0,48.6),('s22',50.40,52.40,.28,None),
('s24',52.48,54.65,0,52.2),('s25',54.70,55.75,.30,None),
('s26',55.85,56.70,0,55.2),('s27',56.75,57.55,.30,None),('s28',57.58,58.36,.22,None),('s29',58.38,59.50,.20,None)]
AV=0.16 # la voix commence un peu après le changement de scène
FIN=59.9
# Bornes de la parole (seuil -38 dB) ; l'extrait garde un peu d'air autour, qui peut se superposer au suivant.
t=0;info=[];scenes={}
for n,a,b,g,sc in S:
    a/=VIT; b/=VIT
    ia,ib=int(a*SR/hop),min(int(b*SR/hop),len(db)-1); act=np.where(db[ia:ib]>-38)[0]; s=T(ia+act[0]); e=T(ia+act[-1]+1)
    if sc is None: deb=t+g
    else:
        assert abs(sc/BEAT-round(sc/BEAT))<1e-6,('hors battement',n)
        deb=sc+AV; scenes[n]=sc
        print(f'   avant {n} : silence {deb-t:.2f} s')
    info.append(dict(n=n,src=[round(float(s),3),round(float(e),3)],ext=[max(a,s-.10),min(b,e+.17)],t=round(float(deb),3),fin=round(float(deb+e-s),3))); t=deb+e-s
assert t<FIN-1,('trop long',t)
y=np.zeros(int(FIN*SR)+SR,np.float32)
for i in info:
    seg=x[int(i['ext'][0]*SR):int(i['ext'][1]*SR)].copy(); f1,f2=int(.03*SR),int(.07*SR); seg[:f1]*=np.linspace(0,1,f1)**2; seg[-f2:]*=np.linspace(1,0,f2)**2; p=int((i['t']-(i['src'][0]-i['ext'][0]))*SR); q=max(0,-p); y[p+q:p+len(seg)]+=seg[q:]
lst=[]
for m in mots:
    tx=m['text']
    if tx.startswith('[') or tx.endswith(']') or tx in '?!': continue
    d,f=m['start']/VIT,m['end']/VIT
    for i in info:
        if i['src'][0]-.15<=d<=i['src'][1]:
            lst.append(dict(m=tx.replace('/muʁja/','Murya'),s=i['n'],t=round(max(i['t'],d-i['src'][0]+i['t']),3),f=round(min(i['fin'],f-i['src'][0]+i['t']),3))); break
    else: print('MOT PERDU',tx,d)
# Les moments donnés avec la prise ont un léger retard : on les recale sur le son (vérifié sur l'image du son, voix/spectre.py).
COR={('s07','application,'):-.25,('s07','directement'):-.16,('s07','WhatsApp,'):-.19,('s09','votre'):-.16,('s09','langue.'):-.24,('p2','photo.'):-.14,('p3','langue.'):-.18,**json.load(open('voix/corrections.json',encoding='utf-8'),object_hook=lambda d:{tuple(k.split('|')):v for k,v in d.items()})}
deb={i['n']:i['t'] for i in info}; vus=set()
for m in lst:
    if m['s'] not in vus: vus.add(m['s']); m['t']=deb[m['s']]
    else: m['t']=round(m['t']+COR.get((m['s'],m['m']),-.05),3)
y=y[:int(FIN*SR)]
with wave.open('voix/piste.wav','wb') as o: o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR); o.writeframes((np.clip(y,-1,1)*32767).astype('<i2').tobytes())
# enveloppe (30 im/s) pour animer les ondes avec la vraie voix
env=[float(np.sqrt((y[int(k*SR/30):int((k+1)*SR/30)]**2).mean())) for k in range(int(FIN*30))]; mx=max(env)
json.dump(dict(fin=round(FIN,3),battement=BEAT,scenes=scenes,phrases={i['n']:[i['t'],i['fin']] for i in info},mots=lst,env=[round(e/mx,3) for e in env]),open('calage.json','w',encoding='utf-8'),ensure_ascii=False)
print('durée',FIN,'s ; dernier mot fini à',round(t,2)); print('scènes',scenes)
for i in info: print(i['n'],i['src'],i['t'],'→',i['fin'],' '.join(f"{m['m']}@{m['t']:.2f}" for m in lst if m['s']==i['n']))
