#!/usr/bin/env python3
"""Builds produce.json: PLU codes matched to USDA nutrition for raw produce.

Usage: python3 tools/build-produce.py plu_codes.json ABBREV.txt FOOD_DES.txt WEIGHT.txt produce.json

plu_codes.json  https://github.com/ankane/plu (MIT; from the IFPS PLU list)
ABBREV.txt, FOOD_DES.txt, WEIGHT.txt
                USDA National Nutrient Database for Standard Reference, Release 28
The matching rules and brand names below are ours. All nutrition comes from the files, and
every serving weight must exist in WEIGHT.txt or the build fails.
"""
import json, re, sys

plu_file, abbrev_file, des_file, weight_file, out_file = sys.argv[1:]

def usda(path):
    with open(path, encoding='latin-1') as f:
        return [[x.strip('~') for x in line.rstrip('\r\n').split('^')] for line in f if line.strip()]

ABBREV = {r[0]: r for r in usda(abbrev_file)}
DES = {r[0]: r[2] for r in usda(des_file)}
WEIGHTS = {}
for r in usda(weight_file):
    WEIGHTS.setdefault(r[0], set()).add(float(r[4]))

# Columns of ABBREV, in the order of KEYS in app code.
COLS = [3, 5, 44, 47, 15, 7, 8, 9, 4, 41, 10, 11, 14]
KEYS = ['calories', 'fat', 'satFat', 'cholesterol', 'sodium', 'carbs', 'fiber', 'sugars',
        'protein', 'vitaminD', 'calcium', 'iron', 'potassium']

S, M, L = 'small', 'medium', 'large'
def sizes(s, m, l): return {S: ('1 small', s), M: ('1 medium', m), L: ('1 large', l)}
def one(label, g): return {M: (label, g)}
CUP = lambda g, how='1 cup': one(how, g)

