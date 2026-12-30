"""Separate catalog photographs with the same objects against a clean studio backdrop."""
from pathlib import Path
s=Path('sugar.py').read_text()
exec(s[:s.index('stage();r.seed')])
back={'dino':'peach','orbit':'sky','cup':'lemon','bear':'bell','frog':'mint','book':'coral'}
def bear():
 for i in (-1,1):
  oval((i*.53,.01,2.01),(.287,.221,.277),'wood')
  oval((i*.538,-.154,2.016),(.178,.076,.166),'peach')
  oval((i*.49,-.232,.297),(.353,.335,.289),'wood')
  oval((i*.55,-.051,.826),(.26,.282,.432),'dough',rot=(0,-.45*i,0))
 oval((0,0,.753),(.635,.536,.701),'wood')
 oval((0,-.04,1.694),(.737,.673,.646),'dough')
 oval((0,-.654,1.535),(.353,.171,.234),'peach')
 oval((0,-.822,1.585),(.122,.061,.078),'dark')
 for i in (-1,1):
  oval((i*.35,-.627,1.83),.078,'eye')
  oval((i*.35-.016,-.703,1.849),.018,'shine')
def frog():
 oval((0,0,.74),(.665,.517,.672),'dino')
 oval((0,-.258,.705),(.496,.36,.534),'belly')
 oval((0,0,1.431),(.956,.706,.589),'dino',power=.86)
 for i in (-1,1):
  oval((i*.688,0,.452),(.338,.287,.436),'fore',rot=(0,.541*i,0))
  oval((i*.552,-.454,.218),(.391,.335,.178),'fore')
  oval((i*.42,-.469,1.907),.369,'dino')
  oval((i*.42,-.69,1.938),.25,'white')
  oval((i*.42,-.847,1.971),.151,'eye')
  oval((i*.42-.028,-.985,2.003),.04,'shine')
  oval((i*.64,-.561,1.372),(.124,.038,.08),'cheek',rot=(0,0,i*.414))
 path([(-.484,-.652,1.331),(0,-.695,1.263),(.477,-.652,1.331)],.021,'dark')
if mode=='dino':dino()
elif mode=='cup':bluecup()
elif mode=='orbit':space()
elif mode=='frog':frog()
elif mode=='bear':bear()
else:
 oval((0,0,.4),(1.14,1.52,.388),'lemon',power=.184)
 oval((0,0,.4),(1.15,1.52,.314),'white',power=.164)
sc.render.resolution_y=W
bg=back.get(mode,'pink') if mode!='bear' else 'sky'
cyl((0,0,-.13),35,.24,bg)
oval((0,16,1),(40,2,38),bg,power=.45)
spot((-3.2,-4.34,6),(0,0,1.3),720,4.52,'fff3eb')
spot((3.1,2.67,4.3),(0,0,1),495,3.9,'ffe8c6')
spot((3.53,-2,1.99),(0,0,1.12),90,3.4,'ddffeb')
camera=bpy.data.cameras.new('Studio');cam=obj('Photo',camera,(0,-6,2.3));sc.camera=cam
camera.lens=57
theta={'dino':.45,'orbit':-.44,'cup':.38,'frog':-.19}.get(mode,.42)
rad=4.66 if mode not in ['orbit','cup'] else 5.26
cam.location=(rad*sin(theta),-rad*cos(theta),3.134)
cam.rotation_euler=(Vector((0,0,1.12 if mode!='cup' else .75))-cam.location).to_track_quat('-Z','Y').to_euler()
sc.render.filepath=str(out.resolve()/'reference.png')
bpy.ops.render.render(write_still=True)
