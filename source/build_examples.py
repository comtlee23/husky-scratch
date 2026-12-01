# 예제 .sb3 프로젝트 생성기
import json, hashlib, zipfile, itertools, os

OUT = '/home/claude/site/examples'
_ids = itertools.count(1)


def nid(prefix='b'):
    return f'{prefix}{next(_ids)}'


# ---------------- 입력 값 헬퍼 ----------------
def num(v):
    return ('lit', [4, str(v)])


def text(v):
    return ('lit', [10, str(v)])


def pos(v):
    return ('lit', [5, str(v)])


def integer(v):
    return ('lit', [7, str(v)])


class Script:
    """블록 묶음을 만들고 target의 blocks dict에 기록"""

    def __init__(self, target):
        self.t = target

    def block(self, opcode, inputs=None, fields=None, parent=None, shadow=False):
        bid = nid()
        b = {'opcode': opcode, 'next': None, 'parent': parent, 'inputs': {}, 'fields': fields or {},
             'shadow': shadow, 'topLevel': False}
        self.t['blocks'][bid] = b
        for name, val in (inputs or {}).items():
            b['inputs'][name] = self.input_value(val, bid)
        return bid

    def input_value(self, val, parent):
        kind = val[0]
        if kind == 'lit':
            return [1, val[1]]
        if kind == 'var':  # ('var', name, id, shadowtype)
            return [3, [12, val[1], val[2]], [10, '']]
        if kind == 'bool':  # ('bool', spec)
            bid = self.build(val[1], parent)
            return [2, bid]
        if kind == 'rep':  # ('rep', spec) 숫자/문자 자리에 들어가는 리포터
            bid = self.build(val[1], parent)
            return [3, bid, [10, '']]
        if kind == 'stack':  # ('stack', [specs])
            first = self.chain(val[1], parent)
            return [2, first] if first else [1, None]
        if kind == 'menu':  # ('menu', opcode, fieldname, value)
            sid = self.block(val[1], fields={val[2]: [val[3], None]}, parent=parent, shadow=True)
            return [1, sid]
        raise ValueError(kind)

    def build(self, spec, parent):
        # spec = (opcode, inputs, fields)
        opcode = spec[0]
        inputs = spec[1] if len(spec) > 1 else None
        fields = spec[2] if len(spec) > 2 else None
        return self.block(opcode, inputs, fields, parent)

    def chain(self, specs, parent):
        first = prev = None
        for spec in specs:
            bid = self.build(spec, prev if prev else parent)
            if prev:
                self.t['blocks'][prev]['next'] = bid
            else:
                first = bid
            prev = bid
        return first

    def top(self, specs, x=0, y=0):
        first = self.chain(specs, None)
        b = self.t['blocks'][first]
        b['topLevel'] = True
        b['x'] = x
        b['y'] = y
        return first


# ---------------- 블록 스펙 헬퍼 ----------------
def B(opcode, inputs=None, fields=None):
    return (opcode, inputs or {}, fields or {})


def flag():
    return B('event_whenflagclicked')


def forever(*body):
    return B('control_forever', {'SUBSTACK': ('stack', list(body))})


def if_(cond, *body):
    return B('control_if', {'CONDITION': ('bool', cond), 'SUBSTACK': ('stack', list(body))})


def if_else(cond, yes, no):
    return B('control_if_else', {'CONDITION': ('bool', cond), 'SUBSTACK': ('stack', yes),
                                 'SUBSTACK2': ('stack', no)})


def wait(s):
    return B('control_wait', {'DURATION': pos(s)})


def wait_until(cond):
    return B('control_wait_until', {'CONDITION': ('bool', cond)})


def say(msg, secs=None):
    m = v(msg)
    if secs is None:
        return B('looks_say', {'MESSAGE': m})
    return B('looks_sayforsecs', {'MESSAGE': m, 'SECS': num(secs)})


def v(val):
    """값: 숫자/문자 리터럴 또는 리포터 스펙"""
    if isinstance(val, tuple) and val and val[0] in ('rep', 'var', 'lit'):
        return val
    if isinstance(val, tuple):
        return ('rep', val)
    return text(val)


def eq(a, b):
    return B('operator_equals', {'OPERAND1': v(a), 'OPERAND2': v(b)})