# (pattern on the official name, USDA id, plain name, serving). First match wins; None = no USDA match.
RULES = [
  (r'Decorative|Ornamental|Painted|Salad bar|Name$|leaf$|leaves$|^Leaves|Pumpkin vine$|herb$|Papalo|Quelites|Sacred|Vanilla|cane', None, None, None),
  (r'cactus pads', '11963', 'Cactus paddles', one('1 cup, sliced', 86)),
  (r'Delicata', '11643', 'Delicata squash', one('1 cup, cubes', 116)),
  # Dried fruit and nuts
  (r'Dried Apple', '09011', 'Dried apple', CUP(86)),
  (r'Dried Apricot', '09032', 'Dried apricots', one('10 halves', 35)),
  (r'Dried Tomatoes', '11955', 'Sun-dried tomatoes', CUP(54)),
  (r'Dried Pineapple|Chili - Dried|Morita|Negro|Pasilla Pod|Mulato', None, None, None),
  (r'Golden/Yellow.*Raisins', '09297', 'Golden raisins', one('1 cup, not packed', 145)),
  (r'Raisins', '09298', 'Raisins', one('1 small box', 43)),
  (r'Dried Fruit.*Figs', '09094', 'Dried figs', one('1 fig', 8.4)),
  (r'Dried Fruit.*Prunes', '09291', 'Prunes', one('1 prune', 9.5)),
  (r'Medjool', '09421', 'Medjool dates', one('1 date', 24)),
  (r'Dates', '09087', 'Dates', one('1 date', 7.1)),
  (r'Almonds', '12061', 'Almonds', one('1 oz', 28.35)),
  (r'Brazilnuts', '12078', 'Brazil nuts', one('1 oz', 28.35)),
  (r'Cashews', '12087', 'Cashews', one('1 oz', 28.35)),
  (r'Water chestnuts', '11588', 'Water chestnuts', one('4 water chestnuts', 36)),
  (r'Chestnuts', '12097', 'Chestnuts', one('1 oz', 28.35)),
  (r'Coconuts', '12104', 'Coconut', one('1 cup, shredded', 80)),
  (r'Filberts', '12120', 'Hazelnuts', one('1 oz', 28.35)),
  (r'Macadamia', '12131', 'Macadamia nuts', one('1 oz', 28.35)),
  (r'Pecans', '12142', 'Pecans', one('1 oz', 28.35)),
  (r'Pine nuts', '12147', 'Pine nuts', one('1 oz', 28.35)),
  (r'Pistachio', '12151', 'Pistachios', one('1 oz', 28.35)),
  (r'Black Walnuts', '12154', 'Black walnuts', one('1 oz', 28.35)),
  (r'White Walnuts', None, None, None),
  (r'Walnuts', '12155', 'Walnuts', one('1 oz', 28.35)),
  (r'Roasted - Salted Peanuts', '16090', 'Salted roasted peanuts', one('1 oz', 28.35)),
  (r'Roasted - Unsalted Peanuts', '16390', 'Roasted peanuts', one('1 oz', 28.35)),
  (r'Peanuts', '16087', 'Raw peanuts', one('1 oz', 28.35)),
  (r'Mixed nuts', '12135', 'Mixed nuts', one('1 oz', 28.35)),
  (r'Sunflower seeds', '12036', 'Sunflower seeds', CUP(140)),
  # Fruit
  (r'Crab Apples', '09077', 'Crab apples', one('1 cup, sliced', 110)),
  (r'Red Delicious.*Apples', '09500', 'Red Delicious apple', sizes(158, 212, 260)),
  (r'Golden Delicious.*Apples', '09501', 'Golden Delicious apple', sizes(129, 169, 215)),
  (r'Granny Smith.*Apples', '09502', 'Granny Smith apple', sizes(144, 167, 206)),
  (r'Gala Apples', '09503', 'Gala apple', sizes(157, 172, 200)),
  (r'Fuji.*Apples', '09504', 'Fuji apple', sizes(158, 192, 236)),
  (r'Sugar apple', '09321', 'Sugar apple', one('1 fruit', 155)),
  (r'Apples', '09003', 'Apple', sizes(149, 182, 223)),
  (r'Apricots', '09021', 'Apricot', one('1 apricot', 35)),
  (r'Hass Avocados|GEM Avocados|Pinkerton', '09038', 'Hass avocado', one('1 avocado', 136)),
  (r'Green Avocados', '09039', 'Green-skin avocado', one('1 avocado', 304)),
  (r'Avocados', '09037', 'Avocado', one('1 avocado', 201)),
  (r'Plantain|plantain', '09277', 'Plantain', one('1 medium', 179)),
  (r'Bananas', '09040', 'Banana', sizes(101, 118, 136)),
  (r'Raspberries', '09302', 'Raspberries', CUP(123)),
  (r'Strawberr.*Berries', '09316', 'Strawberries', one('1 cup, whole', 144)),
  (r'Blackberries', '09042', 'Blackberries', CUP(144)),
  (r'Blueberries', '09050', 'Blueberries', CUP(148)),
  (r'Cranberries', '09078', 'Cranberries', one('1 cup, whole', 100)),
  (r'Gooseberries', '09107', 'Gooseberries', CUP(150)),
  (r'cape gooseberry', '09138', 'Ground cherries', CUP(140)),
  (r'Black Currants', '09083', 'Black currants', CUP(112)),
  (r'Currants', '09084', 'Red currants', CUP(112)),
  (r'Berries', None, None, None),
  (r'Breadfruit', '09059', 'Breadfruit', CUP(220)),
  (r'Carambola', '09060', 'Starfruit', sizes(70, 91, 124)),
  (r'Cherimoya', '09062', 'Cherimoya', one('1 fruit', 235)),
  (r'Cherries', '09070', 'Cherries', one('1 cup, with pits', 138)),
  (r'Feijoa', '09334', 'Feijoa', one('1 fruit', 42)),
  (r'Figs', '09089', 'Fig', one('1 medium', 50)),
  (r'Pummelo', '09295', 'Pomelo', one('1 cup, sections', 190)),
  (r'(White|OroBlanco).*Grapefruit', '09116', 'White grapefruit', one('Half a fruit', 118)),
  (r'Grapefruit', '09112', 'Grapefruit', one('Half a fruit', 123)),
  (r'(Concord|Thomcord) Grapes', '09131', 'Concord grapes', CUP(92)),
  (r'Grapes', '09132', 'Grapes', CUP(151)),
  (r'Guava', '09139', 'Guava', one('1 fruit', 55)),
  (r'Jackfruit', '09144', 'Jackfruit', one('1 cup, sliced', 165)),
  (r'Golden Kiwifruit', '09520', 'Golden kiwi', one('1 fruit', 81)),
  (r'Kiwifruit', '09148', 'Kiwi', one('1 fruit', 69)),
  (r'Kumquat', '09149', 'Kumquat', one('1 fruit', 19)),
  (r'Meyer Lemons', '09150', 'Meyer lemon', one('1 fruit', 58)),
  (r'Lemons', '09150', 'Lemon', one('1 fruit', 58)),
  (r'Limes', '09159', 'Lime', one('1 fruit', 67)),
  (r'Lychees', '09164', 'Lychees', CUP(190)),
  (r'Longan', '09172', 'Longan', one('1 fruit', 3.2)),
  (r'Loquats', '09174', 'Loquat', one('1 medium', 16)),
  (r'Mamey', '09314', 'Mamey sapote', one('1 cup, pieces', 175)),
  (r'Mango$', '09176', 'Mango', one('1 cup, pieces', 165)),
  (r'Mangosteen|Rambutan|Kiwano|Black Sapote|White Sapote|Atemoyas|Limequats', None, None, None),
  (r'Bitter melon', '11024', 'Bitter melon', one('1 cup, pieces', 93)),
  (r'Winter Melon', '11593', 'Winter melon', one('1 cup, cubes', 132)),
  (r'Watermelon', '09326', 'Watermelon', one('1 cup, diced', 152)),
  (r'(Cantaloupe|Muskmelon|Cantaline|Charentais|Persian).*Melon', '09181', 'Cantaloupe', one('1 cup, diced', 156)),
  (r'(Honeydew|Honey Green).*Melon', '09184', 'Honeydew', one('1 cup, diced', 170)),
  (r'Casaba Melon', '09183', 'Casaba melon', one('1 cup, cubes', 170)),
  (r'Melon$', None, None, None),
  (r'Nectarine', '09191', 'Nectarine', sizes(129, 142, 156)),
  (r'Navel.*Oranges', '09202', 'Navel orange', one('1 fruit', 140)),
  (r'(Valencia|Midknight|Delta).*Oranges', '09201', 'Valencia orange', one('1 fruit', 121)),
  (r'Oranges', '09200', 'Orange', one('1 fruit', 131)),
  (r'Clementine', '09433', 'Clementine', one('1 fruit', 74)),
  (r'Tangelo|Tangerines', '09218', 'Tangerine', sizes(76, 88, 120)),
  (r'Papaya', '09226', 'Papaya', one('1 cup, pieces', 145)),
  (r'Passion fruit', '09231', 'Passion fruit', one('1 fruit', 18)),
  (r'Peaches', '09236', 'Peach', sizes(130, 150, 175)),
  (r'Cactus pear', '09287', 'Prickly pear', one('1 fruit', 103)),
  (r'(Asian|Yali|Fragrant).*Pears', '09340', 'Asian pear', one('1 fruit', 122)),
  (r'(Bartlett).*Pears', '09412', 'Bartlett pear', sizes(152, 177, 227)),
  (r'Anjou - Red Pears', '09413', 'Red Anjou pear', sizes(126, 157, 223)),
  (r'Bosc.*Pears', '09414', 'Bosc pear', sizes(159, 179, 219)),
  (r'Anjou Pears', '09415', 'Anjou pear', sizes(172, 202, 242)),
  (r'Pears', '09252', 'Pear', sizes(148, 178, 230)),
  (r'Japanese.*Persimmon|Shiny Red Persimmon', '09263', 'Fuyu persimmon', one('1 fruit', 168)),
  (r'Persimmon', '09265', 'American persimmon', one('1 fruit', 25)),
  (r'Pineapple', '09266', 'Pineapple', one('1 cup, chunks', 165)),
  (r'Fresh Prunes|Italian Prune', '09279', 'Prune plum', one('1 fruit', 66)),
  (r'Plumcot', '09279', 'Plum', one('1 fruit', 66)),
  (r'Plums', '09279', 'Plum', one('1 fruit', 66)),
  (r'Pomegranate', '09286', 'Pomegranate', one('Half a cup of seeds', 87)),
  (r'Quince', '09296', 'Quince', one('1 fruit', 92)),
  (r'Rhubarb', '09307', 'Rhubarb', one('1 stalk', 51)),
  (r'Sapodillo', '09313', 'Sapodilla', one('1 fruit', 170)),
  (r'Soursop', '09315', 'Soursop', one('1 cup, pulp', 225)),
  (r'Tamarind', '09322', 'Tamarind', one('1 cup, pulp', 120)),
  # Vegetables
  (r'Alfalfa sprouts', '11001', 'Alfalfa sprouts', CUP(33)),
  (r'Amaranth', '11003', 'Amaranth leaves', CUP(28)),
  (r'Artichokes', '11007', 'Artichoke', {M: ('1 medium', 128), L: ('1 large', 162)}),
  (r'jerusalem', '11226', 'Sunchokes', one('1 cup, sliced', 150)),
  (r'Arugula/rocket', '11959', 'Arugula', one('Half a cup', 10)),
  (r'Asparagus', '11011', 'Asparagus', CUP(134)),
  (r'Bean sprouts', '11043', 'Bean sprouts', CUP(104)),
  (r'Fava', '11088', 'Fava beans', CUP(109)),
  (r'Lima Beans', '11031', 'Lima beans', CUP(156)),
  (r'Chinese Long', '11199', 'Long beans', one('1 cup, sliced', 91)),
  (r'Wax/Yellow Beans', '11722', 'Wax beans', one('1 cup, pieces', 100)),
  (r'(Green/French|Fine|Pole.*|Helda.*) Beans', '11052', 'Green beans', one('1 cup, pieces', 100)),
  (r'Beans$|Chickpeas', None, None, None),
  (r'Beet greens', '11086', 'Beet greens', CUP(38)),
  (r'Beets', '11080', 'Beet', one('1 beet', 82)),
  (r'endive \(witloof', '11151', 'Belgian endive', one('1 head', 53)),
  (r'Bok choy', '11116', 'Bok choy', one('1 cup, shredded', 70)),
  (r'Gai lan', '11994', 'Chinese broccoli', None),
  (r'Broccoli Rabe', '11096', 'Broccoli rabe', one('1 cup, chopped', 40)),
  (r'Baby Broccoli', None, None, None),
  (r'Broccoli', '11090', 'Broccoli', one('1 cup, chopped', 91)),
  (r'Brussels', '11098', 'Brussels sprouts', CUP(88)),
  (r'burdock', '11104', 'Burdock root', one('1 cup, pieces', 118)),
  (r'Chinese/Napa', '11119', 'Napa cabbage', one('1 cup, shredded', 76)),
  (r'Savoy', '11114', 'Savoy cabbage', one('1 cup, shredded', 70)),
  (r'Red Cabbage', '11112', 'Red cabbage', one('1 cup, chopped', 89)),
  (r'Tuscan Cabbage|Kale$', '11233', 'Kale', CUP(16)),
  (r'Cabbage', '11109', 'Cabbage', one('1 cup, chopped', 89)),
  (r'Cardoon', '11122', 'Cardoon', one('1 cup, shredded', 178)),
  (r'Baby Carrots', '11960', 'Baby carrots', one('1 carrot', 10)),
  (r'Carrots', '11124', 'Carrot', one('1 medium', 61)),
  (r'Green Cauliflower|Romanesco', '11965', 'Green cauliflower', CUP(64)),
  (r'Cauliflower', '11135', 'Cauliflower', one('1 cup, chopped', 107)),
  (r'Celery root', '11141', 'Celery root', CUP(156)),
  (r'Celery', '11143', 'Celery', one('1 medium stalk', 40)),
  (r'Chard', '11147', 'Swiss chard', CUP(36)),
  (r'Chayote', '11149', 'Chayote', one('1 chayote', 203)),
  (r'Garlic/Chinese Chives', None, None, None),
  (r'Chives', '11156', 'Chives', one('1 tbsp, chopped', 3)),
  (r'Collard', '11161', 'Collard greens', one('1 cup, chopped', 36)),
  (r'White Corn', '11900', 'White corn', sizes(73, 90, 143)),
  (r'(Yellow|Bi-Color) Corn', '11167', 'Sweet corn', sizes(73, 102, 143)),
  (r'Corn$', None, None, None),
  (r'Cucumber', '11205', 'Cucumber', one('Half a cup, sliced', 52)),
  (r'Dandelion', '11207', 'Dandelion greens', one('1 cup, chopped', 55)),
  (r'Eggplant', '11209', 'Eggplant', one('1 cup, cubes', 82)),
  (r'Endive|Escarole|Frisee', '11213', 'Endive', one('Half a cup, chopped', 25)),
  (r'Fennel', '11957', 'Fennel bulb', one('1 cup, sliced', 87)),
  (r'Elephant Garlic|Smoked', None, None, None),
  (r'Garlic', '11215', 'Garlic', one('1 clove', 3)),
  (r'Ginger root', '11216', 'Ginger root', one('1 tsp', 2)),
  (r'Mustard', '11270', 'Mustard greens', one('1 cup, chopped', 56)),
  (r'Turnip Greens', '11568', 'Turnip greens', one('1 cup, chopped', 55)),
  (r'Jicama', '11603', 'Jicama', one('1 cup, sliced', 120)),
  (r'Kohlrabi', '11241', 'Kohlrabi', CUP(135)),
  (r'Leeks', '11246', 'Leek', one('1 leek', 89)),
  (r'Lemongrass', '11972', 'Lemongrass', one('1 tbsp', 4.8)),
  (r'(Bibb|Boston).*Lettuce', '11250', 'Butter lettuce', one('1 cup, shredded', 55)),
  (r'Romaine.*Lettuce', '11251', 'Romaine lettuce', one('1 cup, shredded', 47)),
  (r'Iceberg Lettuce', '11252', 'Iceberg lettuce', one('1 cup, shredded', 72)),
  (r'(Red Leaf|Oak Leaf - Reg|Coral - Red) Lettuce', '11257', 'Red leaf lettuce', one('1 cup, shredded', 28)),
  (r'(Green Leaf|Oak Leaf - Green|Coral - Green) Lettuce', '11253', 'Green leaf lettuce', one('1 cup, shredded', 36)),
  (r'Mache', '11190', 'Mache', CUP(56)),
  (r'Lettuce', None, None, None),
  (r'Lotus root', '11254', 'Lotus root', one('10 slices', 81)),
  (r'Portabella', '11265', 'Portabella mushroom', one('1 mushroom', 84)),
  (r'Cremini', '11266', 'Cremini mushrooms', one('1 cup, whole', 87)),
  (r'Shiitake', '11238', 'Shiitake mushroom', one('1 mushroom', 19)),
  (r'Oyster Mushrooms', '11987', 'Oyster mushrooms', one('1 cup, sliced', 86)),
  (r'Chanterelle', '11239', 'Chanterelle mushrooms', CUP(54)),
  (r'Morel', '11240', 'Morel mushrooms', CUP(66)),
  (r'Enoki', '11950', 'Enoki mushrooms', one('1 cup, sliced', 65)),
  (r'Button Mushrooms|Large Regular Mushrooms', '11260', 'White mushrooms', one('1 cup, whole', 96)),
  (r'Mushrooms', None, None, None),
  (r'Chinese Okra', '11220', 'Chinese okra', one('1 cup, pieces', 95)),
  (r'Okra', '11278', 'Okra', CUP(100)),
  (r'Scallions|Fresh - Bunch Onions', '11291', 'Green onion', one('1 medium', 15)),
  (r'Shallots', '11677', 'Shallot', one('1 tbsp, chopped', 10)),
  (r'(Sweet|Vidalia|Maui|Walla|Tearless).*Onions', '11294', 'Sweet onion', one('1 onion', 331)),
  (r'(Pearl|Boiling|Pickling).*Onions', '11282', 'Pearl onions', one('1 cup, chopped', 160)),
  (r'Onions', '11282', 'Onion', one('1 medium', 110)),
  (r'Parsley root', None, None, None),
  (r'Parsley', '11297', 'Parsley', one('1 tbsp', 3.8)),
  (r'chinese parsley', '11165', 'Cilantro', one('Quarter cup', 4)),
  (r'Parsnip', '11298', 'Parsnip', one('1 cup, sliced', 133)),
  (r'Snow Pea|Sugar Snap', '11300', 'Snap or snow peas', one('1 cup, whole', 63)),
  (r'Green Peas', '11304', 'Green peas', CUP(145)),
  (r'Blackeyed Peas', '11191', 'Black-eyed peas', CUP(145)),
  (r'(Bell.*Red|Red Bell|Lamuyo Red|Pimiento).*Peppers', '11821', 'Red bell pepper', sizes(74, 119, 164)),
  (r'(Bell.*Orange|Lamuyo Orange).*Peppers', '11951', 'Orange bell pepper', one('1 large', 186)),
  (r'(Bell.*Yellow|Lamuyo Yellow).*Peppers', '11951', 'Yellow bell pepper', one('1 large', 186)),
  (r'(Bell.*(Brown|Purple|White)|Stripy Bell|Lamuyo White).*Peppers', '11333', 'Bell pepper', sizes(74, 119, 164)),
  (r'(Bell|Lamuyo).*Peppers', '11333', 'Green bell pepper', sizes(74, 119, 164)),
  (r'Jalapeno', '11979', 'Jalapeño', one('1 pepper', 14)),
  (r'Serrano', '11977', 'Serrano pepper', one('1 pepper', 6.1)),
  (r'Hungarian', '11981', 'Hungarian pepper', one('1 pepper', 27)),
  (r'Banana \(Yellow Long\)', '11976', 'Banana pepper', one('1 medium', 46)),
  (r'(Chili - Green|Long Hot - Green).*Peppers', '11670', 'Green chili pepper', one('1 pepper', 45)),
  (r'(Red Finger|Long Hot - Red).*Peppers', '11819', 'Red chili pepper', one('1 pepper', 45)),
  (r'Peppers|pepper', None, None, None),
  (r'Sweet potato', '11507', 'Sweet potato', one('1 potato, 5 inches long', 130)),
  (r'Boniato', None, None, None),
  (r'(Russet).*Potato', '11353', 'Russet potato', one('1 medium', 213)),
  (r'(Red).*Potato', '11355', 'Red potato', one('1 medium', 213)),
  (r'(White).*Potato', '11354', 'White potato', one('1 medium', 213)),
  (r'Potato', '11352', 'Potato', one('1 medium', 213)),
  (r'Pumpkin', '11422', 'Pumpkin', one('1 cup, cubes', 116)),
  (r'Radicchio', '11952', 'Radicchio', one('1 cup, shredded', 40)),
  (r'Daikon', '11430', 'Daikon', one('1 cup, sliced', 116)),
  (r'Icicle', '11637', 'White icicle radish', one('Half a cup, sliced', 50)),
  (r'(Red|White) Radish', '11429', 'Radishes', one('1 cup, sliced', 116)),
  (r'Radish', None, None, None),
  (r'Rutabagas', '11435', 'Rutabaga', one('1 cup, cubes', 140)),
  (r'salsify', '11437', 'Salsify', one('1 cup, sliced', 133)),
  (r'New Zealand Spinach', '11276', 'New Zealand spinach', one('1 cup, chopped', 56)),
  (r'Spinach$', '11457', 'Spinach', CUP(30)),
  (r'(Baby Green Zucchini).*Squash', '11953', 'Baby zucchini', one('1 medium', 11)),
  (r'(Zucchini).*Squash', '11477', 'Zucchini', one('1 medium', 196)),
  (r'(Crookneck|Straightneck) Squash', '11467', 'Yellow squash', one('1 cup, sliced', 127)),
  (r'(Scallopini|Patty Pan|Sunburst).*Squash', '11475', 'Pattypan squash', one('1 cup, sliced', 130)),
  (r'(Acorn).*Squash', '11482', 'Acorn squash', one('1 cup, cubes', 140)),
  (r'(Butternut|Butterkin) Squash', '11485', 'Butternut squash', one('1 cup, cubes', 140)),
  (r'(Hubbard|Golden Nugget) Squash', '11489', 'Hubbard squash', one('1 cup, cubes', 116)),
  (r'Spaghetti Squash', '11492', 'Spaghetti squash', one('1 cup, cubes', 101)),
  (r'(Cucuzza|Opo) Squash', '11218', 'Opo squash', one('Half a cup, pieces', 58)),
  (r'(Summer|Marrow).*Squash', '11641', 'Summer squash', one('1 cup, sliced', 113)),
  (r'Squash', '11643', 'Winter squash', one('1 cup, cubes', 116)),
  (r'Taro root', '11518', 'Taro root', one('1 cup, sliced', 104)),
  (r'Malanga', '11991', 'Malanga', one('1 cup, sliced', 135)),
  (r'Tomatillos', '11954', 'Tomatillo', one('1 medium', 34)),
  (r'(Cherry|Teardrop|Cocktail/Intermediate - Red( Tomatoes|/On)).*', '11529', 'Cherry tomatoes', CUP(149)),
  (r'(Plum|Roma).*Tomatoes', '11529', 'Roma tomato', one('1 tomato', 62)),
  (r'Orange.*Tomatoes', '11695', 'Orange tomato', one('1 tomato', 111)),
  (r'Yell+ow.*Tomatoes', '11696', 'Yellow tomato', one('1 tomato', 212)),
  (r'Tomatoes', '11529', 'Tomato', sizes(91, 123, 182)),
  (r'Turnip', '11564', 'Turnip', one('1 medium', 122)),
  (r'Watercress', '11591', 'Watercress', one('1 cup, chopped', 34)),
  (r'Yuca', '11134', 'Yuca', CUP(206)),
  (r'Fiddlehead', None, None, None),
  # Herbs
  (r'Opal Basil|Sweet Basil|^Basil', '02044', 'Basil', one('5 leaves', 2.5)),
  (r'Dill', '02045', 'Dill', one('5 sprigs', 1)),
  (r'Rosemary', '02063', 'Rosemary', one('1 tbsp', 1.7)),
  (r'Peppermint', '02064', 'Peppermint', one('2 tbsp', 3.2)),
  (r'^Mint', '02065', 'Mint', one('2 tbsp', 11.4)),
  (r'^Thyme', '02049', 'Thyme', one('1 tsp', 0.8)),
]
RULES = [(re.compile(p), *rest) for p, *rest in RULES]

