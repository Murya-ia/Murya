# Avant : ffmpeg -i voix/tony.mp3 -ac 1 -ar 48000 voix/tony.wav
# Piste voix : découpe la prise en phrases, repose des silences choisis, écrit le calage de chaque mot.
import json, numpy as np, wave
SR=48000
w=wave.open('voix/tony.wav'); x=np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype(np.float32)/32768
mots=json.load(open('voix/mots.json',encoding='utf-8')); mots=mots if isinstance(mots,list) else mots['words']
hop=240; fr=np.lib.stride_tricks.sliding_window_view(np.pad(x,(480,480)),960)[::hop]; db=20*np.log10(np.sqrt((fr**2).mean(1))+1e-9)
T=lambda i:i*hop/SR
BEAT=0.6   # 100 battements par minute
# (nom, début approx., fin approx., silence avant, calage : None = libre, sinon multiple de battement pour le DÉBUT DE SCÈNE)
S=[('s01',0.02,3.52,0.36,None),('s02',3.92,5.12,0.36,None),('s03',5.55,6.16,0.42,None),('s04',6.72,8.20,0.6,1),('s05',8.45,11.32,0.3,None),('s06',11.62,12.10,0.34,None),
('s07',12.58,15.95,0.55,1),('s08',16.18,18.34,0.3,None),('s09',18.50,20.50,0.28,None),('s10',21.02,23.62,0.5,1),('s11',23.85,25.66,0.32,None),('s12',25.86,27.40,0.36,None),
('s13',28.05,30.94,0.85,1),('s14',31.22,32.72,0.32,None),('s15',33.18,34.12,0.7,1),('s16',34.13,35.05,0.45,None),('s17',35.30,36.72,0.72,None),('s18',36.88,37.88,0.55,None),
('s19',38.00,38.62,1.5,None),('s20',38.74,39.30,0.34,None),('s21',39.58,41.52,0.6,1),('s22',41.66,42.72,0.34,None),('s23',42.90,44.44,0.3,None),('s24',44.84,46.94,0.48,1),
('s25',47.20,47.98,0.36,None),('s26',48.50,49.22,0.62,1),('s27',49.36,50.08,0.3,None),('s28',50.16,51.02,0.24,None),('s29',51.06,52.16,0.22,None)]
AV=0.16 # la voix commence un peu après le changement de scène
out=[];t=0;info=[];scenes={}
for n,a,b,g,cal in S:
    ia,ib=int(a*SR/hop),min(int(b*SR/hop),len(db)-1); act=np.where(db[ia:ib]>-46)[0]; s=max(a,T(ia+act[0])-0.035); e=min(b+0.03,T(ia+act[-1])+0.10)
    deb=t+g
    if cal: # début de scène posé sur un battement
        sc=np.round((deb-AV)/(BEAT*cal))*(BEAT*cal)
        if sc+AV<t+g*0.6: sc+=BEAT*cal
        deb=sc+AV; scenes[n]=round(float(sc),3)
    info.append(dict(n=n,src=[round(float(s),3),round(float(e),3)],t=round(float(deb),3),fin=round(float(deb+e-s),3))); t=deb+e-s
FIN=float(np.ceil((t+1.5)/BEAT)*BEAT)
y=np.zeros(int(FIN*SR)+SR,np.float32)
for i in info:
    seg=x[int(i['src'][0]*SR):int(i['src'][1]*SR)].copy(); f=int(.012*SR); r=np.linspace(0,1,f)**2; seg[:f]*=r; seg[-f:]*=r[::-1]; p=int(i['t']*SR); y[p:p+len(seg)]+=seg
lst=[]
for m in mots:
    tx=m['text']
    if tx.startswith('[') or tx.endswith(']') or tx in '?!': continue
    for i in info:
        if i['src'][0]-.15<=m['start']<=i['src'][1]:
            lst.append(dict(m=tx.replace('/muʁja/','Murya'),s=i['n'],t=round(max(i['t'],m['start']-i['src'][0]+i['t']),3),f=round(min(i['fin'],m['end']-i['src'][0]+i['t']),3))); break
y=y[:int(FIN*SR)]
with wave.open('voix/piste.wav','wb') as o: o.setnchannels(1); o.setsampwidth(2); o.setframerate(SR); o.writeframes((np.clip(y,-1,1)*32767).astype('<i2').tobytes())
# enveloppe (30 im/s) pour animer les ondes avec la vraie voix
env=[float(np.sqrt((y[int(k*SR/30):int((k+1)*SR/30)]**2).mean())) for k in range(int(FIN*30))]; mx=max(env)
json.dump(dict(fin=round(FIN,3),battement=BEAT,scenes=scenes,phrases={i['n']:[i['t'],i['fin']] for i in info},mots=lst,env=[round(e/mx,3) for e in env]),open('calage.json','w',encoding='utf-8'),ensure_ascii=False)
print('durée',FIN,'s'); print('scènes',scenes)
for i in info: print(i['n'],i['t'],'→',i['fin'],' '.join(m['m'] for m in lst if m['s']==i['n']))
