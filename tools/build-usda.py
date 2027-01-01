#!/usr/bin/env python3
"""Builds usda.json: common foods and their household measures, for search by name.

Usage: python3 tools/build-usda.py ABBREV.txt FOOD_DES.txt WEIGHT.txt usda.json
All three files come from the USDA National Nutrient Database, Release 28 (public domain).
"""
import json, re, sys

abbrev_file, des_file, weight_file, out_file = sys.argv[1:]

def usda(path):
    with open(path, encoding='latin-1') as f:
        return [[x.strip('~') for x in line.rstrip('\r\n').split('^')] for line in f if line.strip()]

# Columns of ABBREV.txt, in the order of KEYS.
COLS = [3, 5, 44, 47, 15, 7, 8, 9, 4, 41, 10, 11, 14]
KEYS = ['calories', 'fat', 'satFat', 'cholesterol', 'sodium', 'carbs', 'fiber', 'sugars',
        'protein', 'vitaminD', 'calcium', 'iron', 'potassium']
SKIP_GROUPS = {'0300'}  # baby foods
# Measures that don't help someone log a portion.
ODD = re.compile(r'NLEA|yield|cubic inch|ready-to-cook|package|container|\bpkg|\blb\b|quart|gallon|recipe', re.I)

# Everyday foods that should come first, under the names people use:
# (USDA id, name, other words to match, grams of the usual portion). The grams must be one of
# the USDA's own measures or the build fails; 100 means the USDA lists none that fits.
BASICS = [
  ('01123', 'Egg, raw', 'eggs', 50), ('01129', 'Hard-boiled egg', 'eggs', 50), ('01128', 'Fried egg', 'eggs', 46),
  ('01132', 'Scrambled egg', 'eggs', 61), ('01131', 'Poached egg', 'eggs', 50), ('01124', 'Egg white', '', 33),
  ('20045', 'White rice, cooked', '', 158), ('20037', 'Brown rice, cooked', '', 202), ('20137', 'Quinoa, cooked', '', 185),
  ('20121', 'Pasta, cooked', 'spaghetti noodles macaroni', 124), ('20125', 'Whole-wheat pasta, cooked', 'spaghetti noodles', 117),
  ('08121', 'Oatmeal, cooked', 'oats porridge', 234), ('08120', 'Rolled oats, dry', 'oatmeal', 81),
  ('05064', 'Chicken breast, roasted', 'cooked baked grilled', 86), ('05062', 'Chicken breast, raw', '', 85),
  ('05220', 'Turkey breast, roasted', 'cooked', 85), ('07081', 'Turkey breast, deli slices', 'lunch meat', 15),
  ('05305', 'Ground turkey, raw', '', 114),
  ('23573', 'Ground beef patty, 80% lean, broiled', 'hamburger burger cooked', 100), ('23563', 'Ground beef patty, 90% lean, broiled', 'hamburger burger cooked', 85),
  ('23572', 'Ground beef, 80% lean, raw', 'hamburger', 113),
  ('21107', 'Hamburger, fast food', 'burger', 78), ('21089', 'Cheeseburger, fast food', 'burger', 91),
  ('10862', 'Bacon, cooked', '', 11.5), ('07029', 'Ham, sliced', 'deli lunch meat', 28), ('10153', 'Ham, roasted', 'cooked', 85),
  ('10062', 'Pork chop, raw', '', 185), ('07022', 'Hot dog, beef', 'frankfurter', 50), ('07057', 'Pepperoni', '', 2),
  ('15237', 'Salmon, farmed, cooked', 'atlantic baked', 85), ('15236', 'Salmon, farmed, raw', 'atlantic', 85),
  ('15121', 'Tuna, light, canned in water', '', 165), ('15126', 'Tuna, white, canned in water', 'albacore', 172),
  ('15151', 'Shrimp, cooked', '', 85), ('15261', 'Tilapia, raw', '', 116), ('15015', 'Cod, raw', '', 85),
  ('01077', 'Whole milk', '', 244), ('01079', '2% milk', 'reduced fat', 244), ('01082', '1% milk', 'lowfat', 244), ('01085', 'Skim milk', 'nonfat fat free', 245),
  ('14091', 'Almond milk, unsweetened', '', 262), ('16222', 'Soy milk, unsweetened', 'soymilk', 243),
  ('01009', 'Cheddar cheese', '', 28), ('01028', 'Mozzarella, part skim', 'cheese string', 28.35), ('01035', 'Provolone cheese', '', 28), ('01040', 'Swiss cheese', '', 28),
  ('01042', 'American cheese', '', 21), ('01032', 'Parmesan, grated', 'cheese', 5), ('01017', 'Cream cheese', '', 14.5), ('01012', 'Cottage cheese', '', 113),
  ('01015', 'Cottage cheese, 2%', 'lowfat', 226), ('01256', 'Greek yogurt, plain, nonfat', '', 100), ('01116', 'Yogurt, plain, whole milk', '', 245), ('01117', 'Yogurt, plain, low fat', '', 245),
  ('01120', 'Yogurt, fruit, low fat', '', 245), ('01001', 'Butter', 'salted', 14.2), ('01145', 'Butter, unsalted', '', 14.2), ('04611', 'Margarine', '', 14.2),
  ('01056', 'Sour cream', '', 12), ('01049', 'Half and half', 'cream', 15), ('01053', 'Heavy cream', 'whipping', 15), ('19095', 'Vanilla ice cream', '', 66), ('19270', 'Chocolate ice cream', '', 66),
  ('18069', 'White bread', 'toast', 29), ('18075', 'Whole-wheat bread', 'toast', 32), ('18060', 'Rye bread', 'toast', 32), ('18350', 'Hamburger or hot dog bun', 'roll', 44),
  ('18363', 'Corn tortilla', '', 24), ('18364', 'Flour tortilla', 'wrap', 48), ('18003', 'Bagel, egg', '', 105), ('18239', 'Croissant', '', 57), ('18274', 'Blueberry muffin', '', 113),
  ('18290', 'Pancake', 'pancakes', 38), ('18403', 'Waffle, frozen, toasted', '', 33), ('18255', 'Glazed doughnut', 'donut', 100), ('18356', 'Cinnamon roll', '', 60),
  ('18164', 'Chocolate chip cookie', '', 12), ('18166', 'Chocolate sandwich cookies', '', 36), ('18096', 'Chocolate cake with frosting', '', 64), ('18301', 'Apple pie', '', 125), ('18147', 'Cheesecake', '', 80),
  ('18228', 'Saltine crackers', '', 14.9), ('18173', 'Graham crackers', '', 14),
  ('04053', 'Olive oil', '', 13.5), ('04582', 'Canola oil', 'vegetable', 14), ('04047', 'Coconut oil', '', 13.6),
  ('16098', 'Peanut butter, smooth', 'creamy', 32), ('16097', 'Peanut butter, chunky', 'crunchy', 32), ('12195', 'Almond butter', '', 16), ('19297', 'Jam', 'jelly preserves', 20),
  ('19296', 'Honey', '', 21), ('19335', 'Sugar, white', 'granulated', 4.2), ('19334', 'Brown sugar', '', 4.6),
  ('11935', 'Ketchup', 'catsup', 17), ('02046', 'Mustard', 'yellow', 5), ('04025', 'Mayonnaise', 'mayo', 13.8), ('04639', 'Ranch dressing', 'salad', 30), ('04114', 'Italian dressing', 'salad', 14.7),
  ('06150', 'Barbecue sauce', 'bbq', 17), ('06164', 'Salsa', '', 36), ('06931', 'Tomato pasta sauce', 'marinara spaghetti', 132), ('16158', 'Hummus', '', 15),
  ('14209', 'Coffee, brewed', 'black', 237), ('14210', 'Espresso', 'coffee', 29.6), ('14355', 'Black tea', '', 237), ('14278', 'Green tea', '', 245),
  ('14148', 'Cola', 'soda coke pop', 370), ('14416', 'Diet cola', 'soda coke pop', 355), ('14293', 'Lemonade', '', 247), ('09206', 'Orange juice', 'oj', 248), ('09016', 'Apple juice', '', 248),
  ('14003', 'Beer', '', 356), ('14006', 'Light beer', '', 354), ('14096', 'Red wine', '', 147), ('14106', 'White wine', '', 147), ('14037', 'Liquor, 80 proof', 'vodka gin rum whiskey tequila', 42),
  ('16015', 'Black beans, cooked', '', 172), ('16018', 'Black beans, canned', '', 240), ('16028', 'Kidney beans, cooked', '', 177), ('16043', 'Pinto beans, cooked', '', 171), ('16057', 'Chickpeas, cooked', 'garbanzo', 164),
  ('16103', 'Refried beans', '', 238), ('16070', 'Lentils, cooked', '', 198), ('16426', 'Tofu, firm', '', 126), ('11211', 'Edamame', '', 118),
  ('11674', 'Baked potato', '', 173), ('11371', 'Mashed potatoes', '', 210), ('21138', 'French fries, fast food', '', 117), ('11403', 'French fries, frozen, baked', '', 76), ('11508', 'Baked sweet potato', '', 114),
  ('11091', 'Broccoli, cooked', 'steamed boiled', 78), ('11125', 'Carrots, cooked', '', 78), ('11168', 'Corn on the cob, cooked', 'sweet', 103), ('11313', 'Peas, cooked', 'green', 80), ('11458', 'Spinach, cooked', '', 180),
  ('21299', 'Cheese pizza, 14-inch, 1 slice', '', 107), ('21102', 'Fried chicken sandwich, fast food', '', 187), ('21063', 'Bean and beef burrito, fast food', '', 241), ('22904', 'Chili with beans, canned', 'con carne', 242), ('06194', 'Chicken broth', 'soup', 249),
  ('19411', 'Potato chips', 'crisps', 28), ('19056', 'Tortilla chips', '', 28.35), ('19047', 'Pretzels', '', 28.35), ('19034', 'Popcorn, air-popped', '', 8), ('19059', 'Trail mix', '', 28.35), ('19015', 'Granola bar', '', 28),
  ('19120', 'Chocolate bar, milk', 'candy', 44), ('19904', 'Dark chocolate', '', 28.35),
  ('12006', 'Chia seeds', '', 28.35), ('12220', 'Flaxseed', 'ground', 7),
]

