from PIL import Image, ImageDraw
import os
os.makedirs('public', exist_ok=True)
for size,name in [(512,'icon-512.png'),(192,'icon-192.png'),(180,'apple-touch-icon.png')]:
    S=size*4; im=Image.new('RGB',(S,S),'#1F2937'); d=ImageDraw.Draw(im)
    cx,cy=S/2,S*0.44; r=S*0.2
    d.ellipse([cx-r,cy-r,cx+r,cy+r],fill='white')
    d.polygon([(cx-r*0.86,cy+r*0.5),(cx+r*0.86,cy+r*0.5),(cx,cy+r*2.05)],fill='white')
    r2=r*0.42; d.ellipse([cx-r2,cy-r2,cx+r2,cy+r2],fill='#1F2937')
    im.resize((size,size),Image.LANCZOS).save('public/'+name)
print('icons ok')