def gt(a, b):
    return B('operator_gt', {'OPERAND1': v(a), 'OPERAND2': v(b)})


def not_(c):
    return B('operator_not', {'OPERAND': ('bool', c)})


def join(a, b):
    return B('operator_join', {'STRING1': v(a), 'STRING2': v(b)})


def add(a, b):
    return B('operator_add', {'NUM1': v(a), 'NUM2': v(b)})


def sub(a, b):
    return B('operator_subtract', {'NUM1': v(a), 'NUM2': v(b)})


def mul(a, b):
    return B('operator_multiply', {'NUM1': v(a), 'NUM2': v(b)})


def mod(a, b):
    return B('operator_mod', {'NUM1': v(a), 'NUM2': v(b)})


def rand(a, b):
    return B('operator_random', {'FROM': num(a), 'TO': num(b)})


def var(name, vid):
    return ('var', name, vid)


def setvar(name, vid, val):
    return B('data_setvariableto', {'VALUE': v(val)}, {'VARIABLE': [name, vid]})


def changevar(name, vid, val):
    return B('data_changevariableby', {'VALUE': num(val) if not isinstance(val, tuple) else v(val)},
             {'VARIABLE': [name, vid]})


def item(i, lname, lid):
    return B('data_itemoflist', {'INDEX': v(i) if isinstance(i, tuple) else integer(i)},
             {'LIST': [lname, lid]})


def addlist(val, lname, lid):
    return B('data_addtolist', {'ITEM': v(val)}, {'LIST': [lname, lid]})


def clearlist(lname, lid):
    return B('data_deletealloflist', {}, {'LIST': [lname, lid]})


def gotoxy(x, y):
    return B('motion_gotoxy', {'X': v(x) if isinstance(x, tuple) else num(x),
                               'Y': v(y) if isinstance(y, tuple) else num(y)})


def glide(s, x, y):
    return B('motion_glidesecstoxy', {'SECS': num(s), 'X': v(x) if isinstance(x, tuple) else num(x),
                                      'Y': v(y) if isinstance(y, tuple) else num(y)})


def setx(x):
    return B('motion_setx', {'X': v(x) if isinstance(x, tuple) else num(x)})


def sety(y):
    return B('motion_sety', {'Y': v(y) if isinstance(y, tuple) else num(y)})


def changey(dy):
    return B('motion_changeyby', {'DY': num(dy)})


def costume(name):
    return B('looks_switchcostumeto', {'COSTUME': ('menu', 'looks_costume', 'COSTUME', name)})


def costume_by(rep):
    # 숫자 리포터로 모양 바꾸기
    return B('looks_switchcostumeto', {'COSTUME': ('rep', rep)})


def setsize(val):
    return B('looks_setsizeto', {'SIZE': v(val) if isinstance(val, tuple) else num(val)})


def show():
    return B('looks_show')


def hide():
    return B('looks_hide')


def touching(sprite):
    return B('sensing_touchingobject',
             {'TOUCHINGOBJECTMENU': ('menu', 'sensing_touchingobjectmenu', 'TOUCHINGOBJECTMENU', sprite)})


def sound_note(note, beats):
    return B('music_playNoteForBeats', {'NOTE': ('menu', 'note', 'NOTE', str(note)), 'BEATS': num(beats)})


# 허스키렌즈 블록
def hl_algo(value):
    return B('huskylens_setAlgorithm', {}, {'ALGO': [str(value), None]})


def hl_has(i):
    return B('huskylens_hasId', {'ID': num(i)})


def hl_any():
    return B('huskylens_hasAny')


def hl_first():
    return B('huskylens_firstId')


def hl_count():
    return B('huskylens_count')


def hl_stage(i, axis):
    return B('huskylens_stagePos', {'ID': num(i)}, {'AXIS': [axis, None]})


def hl_prop(i, prop):
    return B('huskylens_property', {'ID': num(i)}, {'PROP': [prop, None]})


def hl_when(i):
    return B('huskylens_whenAppears', {'ID': num(i)})


# ---------------- 그림(SVG) ----------------
def svg_asset(svg, name, cx, cy):
    data = svg.encode('utf-8')
    md5 = hashlib.md5(data).hexdigest()
    return {'name': name, 'bitmapResolution': 1, 'dataFormat': 'svg', 'assetId': md5,
            'md5ext': f'{md5}.svg', 'rotationCenterX': cx, 'rotationCenterY': cy}, data


