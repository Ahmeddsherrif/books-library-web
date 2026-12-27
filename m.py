from PIL import Image
r=[Image.open(f) for f in ['desk.png','phone.png','phone-b.png']]
r=[i.resize((int(i.width*900/i.height),900)) for i in r]
o=Image.new('RGB',(sum(i.width for i in r)+20,900),'red');x=0
for i in r: o.paste(i,(x,0));x+=i.width+10
o.save('c.png')
