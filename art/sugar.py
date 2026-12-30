"""Procedural miniature sets for IN ON IT. Distances are in decimetres."""
import bpy,sys,math,random,os,time,pathlib
from math import pi,cos,sin,radians,sqrt,exp,tau
from mathutils import Vector,Quaternion,Euler
r=random.Random(4182)
pick=r.choice
rnd=r.uniform
mode=sys.argv[1] if len(sys.argv)>1 else 'dino'
test=bool(int(os.getenv('TEST','1')))
W=int(os.getenv('W','960')); ns=int(os.getenv('N','5'))
out=pathlib.Path('render')/mode
out.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene
sc.render.engine='CYCLES'
sc.cycles.samples=ns
sc.cycles.use_denoising=True
sc.cycles.max_bounces=4
sc.cycles.diffuse_bounces=2;sc.cycles.glossy_bounces=2
sc.cycles.use_adaptive_sampling=True
sc.cycles.sample_clamp_indirect=2.5
sc.render.use_persistent_data=True
sc.render.threads_mode='FIXED';sc.render.threads=int(os.getenv('THREADS',7))
sc.render.resolution_x=W;sc.render.resolution_y=round(W*9/16);sc.render.resolution_percentage=100
sc.render.image_settings.file_format='PNG';sc.render.image_settings.color_mode='RGB';sc.render.image_settings.compression=15
sc.render.fps=24
sc.view_settings.view_transform='AgX'
sc.view_settings.look='AgX - High Contrast'
sc.view_settings.exposure=float(os.getenv('EV','0.25'))
if os.getenv('METAL'):
 try:
  p=bpy.context.preferences.addons['cycles'].preferences;p.compute_device_type='METAL';p.refresh_devices()
  for dev in p.devices:dev.use=dev.type=='METAL'
  if any(x.use for x in p.devices):sc.cycles.device='GPU'
 except Exception as e:print(e)