# The plural commodity at the end of an official name, removed to leave the variety.
COMMODITY = re.compile(r"\s*\b(Apples|Pears|Grapes|Peppers|Melon|Squash|Tomatoes|Potato|Onions|Oranges|Grapefruit|Tangerines/mandarins|Plums|Peaches|Nectarine|Mango|Lettuce|Mushrooms|Berries|Cabbage|Carrots|Bananas|Lemons|Limes|Cherries|Avocados|Apricots|Sweet potato/yam/kumara|Persimmon|Beans|Artichokes|Asparagus|Cauliflower|Broccoli|Cucumber|Radish|Peas|Corn|Kiwifruit)$")
NAMED = {'Apple', 'Pear', 'Grapes', 'Tangerine', 'Peach', 'Nectarine', 'Plum', 'Mango', 'Orange', 'Cherries', 'Banana', 'Winter squash', 'Onion', 'Potato', 'Sweet potato'}

# Names on the sticker that differ from the official variety name.
BRANDS = {'Cripps Pink': 'Pink Lady', 'Scifresh': 'Jazz', 'Scilate': 'Envy', 'Sciros': 'Pacific Rose',
          'Nicoter': 'Kanzi', 'Minneiska': 'SweeTango', 'WA 38': 'Cosmic Crisp'}