def svg(w, h, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
            f'{body}</svg>')


FONT = 'font-family="Noto Sans KR, Malgun Gothic, sans-serif"'

ROBOT = svg(100, 110, '''
<rect x="15" y="25" width="70" height="60" rx="14" fill="#E8743B" stroke="#A84E23" stroke-width="3"/>
<line x1="50" y1="25" x2="50" y2="8" stroke="#A84E23" stroke-width="3"/><circle cx="50" cy="7" r="6" fill="#F7C548"/>
<circle cx="36" cy="52" r="10" fill="#fff"/><circle cx="64" cy="52" r="10" fill="#fff"/>
<circle cx="36" cy="52" r="5" fill="#333"/><circle cx="64" cy="52" r="5" fill="#333"/>
<rect x="36" y="68" width="28" height="6" rx="3" fill="#fff"/>
<rect x="28" y="88" width="14" height="18" rx="4" fill="#A84E23"/><rect x="58" y="88" width="14" height="18" rx="4" fill="#A84E23"/>''')

ROBOT_HAPPY = svg(100, 110, '''
<rect x="15" y="25" width="70" height="60" rx="14" fill="#E8743B" stroke="#A84E23" stroke-width="3"/>
<line x1="50" y1="25" x2="50" y2="8" stroke="#A84E23" stroke-width="3"/><circle cx="50" cy="7" r="6" fill="#F7C548"/>
<path d="M28 52 q8 -10 16 0" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M56 52 q8 -10 16 0" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
<path d="M36 66 q14 12 28 0" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
<rect x="28" y="88" width="14" height="18" rx="4" fill="#A84E23"/><rect x="58" y="88" width="14" height="18" rx="4" fill="#A84E23"/>''')


def backdrop(color1, color2, title=''):
    t = (f'<text x="240" y="40" text-anchor="middle" font-size="24" font-weight="700" fill="#555" {FONT}>{title}</text>'
         if title else '')
    return svg(480, 360, f'''<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="{color1}"/><stop offset="1" stop-color="{color2}"/></linearGradient></defs>
<rect width="480" height="360" fill="url(#g)"/>{t}''')


def project(name, stage_extra, sprites, monitors=None, extensions=('huskylens',)):
    """sprites: list of dict(name, costumes[(svg,name,cx,cy)], scripts(fn), x,y,size, vars, lists)"""
    assets = {}
    targets = []

    def make_costumes(lst):
        out = []
        for (s, n, cx, cy) in lst:
            meta, data = svg_asset(s, n, cx, cy)
            assets[meta['md5ext']] = data
            out.append(meta)
        return out

    stage = {'isStage': True, 'name': 'Stage', 'variables': {}, 'lists': {}, 'broadcasts': {},
             'blocks': {}, 'comments': {}, 'currentCostume': 0,
             'costumes': make_costumes(stage_extra.get('backdrops')),
             'sounds': [], 'volume': 100, 'layerOrder': 0, 'tempo': 60, 'videoTransparency': 50,
             'videoState': 'on', 'textToSpeechLanguage': None}
    for (vid, vname, val) in stage_extra.get('vars', []):
        stage['variables'][vid] = [vname, val]
    for (lid, lname, val) in stage_extra.get('lists', []):
        stage['lists'][lid] = [lname, val]
    if stage_extra.get('scripts'):
        stage_extra['scripts'](Script(stage))
    targets.append(stage)

    for i, sp in enumerate(sprites, start=1):
        t = {'isStage': False, 'name': sp['name'], 'variables': {}, 'lists': {}, 'broadcasts': {},
             'blocks': {}, 'comments': {}, 'currentCostume': 0,
             'costumes': make_costumes(sp['costumes']), 'sounds': [], 'volume': 100,
             'layerOrder': i, 'visible': sp.get('visible', True), 'x': sp.get('x', 0), 'y': sp.get('y', 0),
             'size': sp.get('size', 100), 'direction': 90, 'draggable': False,
             'rotationStyle': 'all around'}
        if sp.get('comment'):
            t['comments'][nid('c')] = {'blockId': None, 'x': 20, 'y': 20, 'width': 360, 'height': 160,
                                       'minimized': False, 'text': sp['comment']}
        sp['scripts'](Script(t))
        targets.append(t)

    proj = {'targets': targets, 'monitors': monitors or [], 'extensions': list(extensions),
            'meta': {'semver': '3.0.0', 'vm': '0.2.0', 'agent': 'wonchon-huskylens-generator'}}
    if 'huskylens' in extensions:
        # 실제 로딩 경로는 편집기가 이 사이트의 파일로 바꿔서 불러온다
        proj['extensionURLs'] = {'huskylens': 'https://example.invalid/extensions/huskylens.js'}

    path = os.path.join(OUT, name)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('project.json', json.dumps(proj, ensure_ascii=False))
        for fn, data in assets.items():
            z.writestr(fn, data)
    print('wrote', path)


