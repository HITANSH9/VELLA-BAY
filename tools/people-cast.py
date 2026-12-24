import json
base=dict(muscle=.55,weight=.5,height=.5,proportions=.65,attractiveness=.6,asian=0,caucasian=0,african=0,rig='game',faceBones=False,restPose='A',animations=False,detail='low',expression='neutral',faceShapes=False,speechShapes=False,teeth='none',tongue=False,weapon='none',carry='none',vehicle='none',eyebrows='eyebrow007',eyelashes='eyelashes01',hat='none',accessories=[],garmentStyles={},outfit='none',top='none',jacket='none',bottom='none',outfitTint='#ffffff',eyes='brown')
def c(color,**k): return dict(color=color,**k)
M=dict(gender=1.0); F=dict(gender=0.0,muscle=.45,attractiveness=.75)
W='#e6e6e6'
cast={
 'hero':dict(M,ageYears=31,muscle=.66,weight=.5,height=.56,caucasian=.45,african=.3,asian=.25,skinTint='#e2c3a6',hair='short04',facialHair='stubble',beardColor='#1a1410',outfit='male_casualsuit05',shoes='shoes03',hairTint='#33251c'),
 'm1':dict(M,ageYears=38,weight=.58,caucasian=1,hair='short02',facialHair='short_beard',beardColor='#3a281a',outfit='male_casualsuit01',shoes='shoes03'),
 'm2':dict(M,ageYears=27,muscle=.6,asian=.8,caucasian=.2,hair='short01',outfit='male_casualsuit02',outfitPattern='solid',shoes='sneakers'),
 'm3':dict(M,ageYears=24,muscle=.62,height=.6,african=1,hair='crop_taper',hairColor='#15100d',facialHair='goatee',beardColor='#120d0a',top='oversized_tee',bottom='baggy_jeans',shoes='sneakers',hat='baseball_cap',accessories=['cuban_chain'],garmentStyles={'oversized_tee':c(W),'baggy_jeans':c('#39506e'),'baseball_cap':c('#22262b')}),
 'm4':dict(M,ageYears=52,weight=.72,muscle=.45,caucasian=.6,asian=.4,skinTint='#e0c0a0',hair='short03',facialHair='mustache_stubble',beardColor='#3a332c',top='camp_shirt',bottom='trousers',shoes='loafers',garmentStyles={'camp_shirt':c(W),'trousers':c('#c9c4b8',pattern='solid')}),
 'm5':dict(M,ageYears=45,weight=.66,african=.8,caucasian=.2,hair='buzz',hairColor='#15100d',facialHair='short_beard',beardColor='#15100d',top='tropical_short_shirt',bottom='resort_shorts',shoes='sandals',accessories=['aviators','watch_gold']),
 'm6':dict(M,ageYears=44,caucasian=1,hair='short01',hairTint='#5a4636',outfit='male_elegantsuit01',shoes='oxfords'),
 'm7':dict(M,ageYears=33,african=1,height=.5,hair='waves',hairColor='#120d0a',outfit='set_suit_tie'),
 'm8':dict(M,ageYears=28,muscle=.75,weight=.45,caucasian=.8,asian=.2,skinTint='#ecc9a8',hair='short04',hairTint='#b98d52',bottom='resort_shorts',shoes='flipflops',accessories=['sunglasses']),
 'm9':dict(M,ageYears=26,muscle=.78,weight=.48,african=.6,caucasian=.4,hair='skin_cut',hairColor='#15100d',top='tank_top',bottom='cargo_shorts',shoes='sneakers',garmentStyles={'tank_top':c(W),'cargo_shorts':c('#c8c8c8')}),
 'm10':dict(M,ageYears=41,weight=.62,asian=.3,caucasian=.7,skinTint='#e6c4a4',hair='short02',hairTint='#241a14',facialHair='stubble',beardColor='#241a14',outfit='male_worksuit01',shoes='combat_boots'),
 'm11':dict(M,ageYears=68,weight=.55,muscle=.4,african=.2,caucasian=.8,hair='short03',hairTint='#c9c5be',outfit='male_casualsuit04',outfitPattern='solid',shoes='shoes03'),
 'f1':dict(F,ageYears=26,muscle=.6,weight=.42,caucasian=1,hair='ponytail01',outfit='female_sportsuit01',outfitPattern='solid',shoes='sneakers'),
 'f2':dict(F,ageYears=39,african=1,hair='toigo_blunt_bob',hairTint='#241812',outfit='female_casualsuit02',outfitPattern='solid',shoes='heels'),
 'f3':dict(F,height=.62,ageYears=24,asian=1,hair='long01',hairTint='#1c1512',outfit='female_casualsuit01',outfitPattern='solid',shoes='shoes02'),
 'f4':dict(F,ageYears=33,caucasian=.6,asian=.4,skinTint='#ecc8a8',hair='toigo_curled_under_bob',top='silk_blouse',bottom='trousers',shoes='heels',garmentStyles={'silk_blouse':c(W),'trousers':c('#c4c4c4',pattern='solid')}),
 'f5':dict(F,ageYears=36,caucasian=1,hair='rehmanpolanski_hair_bun_brown',outfit='set_pantsuit',shoes='heels'),
 'f6':dict(F,ageYears=25,african=.5,caucasian=.5,hair='long01',hairTint='#3a2418',outfit='toigo_strapless_ruffle_top_dress',shoes='heels'),
 'f7':dict(F,ageYears=25,african=.5,asian=.5,weight=.42,muscle=.55,hair='ponytail01',hairTint='#1f1511',outfit='set_gold_bikini',shoes='flipflops',accessories=['sunglasses_sleek']),
 'f8':dict(F,ageYears=29,african=1,muscle=.62,hair='box_braids',hairColor='#15100d',top='oversized_tee',bottom='cargo_shorts',shoes='sneakers',garmentStyles={'oversized_tee':c(W),'cargo_shorts':c('#5a6e86')}),
 'f9':dict(F,ageYears=62,weight=.68,caucasian=1,hair='toigo_inverted_bob',hairTint='#c6c0b8',outfit='toigo_dress_with_tiered_skirt',shoes='loafers'),
}
# The same outfits as made, only for their jeans.
for n in ('m2','m11','f2','f3'): cast[n+'-denim']=dict(cast[n],outfitPattern='as-made')
for n,p in cast.items():
    q=dict(base);q.update(p);json.dump({"kind":"ara-character","version":1,"preset":"Teen","params":q},open(f'/tmp/as/cast/{n}.json','w'))
