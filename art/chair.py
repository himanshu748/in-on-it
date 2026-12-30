"""A separate living room with a hand-sewn bear in an armchair."""
from pathlib import Path
code=Path('sugar.py').read_text()
exec(code[:code.index('stage();r.seed')])
test=bool(int(os.environ.get('TEST','1')))
r.seed(9123)
for k,c in {'seat':'17606a','seat2':'2d7d80','piping':'70afac','ecru':'ffdcad','seam':'17474e','knot':'a3451e','terracotta':'c4623b','base':'5b3226','timber':'965f46','walnut':'76432b','wall2':'2b706e','whitewash':'efc893','fabric':'2c818f','plant':'76ab6f','book1':'b04736','book2':'558479','book3':'ffcd83','book4':'426482','book5':'f6815d','book6':'789092','pillow':'ffffda'}.items():
 material(k,c,.84,.65 if k in ['seat','seat2','piping','fabric'] else .22)
material('glow','ffda94',.35,em=2.4)
material('window','fff5de',.55,em=4.9)
material('fur','c07946',.99,.73)
material('fur2','965036',.96,.56)
material('fluff','f3bd8a',.93,.51)
def brick(loc,sz,m='walnut',bevel=.03,par=None,rot=None):
 x,y,z=sz
 V=[(a*x,b*y,c*z)for c in [-1,1]for b in [-1,1]for a in [-1,1]]
 F=[(0,2,3,1),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5),(4,5,7,6)]
 ob=body(V,F,m,loc,rot,par,False)
 if bevel:
  b=ob.modifiers.new('Soft edges','BEVEL');b.width=bevel;b.segments=5
  ob.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
 return ob
def around(x,y,z,a,b,p,m,t,par,side=False):
 pts=[]
 for j in range(84):
  u=sp(cos(tau*j/84),p)*a
  v=sp(sin(tau*j/84),p)*b
  pts.append((x+u,y if side else y+v,z+v if side else z))
 path(pts,t,m,par,loop=True,bez=False)
# floor panels and round flat weave rug
for i in range(26):
 brick((0,6-i*.619,-1.914),(13,.307,.085),['timber','wood','walnut','timber'][i%4],.011)
cyl((0,-2.82,-1.815),4.61,.045,'terracotta')
for index,rad in enumerate([4.49,4.4,4.27,4.12,3.94,3.79,3.71,3.54,3.27,3.21,2.91]):
 ring(rad,-1.791,.031 if index%4 else .057,['peach','frost','base','peach','lemon'][index%5],loc=(0,-2.82))
brick((0,5,2.8),(16,.16,6),'wall2',.03)
for j in [0,1,2]:
 brick((0,4.737,-1.74+.12*j),(16,.08,.059),'whitewash')
# Tall window and curtains
brick((-5,4.53,2.52),(2.84,.14,3.6),'window')
for i in [-1,0,1]:
 brick((-5+2.84*i,4.3,2.52),(.11,.13,3.68),'white')
for i in [-1,0,1]:
 brick((-5,4.285,2.56+i*3.65),(2.99,.097,.113),'cream')
for i in range(11):
 x=-7.54+i*.24 if i<5 else -1.84-(i-5)*.17
 oval((x,4.04+.114*cos(i*pi),2.39),(.169,.145,3.96),'icing',power=.21,n=14)
# Bookshelf with uneven stacks and pottery
shelf=group('Shelf',(5.02,3.35,-1.77),(0,0,.035))
brick((0,.398,3.6),(2.07,.094,3.61),'base',par=shelf)
for x in [-2.08,2.08]:
 brick((x,0,3.6),(.099,.51,3.68),'timber',par=shelf)