def var_monitor(vid, vname, x=5, y=5):
    return {'id': vid, 'mode': 'large', 'opcode': 'data_variable', 'params': {'VARIABLE': vname},
            'spriteName': None, 'value': 0, 'width': 0, 'height': 0, 'x': x, 'y': y, 'visible': True,
            'sliderMin': 0, 'sliderMax': 100, 'isDiscrete': True}


# ==================================================================
# 예제 1. 나를 알아보는 로봇 (얼굴 인식)
# ==================================================================
def ex1():
    def scripts(s):
        s.top([
            flag(),
            hl_algo(0),
            costume('기본'),
            forever(
                if_else(hl_has(1),
                        [costume('웃음'), say('안녕, 1번 친구! 반가워 😀')],
                        [if_else(hl_has(2),
                                 [costume('웃음'), say('2번 친구다! 오늘도 화이팅!')],
                                 [costume('기본'),
                                  if_else(hl_any(),
                                          [say('처음 보는 얼굴이에요. 누구세요? 🤔')],
                                          [say('아무도 안 보여요…')])])])
            )
        ], 380, 40)

    project('ex01-face-robot.sb3',
            {'backdrops': [(backdrop('#FFF6EE', '#FFE3CC', '나를 알아보는 로봇'), '배경', 240, 180)]},
            [{'name': '로봇', 'costumes': [(ROBOT, '기본', 50, 55), (ROBOT_HAPPY, '웃음', 50, 55)],
              'scripts': scripts, 'x': 0, 'y': -30, 'size': 150,
              'comment': '[준비] 허스키렌즈 얼굴 인식 기능에서 내 얼굴을 ID1, 짝의 얼굴을 ID2로 학습시키세요.\n'
                         '[도전] ID3 친구에게도 인사하도록 바꿔 보세요. 학습되지 않은 얼굴(ID 0)은 어떻게 처리될까요?'}])


# ==================================================================
# 예제 2. 따라다니는 반딧불 (물체 추적 / 색 인식)
# ==================================================================
FIREFLY = svg(60, 60, '''<circle cx="30" cy="30" r="28" fill="#F7E15A" opacity=".35"/>
<circle cx="30" cy="30" r="16" fill="#F7D21E" stroke="#C9A800" stroke-width="2"/>
<circle cx="25" cy="27" r="3" fill="#333"/><circle cx="35" cy="27" r="3" fill="#333"/>''')


def ex2():
    def scripts(s):
        s.top([
            flag(),
            hl_algo(4),
            forever(
                if_else(hl_has(1),
                        [glide(0.1, hl_stage(1, 'x'), hl_stage(1, 'y')),
                         setsize(add(50, hl_prop(1, 'w'))),
                         say('')],
                        [say('색깔 카드를 보여 줘!')])
            )
        ], 360, 40)

    project('ex02-firefly.sb3',
            {'backdrops': [(backdrop('#1B2A49', '#0D1526'), '밤하늘', 240, 180)]},
            [{'name': '반딧불', 'costumes': [(FIREFLY, '반딧불', 30, 30)], 'scripts': scripts,
              'comment': '[준비] 허스키렌즈 색 인식 기능에서 색깔 카드 하나를 ID1로 학습시키세요.\n'
                         '[생각] 카드를 카메라에 가까이 대면 반딧불이 왜 커질까요? (너비 값을 확인해 보세요)\n'
                         '[도전] ID2 색깔 카드를 보여 주면 반딧불 색이 바뀌게 해 보세요.'}])


