import sys,os
from PIL import Image
def pl(noms,h,out):
    ims=[Image.open(n).convert('RGB') for n in noms if os.path.exists(n)]; ims=[i.resize((int(i.width*h/i.height),h),Image.LANCZOS) for i in ims]
    p=Image.new('RGB',(sum(i.width+10 for i in ims)+10,h+20),(90,90,90)); x=10
    for i in ims: p.paste(i,(x,10)); x+=i.width+10
    p.save(out,quality=88)
if __name__=='__main__': pl(sys.argv[3:],int(sys.argv[2]),sys.argv[1])