for i in range(6):
 z=.124+i*1.385
 brick((0,0,z),(2.11,.518,.093),'walnut',par=shelf)
 if i==5:continue
 x=-1.92
 while x<1.746:
  w=rnd(.057,.161);h=rnd(.674,1.15);m='book'+str(r.randint(1,6))
  pos=(x+w,-rnd(.022,.14),z+.099+h/2)
  if i==2 and x>.28:break
  b=group('Book',pos,(0,0,.001),shelf)
  brick((0,0,0),(w,.336,h/2),m,.021,b)
  for q in [1,-1]:
   brick((0,-.338,q*h*.36),(w*.77,.012,.017),'gold',.008,b)
  x+=2*w+.02
# lit table lamp
table=group('Side table',(-3.897,-.418,-1.78))
cyl((0,0,1.697),1.19,.14,'walnut',.06,table)
for a in [.34,2.59,4.56]:
 poly((.824*cos(a),.824*sin(a),0),.066,.11,1.701,'timber',table,(sin(a)*.077,-cos(a)*.077,0))
cyl((0,.01,1.85),.378,.164,'gold',.042,table)
cyl((0,.01,2.35),.068,1.12,'gold',.013,table)
poly((0,0,2.722),.884,.567,.982,'glow',table,b=.039,n=46)
ring(.873,2.749,.018,'gold',table);ring(.579,3.67,.023,'gold',table)
path([(.431,-.165,2.83),(.431,-.165,2.34)],.011,'gold',table)
oval((.431,-.165,2.32),(.038,.038,.067),'gold',table)
# dense plant beside case
def plant(pos,size):
 p=group('Fiddle leaf',pos)
 p.scale=(size,)*3
 poly((0,0,0),.431,.64,1.19,'terracotta',p,b=.05)
 ring(.626,1.123,.059,'rose2',p)
 cyl((0,0,1.18),.599,.039,'base',.018,p)
 for k in range(19):
  a=rnd(0,tau);z=rnd(1.45,3.61);rad=rnd(.44,1.13)
  x,y=rad*cos(a),rad*sin(a)
  tip=Vector((x,y,z))
  path([(0,0,.92),(.32*x,.32*y,(z+1)/2+.262),tip],.026,'stem',p)
  d=Vector((x,y,rnd(-.6,.8)))
  leaf=oval(tip,(rnd(.208,.4),.063,rnd(.442,.814)),pick(['plant','leaf','stem','tree','fore','mint']),p,orient(d),n=15)
plant((3.86,.62,-1.755),1.147)
plant((-5.18,1.213,-1.71),1.54)
# Armchair
u=group('Armchair',(0,0,0),(0,0,.029))
for x in [-1,1]:
 for y in [-1,1]:
  poly((x*1.793,y*1.388,-1.802),.125,.17,.818,'base',u,(.113*y,-.121*x,0))
oval((0,.01,-.89),(2.35,1.815,.448),'seat',u,power=.234)
around(0,0,-1.137,2.337,1.817,.22,'seam',.032,u)
oval((0,1.29,1.287),(2.187,.454,2.265),'seat',u,(-.079,0,0),power=.328,n=39)
back=group('Back',(0,1.093,1.52),(-.109,0,0),u)
oval((0,0,0),(1.775,.419,1.821),'seat2',back,power=.45,n=38)
around(0,-.241,0,1.733,1.773,.439,'piping',.023,back,True)
for x in [-1.1,0,1.1]:
 for z in [.644,-.392]:
  oval((x,-.402,z),(.095,.043,.095),'seam',back)
  oval((x,-.41,z),(.066,.046,.066),'seat',back)
oval((0,-.311,-.317),(1.71,1.574,.359),'seat2',u,power=.365,n=34)
around(0,-.311,-.217,1.717,1.556,.365,'piping',.024,u)
for x in [-1,1]:
 wing=group('Wing',(x*1.987,.812,1.335),(-.15,x*.067,-x*.13),u)
 oval((0,0,0),(.398,.684,2.14),'seat',wing,power=.55,n=28)
 around(0,-.467,.092,.312,1.89,.515,'piping',.031,wing,True)
 arm=group('Arm',(x*2.036,-.218,.093),(0,0,-x*.047),u)
 oval((0,0,0),(.441,1.606,1.036),'seat',arm,power=.261,n=34)
 oval((0,.018,.965),(.504,1.739,.36),'seat2',arm,power=.608,n=28)
 around(0,0,.952,.504,1.747,.571,'piping',.022,arm)
 around(0,-1.585,-.003,.344,.847,.329,'piping',.018,arm,True)