def variety_name(official, plain):
    """'Large Honeycrisp Apples' -> 'Honeycrisp apple', only where the variety adds something."""
    if plain not in NAMED: return plain
    v = COMMODITY.sub('', re.sub(r'\([^)]*\)?', '', official)).strip()
    v = re.sub(r'^(Extra Large|Large|Medium|Small|Jumbo)\b\s*', '', v)
    v = re.split(r'\s+-\s+|,', v)[0].split('/')[0].strip()
    if plain == 'Tangerine' and v in ('Tangelo', 'Minneola Tangelo', 'Jamaican Tangelo'): return v
    if not v or v.lower() in (plain.lower(), 'regular', 'tangerines', 'plums') or 'Includes' in v or len(v) > 28: return plain
    v = re.sub(r'\s*-\s*Clauselina', '', v)
    if v in BRANDS: v = f'{BRANDS[v]} ({v})'
    if plain.lower() in v.lower(): return v[0].upper() + v[1:]
    noun = plain.split()[-1].lower() if plain == 'Winter squash' else plain[0].lower() + plain[1:]
    return f'{v} {noun}'

codes = json.load(open(plu_file))
foods, order, plus, store_codes, unmatched, used = {}, [], {}, [], {}, set()

def add_food(ndb, plain, serving):
    if serving is None: serving = one('100 g', 100)
    key = f'{ndb}:{plain}'
    if key not in foods:
        for label, g in serving.values():
            half = any(abs(g - w) < 0.01 for w in WEIGHTS.get(ndb, ()))
            multiple = label.startswith('10 halves') and 3.5 in WEIGHTS[ndb]
            assert half or multiple or label == '100 g', (ndb, plain, label, g, WEIGHTS.get(ndb))
        row = ABBREV[ndb]
        values = [float(row[c]) if row[c] != '' else None for c in COLS]
        assert values[0] is not None, ndb
        order.append(key)
        foods[key] = {'name': plain, 'usda': DES[ndb], 'per100': values,
                      'servings': {k: list(v) for k, v in serving.items()}}
    assert foods[key]['servings'] == {k: list(v) for k, v in serving.items()}, f'two servings for {key}'
    return order.index(key)

