# Maakt de 3D-tafel voor de site uit het prototype: zonder de bots (die draaien op de server)
# en zonder het oefenspel; hij werkt alleen nog als tafel van de server (?net=1).
# Gebruik: python3 tools/wegi-3d-site.py <prototype index.html> public/wegi/spel/index.html
import re, sys
src, dst = sys.argv[1], sys.argv[2]
s = open(src, encoding='utf-8').read()
# 1. het brein van de bots eruit
a = s.index('const BotAI = (() => {'); b = s.index('})();', a) + len('})();')
# controle: het blok eindigt echt bij de return van BotAI
assert 'return { explain, setNames' in s[a:b], 'BotAI-blok niet gevonden'
stub = ("const BotAI = (() => { const no = () => null;   /* de bots spelen op de server */\n"
        "  return { explain: () => [], setNames: () => {}, setW: () => {}, choose: no, options: () => [], after: no, LEVELS: ['normaal'], hardScore: () => 0, HARD_W: {}, ALL: [], key: () => 0 }; })();")
s = s[:a] + stub + s[b:]
# 2. de uitleg in de kop van dat blok (beschrijft hoe de bots denken) ook weg
s = re.sub(r'/\*[^*]*?De bots kijken nooit in andermans stenen[\s\S]*?\*/', '', s)
# 3. alleen als tafel van de site
m = '<script type="module">'
assert s.count(m) == 1
s = s.replace(m, m + "\nif (!/[?&]net=1/.test(location.search)) { document.body.innerHTML = '<p style=\"font:16px sans-serif;color:#fff;padding:24px\">Speel via <a style=\"color:#fc0\" href=\"/wegi\">wegidomino.nl/wegi</a>.</p>'; throw new Error('alleen online'); }\n")
open(dst, 'w', encoding='utf-8').write(s)
print('ok', len(s))
