"""把界面与棋谱里用到的汉字从霞鹜文楷 Medium 中裁出来，生成 assets/fonts/xq-kai.woff2。
用法：pip install fonttools brotli && python3 scripts/subset-font.py LXGWWenKai-Medium.ttf
改动界面文案或棋谱后重跑一次；缺字会列出来（浏览器会退回系统楷体）。"""
import pathlib, sys
from fontTools import subset
from fontTools.ttLib import TTFont

root = pathlib.Path(__file__).resolve().parent.parent
files = [*root.glob('*.tsx'), *root.glob('components/*'), *root.glob('services/*'), *root.glob('utils/*'), *root.glob('scene/*'), *root.glob('data/*'), *root.glob('engine/levels.ts')]
chars = {c for f in files if f.is_file() for c in f.read_text('utf-8') if ord(c) > 0x2000} | {chr(c) for c in range(0x20, 0x7f)} | set('·—…“”‘’「」《》，。、；：？！（）１２３４５６７８９')
have = set(TTFont(sys.argv[1]).getBestCmap())
missing = sorted(c for c in chars if ord(c) not in have)
opt = subset.Options(flavor='woff2', layout_features=['kern', 'vert', 'vrt2', 'tnum'], hinting=False, name_IDs=[0, 1, 2, 13, 14])
font = subset.load_font(sys.argv[1], opt)
s = subset.Subsetter(opt); s.populate(text=''.join(chars)); s.subset(font)
out = root / 'assets/fonts/xq-kai.woff2'; subset.save_font(font, str(out), opt)
print(f'{len(chars) - len(missing)} 字，{out.stat().st_size // 1024} KB；缺字：{"".join(missing) or "无"}')