for code, official in sorted(codes.items()):
    if not re.fullmatch(r'[34]\d{3}', code): continue
    if official.startswith('Retailer'):
        store_codes.append(code); continue
    for i, (rx, ndb, plain, serving) in enumerate(RULES):
        if rx.search(official):
            used.add(i)
            if ndb is None: unmatched[code] = official
            else:
                index = add_food(ndb, plain, serving)
                size = L if re.match(r'(Extra )?Large', official) else S if official.startswith('Small') else M
                if size not in serving if serving else True: size = M
                name = variety_name(official, plain)
                plus[code] = [index, name, size[0]] if name != plain else [index, 0, size[0]]
            break
    else: unmatched[code] = official

def tidy(official):
    s = re.sub(r'\s*\((capsicums|aubergine)\)', '', official)
    return re.sub(r'\s+', ' ', s).strip()

out = {'keys': KEYS, 'foods': [foods[k] for k in order], 'plu': plus,
       'known': {c: tidy(n) for c, n in unmatched.items()}, 'store': store_codes}
json.dump(out, open(out_file, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'{len(order)} foods, {len(plus)} codes with nutrition, {len(unmatched)} known without, {len(store_codes)} store-assigned')
for i, r in enumerate(RULES):
    if i not in used: print('unused rule:', r[0].pattern)
if '-v' in __import__('os').environ.get('V', ''):
    for c in plus: print(c, codes[c][:60], '=>', plus[c][1] or out['foods'][plus[c][0]]['name'], plus[c][2])
    print('NONE', out['known'])