def num(x):
    if x == '': return None
    f = float(x)
    return int(f) if f == int(f) else f

measures = {}
for r in sorted(usda(weight_file), key=lambda r: (r[0], int(r[1]))):
    amount, name, grams = float(r[2]), r[3].strip(), float(r[4])
    if amount <= 0 or grams <= 0 or ODD.search(name): continue
    got = measures.setdefault(r[0], [])
    if not any(m[1] == name for m in got):
        got.append([num(r[2]), name, num(r[4])])
# A slice or a cup makes a better first choice than an ounce.
for got in measures.values():
    got.sort(key=lambda m: bool(re.match(r'(fl )?oz\b', m[1])) and m[0] == 1)

values = {r[0]: [num(r[c]) for c in COLS] for r in usda(abbrev_file)}
basics = {}
for ndb, name, also, grams in BASICS:
    got = measures.setdefault(ndb, [])
    usual = next((m for m in got if abs(m[2] - grams) < 0.01), None)
    if usual: got.insert(0, got.pop(got.index(usual)))
    else:
        assert grams == 100, (ndb, name, grams, got)
        got.insert(0, [100, 'g', 100])
    assert ndb in values and ndb not in basics, (ndb, name)
    basics[ndb] = [name, also]
foods = []
for r in usda(des_file):
    ndb, group, name = r[0], r[1], re.sub(r'\s+', ' ', r[2]).strip()
    if group in SKIP_GROUPS or values.get(ndb, [None])[0] is None: continue
    foods.append([ndb, name, values[ndb], measures.get(ndb, [])[:6], *basics.get(ndb, [])])
json.dump({'keys': KEYS, 'foods': foods}, open(out_file, 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(foods), 'foods,', sum(not f[3] for f in foods), 'without measures')