# ==================================================================
# 예제 3. 사과 받기 게임 (몸으로 조종)
# ==================================================================
BASKET = svg(120, 70, '''<path d="M5 15 h110 l-14 50 h-82 z" fill="#C8863B" stroke="#8A5A22" stroke-width="3"/>
<path d="M20 30 h80 M24 45 h72" stroke="#8A5A22" stroke-width="3"/>''')
APPLE = svg(50, 56, '''<path d="M25 14 c-10 -8 -24 -2 -22 16 c2 18 14 24 22 20 c8 4 20 -2 22 -20 c2 -18 -12 -24 -22 -16z" fill="#E53935"/>
<path d="M25 14 q2 -10 8 -12" stroke="#5D4037" stroke-width="3" fill="none"/>
<ellipse cx="33" cy="6" rx="7" ry="4" fill="#43A047"/>''')


def ex3():
    score = ('vscore', '점수')

    def basket(s):
        s.top([
            flag(),
            hl_algo(4),
            gotoxy(0, -140),
            forever(
                if_(hl_has(1), setx(hl_stage(1, 'x')))
            )
        ], 300, 40)

    def apple(s):
        s.top([
            flag(),
            setvar(score[1], score[0], 0),
            gotoxy(rand(-200, 200), 170),
            forever(
                changey(-6),
                if_(touching('바구니'),
                    changevar(score[1], score[0], 1),
                    gotoxy(rand(-200, 200), 170)),
                if_(B('operator_lt', {'OPERAND1': ('rep', B('motion_yposition')), 'OPERAND2': text(-170)}),
                    gotoxy(rand(-200, 200), 170))
            )
        ], 300, 40)

    project('ex03-apple-game.sb3',
            {'backdrops': [(backdrop('#BEE7FF', '#E8F8D8', '사과 받기 게임'), '과수원', 240, 180)],
             'vars': [(score[0], score[1], 0)]},
            [{'name': '바구니', 'costumes': [(BASKET, '바구니', 60, 35)], 'scripts': basket, 'y': -140,
              'comment': '[준비] 색 인식 기능에서 색깔 카드를 ID1로 학습시키세요. 카드를 좌우로 움직이면 바구니가 따라가요.\n'
                         '[생각] 카메라의 x좌표(0~320)가 무대의 x좌표(-240~240)로 어떻게 바뀔까요?'},
             {'name': '사과', 'costumes': [(APPLE, '사과', 25, 28)], 'scripts': apple,
              'comment': '[도전] 점수가 10점이 넘으면 사과가 더 빨리 떨어지게 해 보세요.'}],
            monitors=[var_monitor(score[0], score[1])])


# ==================================================================
# 예제 4. AI 가위바위보 (물체 분류)
# ==================================================================
def hand_svg(kind):
    base = '<rect x="10" y="10" width="140" height="140" rx="24" fill="#fff" stroke="#E8743B" stroke-width="5"/>'
    emoji = {'가위': '✌️', '바위': '✊', '보': '🖐️', '?': '❓'}[kind]
    return svg(160, 160, base + f'<text x="80" y="108" text-anchor="middle" font-size="76">{emoji}</text>')