# stitched stuffed bear. Same shape as its approved reference, different material, pose and detailing
part=Path('reference.py').read_text().split('def bear():')[1].split('def frog():')[0]
exec(('def bear():'+part).replace("'wood'","'fur2'").replace("'peach'","'fluff'").replace("'dough'","'fur'"))
old=set(bpy.data.objects)
bear()
for i in [-1,1]:
 oval((i*.485,-.541,.294),(.206,.075,.188),'fluff',rot=(.08,0,i*.082))
 oval((i*.436,-.565,1.64),(.082,.035,.041),'cheek',rot=(0,0,.31*i))
 path([(0,-.82,1.55),(0,-.819,1.47),(.105*i,-.8,1.441),(.141*i,-.799,1.474)],.011,'base')
for j in range(11):
 q=-.55+j*.1
 path([(q,-.16,2.33-(q*q)*.69),(q+.036,-.16,2.33-(q+.036)**2*.69)],.008,'fluff')
oval((0,-.465,.801),(.389,.08,.414),'fluff')
allT=set(bpy.data.objects)-old
t=group('Favorite bear',(.022,-.365,.025),(0,.005,-.091),u)
for ob in allT:
 if not ob.parent:ob.parent=t
t.scale=(1.14,)*3
# framed artwork
brick((.636,4.48,4.12),(1.49,.137,1.17),'timber')
brick((.636,4.331,4.12),(1.39,.028,1.075),'ecru')
oval((.884,4.265,4.52),(.386,.09,.386),'salmon')
oval((.229,4.25,3.65),(.813,.144,.355),'leaf')
oval((1.014,4.126,3.6),(.668,.144,.236),'tree')
# soft interior light
world.inputs[1].default_value=.29
spot((-4.45,-4.8,5.21),(0,0,.931),605,5.12,'ffd3aa')
spot((3.7,-4.1,4.235),(0,0,.931),478,4.168,'d3eaff')
spot((-3.529,2.134,4.939),(0,0,1.01),810,2.235,'ffce90')
spot((.63,-2.44,1.836),(0,0,1.156),37,2.683,'fff8e0')
spot((-3.8,-.32,.85),(-3.96,-.31,-1.33),48,1.037,'ffdb9d')
camera=bpy.data.cameras.new('Vignette');cam=obj('Toward the chair',camera,(0,-9,3.4));sc.camera=cam
camera.lens=48;camera.dof.use_dof=True;camera.dof.aperture_fstop=float(os.getenv('F','.105'));camera.dof.aperture_blades=8
def ease(t):
 t=max(0,min(1,t));return 6*t**5-15*t**4+10*t**3
def frame(idx):
 tm=idx/24
 a=ease((tm-.066)/2.93)
 b=ease((tm-2.46)/6.95)
 dist=14.55-3.684*a-2.189*b
 th=-.307+.164*a+.289*b
 cam.location=(dist*sin(th),-dist*cos(th),1.18+1.914*a-.846*b+.049*sin(tm*2.81))
 aim=Vector((-.803*(1-a)+.05*sin(tm*1.321),-.36,-1.699+2.855*a+.13*b+.021*sin(tm*2.56)))
 target=aim-cam.location
 cam.rotation_mode='QUATERNION'
 cam.rotation_quaternion=target.to_track_quat('-Z','Y') @ Quaternion((0,0,1),.009*sin(tm*1.74)-.027*(1-a))
 camera.dof.focus_distance=target.length-.581-1.335*(1-a)
 camera.lens=47.28+1.8*b
exec('def draw('+code.split('def draw(')[1])