print('Cycles device',sc.cycles.device,flush=True)
def rgb(h):
 h=h.lstrip('#')
 return tuple(((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in (0,2,4))+(1.,)
sc.world=bpy.data.worlds.new("Late afternoon");sc.world.use_nodes=True
world=sc.world.node_tree.nodes.get('Background')
world.inputs[0].default_value=rgb('d6ecff');world.inputs[1].default_value=.235
M={}
def material(name,h,rough=.56,grain=0,metal=0,em=0,coat=0):
 a=bpy.data.materials.new(name);a.use_nodes=True
 nt=a.node_tree;bs=nt.nodes.get("Principled BSDF")
 for k,v in [('Base Color',rgb(h)),('Roughness',rough),('Metallic',metal),('Coat Weight',coat)]:bs.inputs[k].default_value=v
 if grain:
  c=nt.nodes.new('ShaderNodeTexCoord')
  n=nt.nodes.new('ShaderNodeTexNoise')
  nt.links.new(c.outputs['Object'],n.inputs['Vector']);n.inputs['Scale'].default_value=48;n.inputs['Detail'].default_value=3
  b=nt.nodes.new('ShaderNodeBump');b.inputs['Strength'].default_value=grain;b.inputs['Distance'].default_value=.009
  nt.links.new(n.outputs['Fac'],b.inputs['Height']);nt.links.new(b.outputs['Normal'],bs.inputs['Normal'])
 if em:
  bs.inputs['Emission Color'].default_value=rgb(h);bs.inputs['Emission Strength'].default_value=em
  if em>2:a.cycles.emission_sampling='NONE'
 M[name]=a
 return a
for key,val in dict(frost='ffeecf',icing='fff8ed',pearl='ffedcf',dough='e49361',mint='9bcaac',leaf='609777',stem='35624d',deep='184641',salmon='ff9475',coral='ec3619',red='d32214',crimson='ad231b',lemon='ffd076',pink='ffcbb2',rose='ec775a',rose2='ff9c85',cream='ffefc9',dino='31ae71',chin='8bda93',belly='c9df8d',fore='1d9357',stripe='278052',spots='87d58c',lime='cddd65',teal='04776f',blue='236fba',cup='2a89bc',navy='132f49',cheek='ff967e',cloth='e1c5a8',wall='154447',tree='296257',shadow='123b3e',white='fff5df',suit='fff9eb',grey='acbec3',sky='63c8ed',peach='ffb783',wood='aa6642',dark='233c31').items():
 material(key,val,.59,.23 if key in ['frost','icing','dino','red','chin','fore','belly','pink','rose','salmon','lemon','suit','white','cream'] else .08)
material('eye','191c16',.17,0,.06,0,.4);material('shine','fff9ed',.12,em=.98)
material('gold','e9a947',.28,.025,.67)
material('silver','bfdbe7',.22,.01,.71)
material('helmet','0d2943',.18,0,.50,0,.37)
material('lamp','ffba65',.35,em=9)
material('star','ffe0a3',.35,em=12)
material('blush','ffc3a8',.35,em=6)
material('twinkle','fff7ce',.35,em=15)
material('glaze','1784bf',.24,.06,0,0,.28)
material('flame','ffb32c',.5,em=5)
def obj(name,mesh,loc,rot=None,parent=None):
 o=bpy.data.objects.new(name,mesh);sc.collection.objects.link(o)
 if parent:o.parent=parent
 o.location=loc
 if isinstance(rot,Quaternion):o.rotation_mode='QUATERNION';o.rotation_quaternion=rot
 elif rot:o.rotation_euler=rot
 return o
def group(name,loc=(0,0,0),rot=None,parent=None):return obj(name,None,loc,rot,parent)
def body(verts,faces,m,loc=(0,0,0),rot=None,par=None,smooth=True):
 g=bpy.data.meshes.new(m);g.from_pydata(verts,[],faces);g.update()
 if smooth:g.polygons.foreach_set('use_smooth',[True]*len(g.polygons))
 g.materials.append(M[m]);return obj(m,g,loc,rot,par)
def sp(x,p):return math.copysign(abs(x)**p,x)
cache={}
def oval(loc,scales,m,par=None,rot=None,power=1,n=20):
 if isinstance(scales,(int,float)):scales=(scales,)*3
 k=(power,n,m)
 if k not in cache:
  coords=[];idx=[]
  for i in range(n//2+1):
   v=pi*(i/(n//2)-.5)
   for j in range(n):
    u=tau*j/n
    coords.append((sp(cos(v)*cos(u),power),sp(cos(v)*sin(u),power),sp(sin(v),power)))
    if i>0:
     a=(i-1)*n+j;b=(i-1)*n+(j+1)%n
     idx.append((a,b,b+n,a+n))
  o=body(coords,idx,m,loc,rot,par);cache[k]=o.data
 else:o=obj(m,cache[k],loc,rot,par)
 o.scale=scales
 return o
def cyl(loc,radius,h,m,bevel=0,par=None,rot=None,n=72):
 v=[(radius*cos(i*tau/n),radius*sin(i*tau/n),z)for z in [-h/2,h/2] for i in range(n)]
 faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]+[tuple(range(n-1,-1,-1)),tuple(range(n,n*2))]
 o=body(v,faces,m,loc,rot,par)
 if bevel:
  b=o.modifiers.new('edge','BEVEL');b.width=bevel;b.segments=5
  o.modifiers.new('smooth','WEIGHTED_NORMAL')
 else:
  for f in o.data.polygons[-2:]:f.use_smooth=False
 return o
def path(pts,radius,m,par=None,rads=None,loop=False,bez=True):
 c=bpy.data.curves.new(m,'CURVE');c.dimensions='3D';c.resolution_u=8;c.bevel_depth=radius;c.bevel_resolution=3;c.use_fill_caps=True
 s=c.splines.new('BEZIER' if bez else 'POLY')
 p=s.bezier_points if bez else s.points;p.add(len(pts)-1);s.use_cyclic_u=loop
 for i,pt in enumerate(pts):
  if bez:p[i].co=pt;p[i].handle_left_type='AUTO';p[i].handle_right_type='AUTO'
  else:p[i].co=(*pt,1)
  if rads is not None:p[i].radius=rads[i]
 c.materials.append(M[m])
 return obj(m,c,(0,0,0),None,par)
def ring(r,z,thick,m,par=None,loc=(0,0),n=64):return path([(loc[0]+r*cos(tau*i/n),loc[1]+r*sin(tau*i/n),z) for i in range(n)],thick,m,par,loop=True,bez=False)
def poly(loc,bot,top,h,m,par=None,rot=None,b=.025,n=24):
 v=[(rr*cos(tau*i/n),rr*sin(tau*i/n),z) for z,rr in [(0,bot),(h,top)] for i in range(n)]
 faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]+[tuple(range(n-1,-1,-1)),tuple(range(n,n*2))]
 o=body(v,faces,m,loc,rot,par)
 if b:
  f=o.modifiers.new('soft','BEVEL');f.segments=3;f.width=b
 return o
def spot(pos,aim,energy,size,color,name='Bounce',sh='DISK'):
 d=bpy.data.lights.new(name,'AREA');d.energy=energy;d.shape=sh;d.size=size;d.color=rgb(color)[:3]
 return obj(name,d,pos,(Vector(aim)-Vector(pos)).to_track_quat('-Z','Y'))
def orient(dir):return Vector(dir).normalized().to_track_quat('Z','Y')

def dino():
 par=group('Pickles',(-.05,0,.015),(0,0,-.21))
 # A single bent tapered swept tail. A raised tip keeps the silhouette visible.
 path([(.1,.24,.59),(.59,.25,.38),(1.09,.27,.29),(1.41,.23,.48),(1.58,.18,.81)],.39,'dino',par,[1.04,.81,.475,.29,.01])
 for i in range(4):
  x,y,z,a=[(.65,.23,.57,.3),(.97,.27,.45,.18),(1.27,.24,.45,.24),(1.46,.19,.59,.5)][i]
  oval((x,y,z),(.107,.055,.158),'lime',par,(0,-a,0),.76)
 oval((0,.01,.821),(.57,.52,.759),'dino',par,(0,-.09,0),.95,44)
 oval((.002,-.349,.743),(.443,.226,.543),'belly',par,power=.93,n=36)
 # Knees, feet and two stubby arms
 for i in (-1,1):
  oval((i*.426,.017,.429),(.298,.343,.386),'fore',par,(0,i*.18,0),.9,30)
  oval((i*.45,-.198,.178),(.305,.382,.188),'dino',par,(0,0,i*.23),.82,32)
  for j in range(3):
   oval((i*(.39+j*.118),-.543-.013*(j==1),.125),(.056,.078,.052),'cream',par,(0,0,i*.1),.85)
  oval((i*.511,-.282,.862),(.141,.155,.276),'dino',par,(-.62,-.15*i,i*.46),.93,30)
  for j in (-1,1):oval((i*.552+j*.054,-.456,.713),(.064,.10,.087),'dino',par)
 # Fondant spikes
 for i in range(5):
  x,z,ang=[(-.11,2.415,-.15),(.27,2.368,.30),(.562,2.231,.63),(.75,1.99,1.09),(.794,1.73,1.35)][i]
  oval((x,.09,z),(.159,.108,.194),'lime',par,(0,ang,0),.85,26)
 hd=group('Pickles face',(-.02,-.023,1.841),(0,.04,-.21),par)
 oval((.004,.02,0),(.823,.665,.646),'dino',hd,power=.82,n=60)
 oval((-.013,-.394,-.119),(.748,.525,.418),'dino',hd,power=.84,n=52)
 # shiny black eyes, glints, freckles
 for i in (-1,1):
  x=i*.423
  oval((x,-.593,.253),(.104,.089,.14),'dark',hd,n=32)
  oval((x,-.627,.259),(.097,.071,.124),'eye',hd,n=32)
  oval((x-.02,-.692,.306),.026,'shine',hd,n=18)
  oval((x+.025,-.695,.243),.010,'shine',hd,n=12)
  oval((i*.188,-.897,.004),(.037,.019,.049),'stripe',hd,(0,i*.2,0))
  oval((i*.55,-.775,-.122),(.118,.024,.066),'cheek',hd,(0,.1,i*.61),.96,26)
  for j in range(3 if i==1 else 0):
   oval((i*(.595+j*.055),-.476+j*.058,.175+j*.034),(.04,.028,.039),'spots',hd)
 path([(-.432,-.802,-.227),(-.31,-.854,-.28),(-.04,-.883,-.317),(.228,-.88,-.296),(.442,-.808,-.201)],.017,'dark',hd,[.4,1,1,1,.45])
 for x,y,z in [(-.29,-.858,-.273),(.292,-.858,-.275)]:
  poly((x,y,z-.096),.014,.064,.10,'white',hd,(-.19,0,0),.015,20)
 # Grosgrain bow
 bow=group('His best bow',(.037,-.567,1.142),(.03,-.065,0),par)
 for i in (-1,1):
  oval((i*.22,0,.056),(.22,.103,.126),'red',bow,(0,-i*.37,0),.76,36)
  oval((i*.22,-.01,-.058),(.211,.104,.117),'red',bow,(0,i*.34,0),.72,36)
  path([(i*.11,-.104,0),(i*.22,-.105,.002),(i*.314,-.093,.012)],.012,'crimson',bow,[.5,.86,0])
 oval((0,-.079,0),(.12,.104,.126),'coral',bow,power=.73,n=32)
def space():
 for i in (-1,1):
  par=group('Space guest',(.61*i,-.015,.01),(0,0,-i*.18))
  for j in (-1,1):
   oval((.174*j,0,.388),(.169,.18,.345),'suit',par,power=.65,n=34)
   oval((.179*j,-.07,.139),(.197,.267,.137),'grey',par,power=.61)
   oval((.18*j,-.068,.07),(.20,.273,.066),'navy',par,power=.61)
   cyl((.173*j,0,.418),.175,.059,'red' if i<0 else 'blue',.008,par)
  oval((0,.315,.986),(.46,.196,.519),'silver',par,power=.45,n=40)
  oval((0,-.01,.897),(.385,.279,.425),'suit',par,power=.64,n=38)
  oval((0,-.288,.948),(.235,.048,.129),'navy',par,power=.35)
  for j,m in enumerate(['salmon','lemon','sky']):
   oval((-.126+.124*j,-.342,.947),.033,m,par)
  for j in (-1,1):
   a=j==i
   path([(.303*j,0,1.09),(.553*j,-.027,1.14 if a else .91),(.745*j,-.07,1.411) if a else (.561*j,-.134,.71)],.124,'suit',par,[1.04,1,.93])
   mid=(.77*j,-.075,1.476) if a else (.55*j,-.14,.642)
   oval(mid,(.145,.14,.158),'grey',par)
   oval((mid[0]-.096*j,mid[1]-.07,mid[2]+.019),(.07,.071,.1),'suit',par)
   oval((.578*j,0,1.771),(.083,.182,.19),'grey',par,power=.74)
  cyl((0,0,1.272),.35,.138,'dark',.04,par)
  oval((0,-.03,1.775),(.592,.536,.544),'suit',par,power=.895,n=52)
  oval((0,-.258,1.765),(.543,.39,.451),'gold',par,power=.895,n=52)
  oval((0,-.296,1.768),(.510,.397,.407),'helmet',par,power=.879,n=52)
  path([(-.33,-.543,1.971),(-.228,-.58,2.01),(-.08,-.592,2.031)],.022,'sky',par,[.1,1.0,.08])
  path([(-.032,-.599,2.044),(.019,-.599,2.044)],.012,'shine',par)
  for j in (-1,1):oval((.28*j,-.225,.674),.073,'silver',par)
def star(p,rad,m,par,rot=None):
 verts=[];idx=[]
 for i in range(2):
  for j in range(10):
   a=tau*j/10;R=rad*(.51 if j%2 else 1)
   verts.append((sin(a)*R,i*rad*.18,cos(a)*R))
   if i==0:idx.append((j,(j+1)%10,(j+1)%10+10,j+10))
 idx.extend([tuple(range(9,-1,-1)),tuple(range(10,20))])
 o=body(verts,idx,m,p,rot,par);m=o.modifiers.new('soft','BEVEL');m.width=rad*.085;m.segments=4
 o.modifiers.new('smooth','WEIGHTED_NORMAL');return o
def bluecup():
 par=group('Birthday ritual',(-.11,0,0),(0,0,.03))
 poly((0,0,.11),.785,.542,1.187,'glaze',par,b=.083,n=72)
 ring(.757,.089,.053,'white',par);ring(.737,.18,.019,'white',par)
 cyl((0,0,1.303),.485,.083,'glaze',.033,par)
 ring(.453,1.347,.025,'white',par)
 path([(.599,0,1.061),(1.015,0,1.054),(1.142,0,.774),(1.0,0,.437),(.744,0,.383)],.088,'glaze',par)
 star((0,-.682,.662),.309,'lemon',par,rot=(-.2,0,pi))
 for j in range(15):
  a=j*2.39;z=rnd(.29,1.15);rad=.823-z*.2
  if sin(a)<-.7 and abs(cos(a))<.45:continue
  oval((rad*cos(a),rad*sin(a),z),.031,'pink',par)
 for i in (-1,1):
  for j in range(2):
   x=i*(1.20+.32*j);z=1.275+.265*j
   cyl((x,.63,z/2),.064,z,('rose' if i<0 else 'lemon'),.007)
   path([(x+.064*cos(t/4),.63+.064*sin(t/4),.047+z*t/158) for t in range(147)],.012,'white',bez=False)
   path([(x,.63,z),(x,.63,z+.11)],.012,'dark')
   oval((x,.63,z+.18),(.067,.046,.142),'flame',rot=(0,i*.12,0))

def flower(p,sz,color,angle,par=None):
 g=group('hibiscus',p,angle,par);g.scale=(sz,sz,sz)
 inner='cream' if color=='pink' else 'peach' if color in ['rose','salmon'] else color
 for i in range(7):
  a=i*tau/7
  oval((cos(a)*.526,sin(a)*.526,.124),(.54,.326,.137),color,g,(0,-.23,a),.86)
 for i in range(5):
  a=i*tau/5+.25
  oval((cos(a)*.289,sin(a)*.289,.222),(.356,.247,.147),inner,g,(0,-.48,a),.84)
 oval((0,0,.28),(.276,.276,.18),'lemon',g)
 for i in range(5):
  a=i*tau/5
  oval((cos(a)*.147,sin(a)*.147,.426),.066,'gold',g,n=10)
def petal(p,sz,angle,m):
 g=group('sprig',p,angle);g.scale=(sz,sz,sz)
 oval((0,.37,0),(.174,.431,.069),m,g,(.105,0,.02),.9)
 path([(0,0,.028),(0,.36,.071),(0,.62,.081)],.015,'mint',g,[1,1,.03])
def cake():
 bday=mode=='cup'
 for layer,(z,rad,h) in enumerate([(0,1.935,1.16),(-1.14,2.614,1.141),(-2.251,3.046,.974)]):
  cyl((0,0,z-h/2),rad,h,'icing' if not bday else ['pink','salmon','pink'][layer],.087,n=144)
  for j in [0,1]:
   ring(rad-.013,z-.071-j*.044,.023,'frost' if not bday else 'peach',n=124)
  ring(rad-.01,z-h+.098,.041,'gold' if not bday else 'icing',n=124)
  for j in range(14):
   theta=lambda u:(j+u)*tau/14
   for v in range(2):
    xz=[((rad+.003)*cos(theta(i/6)),(rad+.003)*sin(theta(i/6)),z-.183-.119*v-.29*sin(pi*i/6)**.82) for i in range(7)]
    path(xz,.017 if v else .023,'frost' if v else 'white',loop=False)
   a=theta(0)
   oval(((rad+.005)*cos(a),(rad+.005)*sin(a),z-.209),.065,'gold' if j%2 else 'lemon',n=14)
   a=theta(.5)
   oval(((rad+.012)*cos(a),(rad+.012)*sin(a),z-.69),.034,'gold' if j%2 else 'salmon',n=14)
  for j in range(61+layer*16):
   t=tau*j/(61+layer*16)
   oval(((rad+.018)*cos(t),(rad+.018)*sin(t),z-h+.043),(.108,.092,.085),'icing' if not bday else 'cream',rot=(0,.273,t-.77),power=.79,n=12)
  for j in range(42):
   t=rnd(-pi,0);u=rnd(0,1)
   oval(((rad-.019)*cos(t),(rad-.019)*sin(t),z-rnd(.34,.94)),(.03,.026,.023),pick(['gold','pink','white','salmon','mint']),n=10)
  if layer<2:
   for x,y,az in [(1.17,-1.614,-.3),(-1.673,-1.397,.47),(-.01,-2.146,.08),(1.93,-.932,.45)]:
    x*=1+.26*layer;y*=1+.26*layer
    for a in range(4):petal((x,y,z-h+.07),rnd(.57,.811),(.37,rnd(-.44,.7),a*1.44+az),pick(['leaf','mint','stem']))
    flower((x,y,z-h+.132),.337,pick(['rose','salmon','pink']),(.762,0,az))
    flower((x-.303,y-.124,z-h+.098),.182,'icing',(.511,.32,az))
 # irregular pearls and small scattered sugar crumbs
 for n in range(64):
  t=rnd(0,tau);z=rnd(.011,.056);dist=rnd(1.14,1.796)
  oval((cos(t)*dist,sin(t)*dist,z*.32),z,pick(['gold','pearl','pink','salmon','white']),n=12)
 for n in range(52):
  t=n*tau/52
  oval((1.79*cos(t),1.79*sin(t),.029),(.139,.125,.084),'cream' if bday else 'frost',rot=(0,.366,t-.623),power=.91,n=16)
 for f,(x,y,sz) in enumerate([(-1.21,-.55,.357),(-1.48,-.079,.264),(-1.,-.99,.20),(-1.423,.467,.315),(1.475,-.318,.278),(1.378,-.86,.179),(.69,1.267,.35),(-.51,1.103,.359)]):
  for j in range(5):
   petal((x,y,.07),sz*rnd(1.2,2.48),(rnd(.27,.93),-.28,rnd(0,tau)),pick(['mint','leaf','stem']))
  flower((x,y,sz*.398),sz,['rose','pink','icing','white','salmon','pink','rose2','pink'][f],(rnd(.35,.91),rnd(-.57,.37),rnd(.02,1.6)))
def stage():
 # backdrop and flowers
 wall='wall' if mode=='dino' else 'navy' if mode=='orbit' else 'wood'
 oval((0,9,0),(28,.33,22),wall,power=.43)
 cyl((0,0,-3.31),6.5,.155,'cloth',.03)
 for k in range(103):
  x=rnd(-12,12);z=rnd(-4,8)
  oval((x,rnd(4.9,8.76),z),(rnd(.26,1.06),.245,rnd(.48,1.91)),pick(['shadow','tree','deep',wall,'leaf' if mode=='dino' else wall]),rot=(0,rnd(-.942,.95),0),n=14)
 for i in range(10):
  off=rnd(-1.9,4.8);p=[]
  for j in range(25):
   x=-9+j*.755
   v=(x,5.14+i*.356,off+cos(x*.73+i)*.564)
   p.append(v)
   if r.random()>.23:oval(v,rnd(.037,.116),pick(['star','lamp','blush']),n=12)
  path(p,.011,'stem')
 for i in range(35):
  x=pick([-1,1])*rnd(2.92,7.839);y=rnd(1.86,5.13);z=rnd(-2.367,.76)
  pink=mode=='cup' or i%3==0
  m=pick(['rose','lemon','pink','salmon','leaf']) if pink else pick(['shadow','mint','tree','stem'])
  oval((x,y,z),(rnd(.25,.534),.37,rnd(.298,.975)),m,rot=(rnd(-.14,.399),rnd(-.78,.748),0),n=14)
  if pink:oval((x-.25,y-.113,z+.163),.083,'blush',n=12)
 for x in [-1,1]:
  for i in range(6):
   p=(x*rnd(3.339,4.8),rnd(-1.72,1.72),rnd(-2.1,-.7))
   flower(p,rnd(.22,.574),pick(['peach','rose','white','rose2']),(1.24,.3,rnd(-.53,.78)))
   petal(p,rnd(.8,1.54),(.843,.23,rnd(1,5.1)),'leaf')
  for k in range(2):
   x0=x*(2.99+k*.364)
   path([(x0,-.7,-2.98),(x0+.103,-.33,.28),(x0+.34,-.05,.791+k*.18)],.017,'stem')
   for j in [-1,0,1]:
    flower((x0+.33+j*.18,-.06,.83+k*.18-.15*abs(j)),rnd(.084,.141),'white',(1.06,.27,.2))
 spot((-4.764,-4.036,6.487),(0,0,1.0),661,3.63,'ffe4bb','Silk')
 spot((3.23,1.83,4.448),(0,0,.763),575,2.39,'ffdaad','Top light')
 spot((1.321,-3.847,2.684),(0,0,1.2),78,3.263,'c6eafa','Soft fill')
 spot((-4.2,.742,2.103),(0,0,1.21),140,1.92,'fbe7c1','Edge')
 if mode=='orbit':
  for x,z in [(-2.4,1.88),(2.89,2.57),(1.826,1.78),(-1.962,1.08)]:
   star((x,1.231,z),.16,'lemon',None,(0,.21,0));path([(x,1.231,z),(x,1.231,z+6)],.007,'gold')
stage();r.seed(621);cake()
if mode=='dino':dino()
elif mode=='orbit':space()
else:bluecup()
camera=bpy.data.cameras.new('Pocket cine');cam=obj('On the day',camera,(0,-9,3.4));sc.camera=cam
camera.lens=51;camera.dof.use_dof=True;camera.dof.aperture_fstop=float(os.getenv("F",'0.45'))
camera.dof.aperture_blades=8;camera.dof.aperture_ratio=1.07
def smooth(t):
 t=max(0,min(1,t));return 6*t**5-15*t**4+10*t**3
def frame(idx):
 tm=idx/24
 a=smooth((tm-.014)/2.255)
 b=smooth((tm-1.784)/4.87)
 rad=(8.86+1.32*a-.58*b)+cos(tm*1.053)*.12
 th=(-.252+.422*a+.218*b)+.019*sin(tm*2.221)
 cam.location=(rad*sin(th),-rad*cos(th),.86+2.86*a-.89*b+.041*cos(2.76*tm))
 aim=Vector((-.12+.131*a+.052*sin(tm*1.56),0,-1.352+2.319*a+.178*b+.039*sin(tm*2.35)))
 if mode=='cup':aim.z-=.345
 elif mode=='orbit':aim.z-=.068
 target=aim-Vector(cam.location)
 cam.rotation_mode='QUATERNION'
 cam.rotation_quaternion=target.to_track_quat('-Z','Y') @ Quaternion((0,0,1),.024*sin(tm*1.682)-.028*(1-a))
 camera.dof.focus_distance=target.length-.812-1.222*(1-a)
 camera.lens=48.5+2.46*b
def draw(i,n):
 t=time.monotonic()
 sc.frame_set(i)
 frame(i)
 sc.render.filepath=str(out.resolve()/(n+'.png'))
 bpy.ops.render.render(write_still=True)
 print(n,'frame',round(time.monotonic()-t,3),flush=True)
if test:
 for i in os.getenv('SHOTS','78').split(','):draw(int(i),'proof'+i)
else:
 for i in range(int(os.getenv('START','0')),int(os.getenv('STOP','158'))):
  name='%04d'%i
  if not (out/(name+'.png')).exists():draw(i,name)