def ex4():
    mine = ('vmine', '내 손')
    com = ('vcom', '컴퓨터')
    res = ('vres', '결과')
    win = ('vwin', '이긴 횟수')
    names = ('lnames', '손 모양')

    def comp(s):
        judge = mod(add(sub(var(mine[1], mine[0]), var(com[1], com[0])), 3), 3)
        s.top([
            flag(),
            hl_algo(6),
            setvar(win[1], win[0], 0),
            costume('?'),
            forever(
                say('손 모양을 보여 주세요! 3초 뒤에 낼게요', 1),
                say('가위… 바위…', 1),
                say('보!', 1),
                setvar(mine[1], mine[0], hl_first()),
                if_else(gt(var(mine[1], mine[0]), 0),
                        [setvar(com[1], com[0], rand(1, 3)),
                         costume_by(add(var(com[1], com[0]), 1)),
                         setvar(res[1], res[0], judge),
                         if_else(eq(var(res[1], res[0]), 0),
                                 [say(join('비겼어요! 둘 다 ', item(var(mine[1], mine[0]), names[1], names[0])), 2)],
                                 [if_else(eq(var(res[1], res[0]), 1),
                                          [changevar(win[1], win[0], 1),
                                           say(join('당신이 이겼어요! 🎉 당신: ',
                                                    item(var(mine[1], mine[0]), names[1], names[0])), 2)],
                                          [say(join('제가 이겼어요! 😎 당신: ',
                                                    item(var(mine[1], mine[0]), names[1], names[0])), 2)])])],
                        [say('손이 안 보여요. 학습한 손 모양을 보여 주세요.', 2)]),
                costume('?')
            )
        ], 400, 40)

    project('ex04-rps.sb3',
            {'backdrops': [(backdrop('#FFF8E1', '#FFE0B2', 'AI 가위바위보'), '배경', 240, 180)],
             'vars': [(mine[0], mine[1], 0), (com[0], com[1], 0), (res[0], res[1], 0), (win[0], win[1], 0)],
             'lists': [(names[0], names[1], ['가위', '바위', '보'])]},
            [{'name': '컴퓨터', 'costumes': [(hand_svg('?'), '?', 80, 80), (hand_svg('가위'), '가위', 80, 80),
                                           (hand_svg('바위'), '바위', 80, 80), (hand_svg('보'), '보', 80, 80)],
              'scripts': comp, 'x': 0, 'y': -20,
              'comment': '[준비] 물체 분류 기능에서 가위=ID1, 바위=ID2, 보=ID3 으로 손 모양을 학습시키세요.\n'
                         '[생각] (내 손 - 컴퓨터 + 3) 을 3으로 나눈 나머지가 0이면 비김, 1이면 이김, 2면 짐이에요. 왜 그럴까요?\n'
                         '[실험] 한 각도에서만 학습했을 때와 여러 각도에서 학습했을 때 정확도를 비교해 보세요.'}],
            monitors=[var_monitor(win[0], win[1])])


# ==================================================================
# 예제 5. 분리수거 도우미 (물체 분류 + 나타났을 때)
# ==================================================================
def bin_svg(color, label):
    return svg(120, 140, f'''<rect x="10" y="30" width="100" height="105" rx="10" fill="{color}"/>
<rect x="4" y="14" width="112" height="20" rx="6" fill="{color}" stroke="#fff" stroke-width="3"/>
<text x="60" y="95" text-anchor="middle" font-size="26" font-weight="700" fill="#fff" {FONT}>{label}</text>''')


ARROW = svg(80, 80, '''<path d="M40 76 L8 36 H26 V4 H54 V36 H72 Z" fill="#E8743B" stroke="#A84E23" stroke-width="3"/>''')


def ex5():
    cnt = ('vcnt', '분리한 개수')

    def arrow(s):
        s.top([flag(), hl_algo(6), setvar(cnt[1], cnt[0], 0), gotoxy(0, 120),
               say('분리수거할 물건을 카메라에 보여 주세요!')], 20, 260)
        for i, (x, msg) in enumerate([(-160, '캔이에요!'), (0, '페트병이에요!'), (160, '종이예요!')], start=1):
            s.top([hl_when(i),
                   glide(0.5, x, 40),
                   say(f'{msg} 이 통에 넣어 주세요 👇', 2),
                   changevar(cnt[1], cnt[0], 1),
                   glide(0.5, 0, 120),
                   say('다음 물건을 보여 주세요!')], 20 + (i - 1) * 300, 20)

    def bins(x, color, label):
        return {'name': f'{label}통', 'costumes': [(bin_svg(color, label), label, 60, 70)],
                'scripts': lambda s: None, 'x': x, 'y': -100}

    project('ex05-recycle.sb3',
            {'backdrops': [(backdrop('#E8F5E9', '#C8E6C9', 'AI 분리수거 도우미'), '배경', 240, 180)],
             'vars': [(cnt[0], cnt[1], 0)]},
            [bins(-160, '#1E88E5', '캔'), bins(0, '#43A047', '페트병'), bins(160, '#8D6E63', '종이'),
             {'name': '화살표', 'costumes': [(ARROW, '화살표', 40, 40)], 'scripts': arrow, 'y': 120,
              'comment': '[준비] 물체 분류 기능에서 캔=ID1, 페트병=ID2, 종이=ID3 로 학습시키세요.\n'
                         '[실험] AI가 헷갈려 하는 물건은 무엇인가요? 왜 헷갈렸을지 학습 데이터를 떠올려 보세요.'}],
            monitors=[var_monitor(cnt[0], cnt[1])])


