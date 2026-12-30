"""Two independent camera moves for the listener's visual teaching exercise."""
from pathlib import Path
room=Path('chair.py').read_text()
exec(room.split('# stitched stuffed bear')[0])
material('yellow','ffd132',.32,.055,coat=.18)
material('throat','fcb421',.45,.05,coat=.1)
material('wings','ffe74f',.31,.04,coat=.16)
material('bill','ff7526',.3,.04,coat=.26)
material('nostril','b13a18',.5)
duck=group('Unexpected visitor',(-.03,-.32,.04),(.0,.0,-.6),u)
oval((0,.15,.54),(.768,.949,.536),'yellow',duck,power=.758,n=54)
oval((0,.913,.76),(.501,.608,.234),'yellow',duck,(.69,0,0),n=38)
oval((0,-.32,1.356),(.665,.661,.66),'yellow',duck,n=54)
oval((0,-.921,1.292),(.379,.379,.118),'bill',duck,(.06,0,0),power=.86,n=40)
oval((0,-.917,1.234),(.332,.286,.118),'bill',duck,(.246,0,0),power=.91,n=34)
oval((0,-.897,1.32),(.28,.248,.14),'bill',duck)
for i in [-1,1]:
 oval((i*.344,-.868,1.535),(.085,.042,.101),'eye',duck,(-.265,0,i*.533),n=27)
 oval((i*.344-.017,-.903-.012*i,1.562),.019,'shine',duck)
 oval((i*.109,-1.036,1.422),(.018,.028,.009),'nostril',duck,(.366,0,.35*i))
 oval((i*.666,.148,.647),(.156,.574,.266),'wings',duck,(.253,0,0),n=42)
 for k in range(3):
  a=k*pi/6
  oval((i*.765,.281+.112*sin(a),.648+.147*cos(a)),(.043,.213,.049),'yellow',duck,(.41,0,.0))
duck.scale=(1.23,)*3
exec('# framed artwork'+room.split('# framed artwork')[1].split('def frame(idx):')[0])
sc.render.resolution_y=round(4*W/3)
def frame(idx):
 tm=idx/24.
 a=ease((tm+.2)/4.3)
 if mode=='visitor':
  dist=7.35-2.31*a
  th=-.324+.329*a
  high=2.85-.56*a
 else:
  dist=5.56+1.32*a
  th=.212-.438*a
  high=2.21+.66*a
 cam.location=(dist*sin(th),-dist*cos(th),high+.022*sin(2.92*tm))
 aim=Vector((-.117+.039*sin(tm*1.17),-.33,1.254+.028*cos(tm*2.13)))
 target=aim-cam.location
 cam.rotation_mode='QUATERNION'
 cam.rotation_quaternion=target.to_track_quat('-Z','Y') @ Quaternion((0,0,1),.009*sin(tm*1.32))
 camera.dof.focus_distance=target.length-.767
 camera.lens=43.235
exec('def draw('+code.split('def draw(')[1])