# ==================================================================
# 예제 6. 무인 계산대 (바코드 인식, 허스키렌즈 프로)
# ==================================================================
REGISTER = svg(200, 150, f'''<rect x="10" y="40" width="180" height="100" rx="12" fill="#546E7A"/>
<rect x="30" y="8" width="140" height="50" rx="8" fill="#263238"/>
<text x="100" y="42" text-anchor="middle" font-size="22" fill="#76FF03" {FONT}>AI 계산대</text>
<rect x="30" y="70" width="140" height="14" rx="4" fill="#90A4AE"/><rect x="30" y="94" width="140" height="14" rx="4" fill="#90A4AE"/>''')


def ex6():
    total = ('vtotal', '합계')
    cur = ('vcur', '지금 ID')
    cart = ('lcart', '장바구니')
    goods = ('lgoods', '상품')
    price = ('lprice', '가격')

    def reg(s):
        s.top([
            flag(),
            hl_algo(8),
            setvar(total[1], total[0], 0),
            clearlist(cart[1], cart[0]),
            say('상품 바코드를 보여 주세요'),
            forever(
                wait_until(hl_any()),
                setvar(cur[1], cur[0], hl_first()),
                if_else(gt(var(cur[1], cur[0]), 0),
                        [addlist(item(var(cur[1], cur[0]), goods[1], goods[0]), cart[1], cart[0]),
                         changevar(total[1], total[0], item(var(cur[1], cur[0]), price[1], price[0])),
                         say(join(item(var(cur[1], cur[0]), goods[1], goods[0]),
                                  join(' 담았어요! 합계 ', join(var(total[1], total[0]), '원'))))],
                        [say('등록되지 않은 상품이에요. 선생님께 문의하세요.')]),
                wait_until(not_(hl_any())),
                wait(0.3)
            )
        ], 380, 40)

    project('ex06-checkout.sb3',
            {'backdrops': [(backdrop('#ECEFF1', '#CFD8DC', ''), '매장', 240, 180)],
             'vars': [(total[0], total[1], 0), (cur[0], cur[1], 0)],
             'lists': [(cart[0], cart[1], []), (goods[0], goods[1], ['초코과자', '감자칩', '우유']),
                       (price[0], price[1], [1500, 2000, 1200])]},
            [{'name': '계산대', 'costumes': [(REGISTER, '계산대', 100, 75)], 'scripts': reg, 'x': 0, 'y': -60,
              'comment': '[준비] 허스키렌즈 프로의 바코드 인식 기능에서 과자 바코드들을 ID1, ID2, ID3 으로 학습시키세요.\n'
                         '[활동] 상품·가격 리스트를 우리 반 매점 물건으로 바꿔 보세요.\n'
                         '[토론] 무인 계산대가 늘어나면 좋아지는 점과 걱정되는 점은 무엇일까요?'}],
            monitors=[var_monitor(total[0], total[1]),
                      {'id': cart[0], 'mode': 'list', 'opcode': 'data_listcontents',
                       'params': {'LIST': cart[1]}, 'spriteName': None, 'value': [], 'width': 160,
                       'height': 220, 'x': 310, 'y': 5, 'visible': True}])


# ==================================================================
# 빈 시작 프로젝트
# ==================================================================
def ex0():
    def scripts(s):
        s.top([flag(), hl_algo(0), forever(if_else(hl_any(), [say(join('ID ', hl_first()))], [say('')]))], 300, 40)

    project('ex00-start.sb3',
            {'backdrops': [(backdrop('#FFFFFF', '#F5F5F5'), '흰 배경', 240, 180)]},
            [{'name': '로봇', 'costumes': [(ROBOT, '기본', 50, 55), (ROBOT_HAPPY, '웃음', 50, 55)],
              'scripts': scripts, 'size': 120}])


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for f in (ex0, ex1, ex2, ex3, ex4, ex5, ex6):
        f()
